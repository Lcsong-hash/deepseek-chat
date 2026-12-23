"""后端自动化测试：使用 SQLite 临时库 + 离线模拟流，不依赖外部服务。"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

_tmp_db = Path(tempfile.mkdtemp(prefix="deepseek_test_")) / "test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.as_posix()}"
os.environ["MOCK_STREAM_DELAY"] = "0"
os.environ["DEEPSEEK_API_KEY"] = ""
os.environ["TAVILY_API_KEY"] = ""
os.environ["DB_CONNECT_RETRIES"] = "1"

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in text.replace("\r\n", "\n").split("\n\n"):
        if not block.strip():
            continue
        event_name, data_raw = None, None
        for line in block.split("\n"):
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_raw = line[5:].strip()
        if event_name and data_raw:
            events.append((event_name, json.loads(data_raw)))
    return events


@pytest.fixture(scope="session", autouse=True)
def setup_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def register(client: TestClient, username: str, password: str = "secret123") -> dict:
    resp = client.post("/api/auth/register", json={"username": username, "password": password})
    assert resp.status_code == 201, resp.text
    return resp.json()


def auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# ----------------------------- 认证 -----------------------------
def test_register_and_duplicate(client):
    data = register(client, "alice")
    assert data["token_type"] == "bearer"
    assert data["user"]["username"] == "alice"
    assert "password" not in json.dumps(data)

    dup = client.post("/api/auth/register", json={"username": "alice", "password": "another1"})
    assert dup.status_code == 409


def test_register_validation(client):
    bad = client.post("/api/auth/register", json={"username": "ab", "password": "123456"})
    assert bad.status_code == 422
    bad_pwd = client.post("/api/auth/register", json={"username": "validname", "password": "123"})
    assert bad_pwd.status_code == 422


def test_login_and_me(client):
    register(client, "bob", "bobpass123")
    ok = client.post("/api/auth/login", json={"username": "bob", "password": "bobpass123"})
    assert ok.status_code == 200
    token = ok.json()["access_token"]

    me = client.get("/api/auth/me", headers=auth_header(token))
    assert me.status_code == 200
    assert me.json()["username"] == "bob"

    wrong = client.post("/api/auth/login", json={"username": "bob", "password": "wrongpass"})
    assert wrong.status_code == 401
    assert client.get("/api/auth/me").status_code == 401


# ----------------------------- 会话管理 -----------------------------
def test_conversation_crud_and_isolation(client):
    alice = auth_header(register(client, "alice2")["access_token"])
    bob = auth_header(register(client, "bob2")["access_token"])

    created = client.post("/api/conversations", json={"title": "新对话", "model": "flash"}, headers=alice)
    assert created.status_code == 201
    conv_id = created.json()["id"]

    renamed = client.patch(f"/api/conversations/{conv_id}", json={"title": "我的旅行计划"}, headers=alice)
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "我的旅行计划"

    listed = client.get("/api/conversations", headers=alice).json()
    assert [c["id"] for c in listed] == [conv_id]

    # 越权访问 / 修改 / 删除均返回 404
    assert client.get(f"/api/conversations/{conv_id}/messages", headers=bob).status_code == 404
    assert client.patch(f"/api/conversations/{conv_id}", json={"title": "hack"}, headers=bob).status_code == 404
    assert client.delete(f"/api/conversations/{conv_id}", headers=bob).status_code == 404

    deleted = client.delete(f"/api/conversations/{conv_id}", headers=alice)
    assert deleted.status_code == 204
    assert client.get("/api/conversations", headers=alice).json() == []


def test_rename_empty_title_rejected(client):
    headers = auth_header(register(client, "carol")["access_token"])
    conv_id = client.post("/api/conversations", json={}, headers=headers).json()["id"]
    resp = client.patch(f"/api/conversations/{conv_id}", json={"title": "   "}, headers=headers)
    assert resp.status_code == 422


# ----------------------------- SSE 流式对话 -----------------------------
def _stream(client: TestClient, headers: dict, payload: dict) -> list[tuple[str, dict]]:
    with client.stream("POST", "/api/chat/stream", json=payload, headers=headers) as resp:
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        body = "".join(resp.iter_text())
    return parse_sse(body)


def test_stream_plain_chat_creates_conversation(client):
    headers = auth_header(register(client, "dave")["access_token"])
    events = _stream(
        client,
        headers,
        {"content": "你好，请介绍一下自己", "model": "flash", "deep_thinking": False, "web_search": False},
    )
    names = [e[0] for e in events]
    assert names[0] == "meta"
    assert names[-1] or names[-2] == "done"
    assert "done" in names
    assert "reasoning" not in names
    assert "search" not in names
    assert names.count("delta") > 5

    meta = events[0][1]
    assert meta["title"] == "你好，请介绍一下自己"
    assert meta["model"] == "flash"
    conv_id = meta["conversation_id"]

    # 消息已落库，且 Markdown 正文完整
    messages = client.get(f"/api/conversations/{conv_id}/messages", headers=headers).json()
    assert [m["role"] for m in messages] == ["user", "assistant"]
    answer = messages[1]["content"]
    assert answer.startswith("## ")
    assert messages[1]["reasoning"] is None
    assert messages[1]["model"] == "flash"
    # 流式 delta 拼接结果 == 落库内容
    assert "".join(e[1]["delta"] for e in events if e[0] == "delta") == answer


def test_stream_deep_thinking_and_web_search(client):
    headers = auth_header(register(client, "erin")["access_token"])
    conv_id = client.post("/api/conversations", json={"title": "新对话"}, headers=headers).json()["id"]
    events = _stream(
        client,
        headers,
        {
            "conversation_id": conv_id,
            "content": "帮我规划一份三天的旅游攻略",
            "model": "pro",
            "deep_thinking": True,
            "web_search": True,
        },
    )
    names = [e[0] for e in events]
    assert names[0] == "meta"
    assert names[1] == "search"
    assert "reasoning" in names
    assert "delta" in names
    assert names[-1] == "done"
    # 事件顺序：search -> reasoning -> delta -> done
    assert names.index("search") < names.index("reasoning") < names.index("delta") < names.index("done")

    meta = events[0][1]
    assert meta["model"] == "pro"
    assert meta["model_label"] == "DeepSeek-V4 Pro"
    assert meta["title"] == "帮我规划一份三天的旅游攻略"

    search_event = events[1][1]
    assert len(search_event["results"]) == 3
    assert all({"title", "url", "snippet"} <= set(r) for r in search_event["results"])

    messages = client.get(f"/api/conversations/{conv_id}/messages", headers=headers).json()
    assistant = messages[1]
    assert assistant["reasoning"] and "联网搜索" in assistant["reasoning"]
    assert len(assistant["search_results"]) == 3
    assert "参考来源" in assistant["content"]
    assert "由 DeepSeek-V4 Pro 生成" in assistant["content"]
    assert "".join(e[1]["delta"] for e in events if e[0] == "delta") == assistant["content"]
    assert "".join(e[1]["delta"] for e in events if e[0] == "reasoning") == assistant["reasoning"]


def test_stream_rejects_foreign_conversation(client):
    owner = auth_header(register(client, "frank")["access_token"])
    intruder = auth_header(register(client, "grace")["access_token"])
    conv_id = client.post("/api/conversations", json={}, headers=owner).json()["id"]

    resp = client.post(
        "/api/chat/stream",
        json={"conversation_id": conv_id, "content": "偷看", "model": "flash"},
        headers=intruder,
    )
    assert resp.status_code == 404
    assert client.post(
        "/api/chat/stream", json={"content": "hi"}, headers={}
    ).status_code == 401
