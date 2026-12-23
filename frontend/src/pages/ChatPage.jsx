import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, streamChat } from '../api.js';
import Sidebar from '../components/Sidebar.jsx';
import MessageList from '../components/MessageList.jsx';
import Composer, { MODELS } from '../components/Composer.jsx';
import { IconClose, IconMenu } from '../components/Icons.jsx';

const SUGGESTIONS = [
  '帮我规划一份三天的昆明旅游攻略',
  '用 Python 写一个两数之和的解法并分析复杂度',
  '解释一下 SSE 流式输出是如何工作的',
  '对比一下 DeepSeek Flash 和 V4 Pro 分别适合什么场景',
];

let seq = 0;
const nextId = (prefix) => `${prefix}-${Date.now()}-${seq++}`;

export default function ChatPage({ user, onLogout, onUserUpdate }) {
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [input, setInput] = useState('');
  const [model, setModel] = useState('flash');
  const [deepThinking, setDeepThinking] = useState(false);
  const [webSearch, setWebSearch] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [toast, setToast] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // 绑定 / 更换 DeepSeek API Key 弹窗
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [keySaving, setKeySaving] = useState(false);
  const [keyError, setKeyError] = useState('');

  const abortRef = useRef(null);
  const containerRef = useRef(null);
  const autoScrollRef = useRef(true);
  const loadSeqRef = useRef(0);
  const activeIdRef = useRef(null);
  const streamingRef = useRef(false);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  // 自动滚动到底部（用户手动上滑后暂停）
  useEffect(() => {
    const el = containerRef.current;
    if (el && autoScrollRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const showToast = useCallback((message) => setToast(message || '操作失败'), []);

  const refreshConversations = useCallback(async () => {
    try {
      const list = await api.listConversations();
      setConversations(list);
    } catch {
      // 静默失败，不打断聊天
    }
  }, []);

  const loadMessages = useCallback(
    async (id) => {
      const currentSeq = ++loadSeqRef.current;
      setLoadingMessages(true);
      try {
        const list = await api.getMessages(id);
        if (currentSeq !== loadSeqRef.current) return;
        setMessages(
          (list || []).map((m) => ({
            ...m,
            localId: `s-${m.id}`,
            reasoning: m.reasoning || '',
            search_results: m.search_results || [],
            deepThinking: Boolean(m.reasoning),
            streaming: false,
          })),
        );
        autoScrollRef.current = true;
      } catch (err) {
        if (currentSeq !== loadSeqRef.current) return;
        if (err?.status === 401) {
          onLogout();
          return;
        }
        showToast(err.message || '加载消息失败');
      } finally {
        if (currentSeq === loadSeqRef.current) setLoadingMessages(false);
      }
    },
    [onLogout, showToast],
  );

  const stopStreaming = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
  }, []);

  // 初始化：拉取会话列表，默认打开最近一个会话
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await api.listConversations();
        if (!alive) return;
        setConversations(list);
        if (list.length > 0) {
          setActiveId(list[0].id);
          activeIdRef.current = list[0].id;
          setModel(list[0].model === 'pro' ? 'pro' : 'flash');
          autoScrollRef.current = true;
          loadMessages(list[0].id);
        }
      } catch (err) {
        if (alive && err?.status === 401) onLogout();
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadMessages, onLogout]);

  const sendMessage = async (rawText, { appendUser = true } = {}) => {
    const content = (rawText ?? input).trim();
    if (!content || streamingRef.current) return;

    setInput('');
    setToast('');
    autoScrollRef.current = true;

    const aId = nextId('a');
    const userMsg = { localId: nextId('u'), role: 'user', content };
    const assistantMsg = {
      localId: aId,
      serverId: null,
      role: 'assistant',
      content: '',
      reasoning: '',
      search_results: [],
      model,
      deepThinking,
      webSearch,
      streaming: true,
      startedAt: Date.now(),
    };

    setMessages((prev) => (appendUser ? [...prev, userMsg, assistantMsg] : [...prev, assistantMsg]));
    setStreaming(true);
    streamingRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    const conversationIdAtStart = activeIdRef.current;
    const patch = (fn) => setMessages((prev) => prev.map((m) => (m.localId === aId ? fn(m) : m)));
    const finishPatch = () => {
      patch((m) => {
        if (!m.streaming) return m;
        return {
          ...m,
          streaming: false,
          duration: ((Date.now() - m.startedAt) / 1000).toFixed(1),
          error: m.error || (m.aborted ? '已停止生成' : undefined),
        };
      });
    };

    let gotMeta = false;
    try {
      await streamChat(
        {
          conversation_id: conversationIdAtStart,
          content,
          model,
          deep_thinking: deepThinking,
          web_search: webSearch,
        },
        {
          meta(data) {
            gotMeta = true;
            if (conversationIdAtStart == null) {
              activeIdRef.current = data.conversation_id;
              setActiveId(data.conversation_id);
            }
            const now = new Date().toISOString();
            setConversations((prev) => {
              const existing = prev.find((c) => c.id === data.conversation_id);
              const conv = existing
                ? { ...existing, title: data.title, model: data.model, updated_at: now }
                : { id: data.conversation_id, title: data.title, model: data.model, created_at: now, updated_at: now };
              return [conv, ...prev.filter((c) => c.id !== data.conversation_id)];
            });
            patch((m) => ({ ...m, serverId: data.assistant_message_id, model: data.model }));
          },
          search(data) {
            patch((m) => ({ ...m, search_results: data.results || [] }));
          },
          reasoning(data) {
            patch((m) => ({ ...m, reasoning: (m.reasoning || '') + (data.delta || '') }));
          },
          delta(data) {
            patch((m) => ({ ...m, content: (m.content || '') + (data.delta || '') }));
          },
          done(data) {
            patch((m) => ({
              ...m,
              serverId: data.message_id ?? m.serverId,
              streaming: false,
              duration: ((Date.now() - m.startedAt) / 1000).toFixed(1),
            }));
          },
          error(data) {
            const msg = data.message || '生成出错，请重试';
            patch((m) => ({ ...m, streaming: false, error: msg }));
            showToast(msg);
          },
        },
        controller.signal,
      );
      finishPatch();
      if (gotMeta) refreshConversations();
    } catch (err) {
      if (err?.name === 'AbortError') {
        patch((m) => ({
          ...m,
          streaming: false,
          aborted: true,
          duration: ((Date.now() - m.startedAt) / 1000).toFixed(1),
          error: m.content || m.reasoning ? undefined : '已停止生成',
        }));
      } else {
        const msg = err?.message || '发送失败，请稍后重试';
        showToast(msg);
        if (err?.status === 401) {
          onLogout();
        } else {
          setMessages((prev) =>
            prev.filter((m) => !(m.localId === aId && !m.content && !m.reasoning)),
          );
          if (!gotMeta) setInput(content);
        }
      }
    } finally {
      setStreaming(false);
      streamingRef.current = false;
      abortRef.current = null;
    }
  };

  const handleRegenerate = () => {
    if (streamingRef.current) return;
    let lastUser = null;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        lastUser = messages[i];
        break;
      }
    }
    if (!lastUser) return;
    setMessages((prev) => {
      const next = [...prev];
      if (next.length && next[next.length - 1].role === 'assistant') next.pop();
      return next;
    });
    sendMessage(lastUser.content, { appendUser: false });
  };

  const handleNewChat = () => {
    if (streamingRef.current) stopStreaming();
    loadSeqRef.current += 1;
    setSidebarOpen(false);
    setActiveId(null);
    activeIdRef.current = null;
    setMessages([]);
    setInput('');
  };

  const handleSelect = (id) => {
    setSidebarOpen(false);
    if (id === activeIdRef.current && !streamingRef.current) return;
    if (streamingRef.current) stopStreaming();
    const target = conversations.find((c) => c.id === id);
    if (target?.model) setModel(target.model === 'pro' ? 'pro' : 'flash');
    setActiveId(id);
    activeIdRef.current = id;
    setMessages([]);
    loadMessages(id);
  };

  const handleRename = async (id, title) => {
    try {
      const updated = await api.renameConversation(id, title);
      setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, ...updated } : c)));
    } catch (err) {
      if (err?.status === 401) onLogout();
      else showToast(err.message || '重命名失败');
      throw err;
    }
  };

  const handleDelete = async (conv) => {
    if (!window.confirm(`确定删除会话「${conv.title}」吗？删除后聊天记录不可恢复。`)) return;
    try {
      if (conv.id === activeIdRef.current && streamingRef.current) stopStreaming();
      await api.deleteConversation(conv.id);
      const remaining = conversations.filter((c) => c.id !== conv.id);
      setConversations(remaining);
      if (conv.id === activeIdRef.current) {
        loadSeqRef.current += 1;
        if (remaining.length > 0) {
          setActiveId(remaining[0].id);
          activeIdRef.current = remaining[0].id;
          setModel(remaining[0].model === 'pro' ? 'pro' : 'flash');
          setMessages([]);
          autoScrollRef.current = true;
          loadMessages(remaining[0].id);
        } else {
          setActiveId(null);
          activeIdRef.current = null;
          setMessages([]);
        }
      }
    } catch (err) {
      if (err?.status === 401) onLogout();
      else showToast(err.message || '删除会话失败');
    }
  };

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    autoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const openKeyModal = () => {
    setKeyDraft('');
    setKeyError('');
    setKeyModalOpen(true);
  };

  const closeKeyModal = () => {
    if (keySaving) return;
    setKeyModalOpen(false);
    setKeyError('');
  };

  const handleSaveKey = async (e) => {
    e.preventDefault();
    const key = keyDraft.trim();
    if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(key)) {
      setKeyError('API Key 格式不正确（应为 sk- 开头，可在 platform.deepseek.com 创建）');
      return;
    }
    setKeySaving(true);
    setKeyError('');
    try {
      const updated = await api.updateApiKey(key);
      onUserUpdate?.(updated);
      setKeyModalOpen(false);
      setKeyDraft('');
      showToast(`API Key 已更新（${updated.api_key_hint}），后续对话使用你的 Key 计费`);
    } catch (err) {
      if (err?.status === 401) onLogout();
      else setKeyError(err.message || '保存失败，请稍后重试');
    } finally {
      setKeySaving(false);
    }
  };

  const activeConv = conversations.find((c) => c.id === activeId);
  const modelLabel = MODELS.find((m) => m.value === model)?.label || 'DeepSeek';

  return (
    <div className="chat-layout">
      <Sidebar
        user={user}
        conversations={conversations}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={handleNewChat}
        onRename={handleRename}
        onDelete={handleDelete}
        onLogout={onLogout}
        onChangeKey={openKeyModal}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="chat-main">
        <header className="chat-header">
          <button
            type="button"
            className="icon-btn header-menu"
            onClick={() => setSidebarOpen(true)}
            aria-label="打开会话列表"
          >
            <IconMenu />
          </button>
          <div className="chat-header-title" title={activeConv?.title || '新对话'}>
            {activeConv?.title || '新对话'}
          </div>
          <div className="chat-header-right">
            <span className="header-model-pill">{modelLabel}</span>
          </div>
        </header>

        {loadingMessages ? (
          <div className="messages-loading">
            <span className="typing-dots"><i /><i /><i /></span>
            <span>正在加载会话…</span>
          </div>
        ) : (
          <MessageList
            messages={messages}
            streaming={streaming}
            onRegenerate={handleRegenerate}
            onSuggestion={(text) => sendMessage(text)}
            suggestions={SUGGESTIONS}
            containerRef={containerRef}
            onScroll={handleScroll}
          />
        )}

        <Composer
          value={input}
          onChange={setInput}
          onSend={sendMessage}
          onStop={stopStreaming}
          streaming={streaming}
          model={model}
          onModelChange={setModel}
          deepThinking={deepThinking}
          onToggleThinking={() => setDeepThinking((v) => !v)}
          webSearch={webSearch}
          onToggleSearch={() => setWebSearch((v) => !v)}
        />
      </main>

      {keyModalOpen && (
        <div
          className="modal-mask"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeKeyModal();
          }}
        >
          <form
            className="modal-card"
            onSubmit={handleSaveKey}
            role="dialog"
            aria-modal="true"
            aria-labelledby="key-modal-title"
          >
            <h3 id="key-modal-title">{user?.has_api_key ? '更换 DeepSeek API Key' : '绑定 DeepSeek API Key'}</h3>
            <p className="modal-desc">
              当前：{user?.has_api_key ? user.api_key_hint : '未绑定'}。Key 会先联网校验有效性，再加密保存在服务器，仅用于你本人的对话；
              保存后立即生效，对话产生的 token 计入新 Key 的账户。
            </p>
            <label className="field">
              <span>新的 API Key</span>
              <input
                type="password"
                value={keyDraft}
                autoFocus
                spellCheck={false}
                autoComplete="off"
                placeholder="sk-xxxxxxxxxxxxxxxxxxxxxxxx"
                onChange={(e) => {
                  setKeyDraft(e.target.value);
                  if (keyError) setKeyError('');
                }}
                maxLength={128}
                disabled={keySaving}
              />
            </label>
            {keyError && (
              <div className="auth-error" role="alert">
                {keyError}
              </div>
            )}
            <div className="modal-actions">
              <button type="button" className="modal-btn ghost" onClick={closeKeyModal} disabled={keySaving}>
                取消
              </button>
              <button type="submit" className="modal-btn primary" disabled={keySaving}>
                {keySaving ? '正在校验…' : '校验并保存'}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="toast" role="alert">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} aria-label="关闭提示">
            <IconClose width={14} height={14} />
          </button>
        </div>
      )}
    </div>
  );
}
