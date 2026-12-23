import React, { useEffect, useState } from 'react';
import { IconLogout, IconPencil, IconPlus, IconTrash, Logo } from './Icons.jsx';

function ConversationItem({ item, active, onSelect, onRename, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(item.title);
  }, [item.title, editing]);

  const startRename = (e) => {
    e.stopPropagation();
    setDraft(item.title);
    setEditing(true);
  };

  const cancelRename = () => {
    setEditing(false);
    setDraft(item.title);
  };

  const submitRename = async () => {
    const title = draft.trim();
    if (!title) {
      cancelRename();
      return;
    }
    if (title === item.title) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(item.id, title);
      setEditing(false);
    } catch {
      // 错误由上层 toast 提示，保持编辑态便于重试
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="conv-item editing">
        <input
          className="conv-rename-input"
          value={draft}
          autoFocus
          maxLength={60}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={submitRename}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelRename();
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      className={`conv-item ${active ? 'active' : ''}`}
      onClick={() => onSelect(item.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect(item.id);
      }}
      title={item.title}
    >
      <span className="conv-title">{item.title || '新对话'}</span>
      <span className="conv-actions">
        <button
          type="button"
          className="icon-btn"
          title="重命名"
          aria-label="重命名会话"
          onClick={startRename}
        >
          <IconPencil width={15} height={15} />
        </button>
        <button
          type="button"
          className="icon-btn danger"
          title="删除"
          aria-label="删除会话"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(item);
          }}
        >
          <IconTrash width={15} height={15} />
        </button>
      </span>
    </div>
  );
}

export default function Sidebar({
  user,
  conversations,
  activeId,
  onSelect,
  onNew,
  onRename,
  onDelete,
  onLogout,
  onChangeKey,
  open,
  onClose,
}) {
  return (
    <>
      {open && <div className="sidebar-mask" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-top">
          <div className="brand-row">
            <Logo size={28} />
            <span className="brand-name">DeepSeek</span>
          </div>
          <button type="button" className="new-chat-btn" onClick={onNew}>
            <IconPlus width={16} height={16} />
            <span>新建对话</span>
          </button>
        </div>

        <div className="conv-list" role="list">
          {conversations.length === 0 ? (
            <div className="conv-empty">还没有会话，点击上方「新建对话」开始聊天</div>
          ) : (
            conversations.map((item) => (
              <ConversationItem
                key={item.id}
                item={item}
                active={item.id === activeId}
                onSelect={(id) => {
                  onSelect(id);
                  onClose?.();
                }}
                onRename={onRename}
                onDelete={onDelete}
              />
            ))
          )}
        </div>

        <div className="sidebar-footer">
          <div className="user-chip">
            <div className="avatar">{(user?.username || 'U').slice(0, 1).toUpperCase()}</div>
            <div className="user-meta">
              <div className="user-name">{user?.username}</div>
              <div className="user-status" title="对话使用的 DeepSeek API Key（仅显示脱敏尾号）">
                {user?.has_api_key ? `个人 Key ${user.api_key_hint}` : '未绑定 API Key'}
              </div>
            </div>
          </div>
          <div className="footer-actions">
            <button type="button" className="logout-btn key-btn" title="绑定或更换 DeepSeek API Key" onClick={onChangeKey}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="7.5" cy="15.5" r="4.5" />
                <path d="M10.8 12.2 20 3M15 8l3 3M18 5l2.5 2.5" />
              </svg>
              <span>更换 Key</span>
            </button>
            <button type="button" className="logout-btn" title="退出登录" onClick={onLogout}>
              <IconLogout width={17} height={17} />
              <span>退出</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
