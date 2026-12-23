import React, { useEffect, useRef, useState } from 'react';
import Markdown from './Markdown.jsx';
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconGlobe,
  IconRefresh,
  IconSearch,
  IconThink,
} from './Icons.jsx';

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function SearchPanel({ results, pending }) {
  const [open, setOpen] = useState(true);
  if (!results?.length) return null;
  return (
    <div className={`search-panel ${open ? 'open' : ''}`}>
      <button type="button" className="panel-toggle" onClick={() => setOpen((v) => !v)}>
        <span className="panel-icon">
          <IconGlobe width={15} height={15} />
        </span>
        <span className="panel-title">
          {pending ? '正在联网搜索…' : `已搜索 ${results.length} 个来源`}
        </span>
        {open ? <IconChevronDown width={15} height={15} /> : <IconChevronRight width={15} height={15} />}
      </button>
      {open && (
        <div className="search-list">
          {results.map((item, idx) => (
            <a
              key={`${item.url}-${idx}`}
              className="search-card"
              href={item.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              <div className="search-card-top">
                <span className="search-index">{idx + 1}</span>
                <span className="search-card-title">{item.title}</span>
              </div>
              <div className="search-card-snippet">{item.snippet}</div>
              <div className="search-card-host">
                <IconSearch width={12} height={12} />
                <span>{hostOf(item.url)}</span>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function ThinkingPanel({ text, active, duration }) {
  const [open, setOpen] = useState(active);
  const prevActive = useRef(active);

  useEffect(() => {
    if (active) setOpen(true);
    else if (prevActive.current) setOpen(false);
    prevActive.current = active;
  }, [active]);

  if (!text && !active) return null;

  return (
    <div className={`think-panel ${open ? 'open' : ''} ${active ? 'active' : ''}`}>
      <button type="button" className="panel-toggle think-toggle" onClick={() => setOpen((v) => !v)}>
        <span className="panel-icon think-icon">
          <IconThink width={14} height={14} />
        </span>
        <span className="panel-title">
          {active ? '正在深度思考…' : `已深度思考${duration ? `（用时 ${duration} 秒）` : ''}`}
        </span>
        {open ? <IconChevronDown width={15} height={15} /> : <IconChevronRight width={15} height={15} />}
      </button>
      {open && (
        <div className="think-content">
          {text ? text : '正在分析问题、拆解步骤…'}
          {active && <span className="typing-dots"><i /><i /><i /></span>}
        </div>
      )}
    </div>
  );
}

function AssistantMessage({ message, isLast, streaming, onRegenerate }) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const thinkingActive = message.streaming && message.deepThinking;
  const showThinking = Boolean(message.reasoning) || Boolean(thinkingActive && !message.content);
  const isLong = (message.reasoning || '').length > 360;
  const reasoningText = isLong && !expanded && !thinkingActive
    ? `${message.reasoning.slice(0, 360)}…`
    : message.reasoning;

  return (
    <div className="msg-row assistant">
      <div className="msg-avatar ai">
        <span>DS</span>
      </div>
      <div className="msg-body">
        {message.search_results?.length > 0 && (
          <SearchPanel results={message.search_results} pending={message.streaming && !message.content} />
        )}

        {showThinking && (
          <ThinkingPanel text={reasoningText} active={thinkingActive} duration={message.duration} />
        )}
        {isLong && !thinkingActive && (
          <button type="button" className="think-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '收起思考过程' : '展开完整思考过程'}
          </button>
        )}

        {message.content ? (
          <>
            <div className="msg-content">
              <Markdown content={message.content} />
              {message.streaming && <span className="stream-cursor" />}
            </div>
            {!message.streaming && (
              <div className="msg-actions">
                <button type="button" className="action-btn" onClick={copy}>
                  {copied ? <IconCheck width={15} height={15} /> : <IconCopy width={15} height={15} />}
                  <span>{copied ? '已复制' : '复制'}</span>
                </button>
                {isLast && !streaming && (
                  <button type="button" className="action-btn" onClick={onRegenerate}>
                    <IconRefresh width={15} height={15} />
                    <span>重新生成</span>
                  </button>
                )}
                {message.model && (
                  <span className="model-badge">
                    {message.model === 'pro' ? 'DeepSeek-V4 Pro' : 'DeepSeek-V4.1-Flash'}
                  </span>
                )}
              </div>
            )}
          </>
        ) : (
          !showThinking &&
          message.streaming && (
            <div className="msg-content pending">
              <span className="typing-dots"><i /><i /><i /></span>
            </div>
          )
        )}

        {message.error && <div className="msg-error">{message.error}</div>}
      </div>
    </div>
  );
}

export default function MessageList({
  messages,
  streaming,
  onRegenerate,
  onSuggestion,
  suggestions,
  containerRef,
  onScroll,
}) {
  const hasMessages = messages.length > 0;

  return (
    <div className="messages-scroll" ref={containerRef} onScroll={onScroll}>
      <div className={`messages-inner ${hasMessages ? '' : 'welcome-mode'}`}>
        {!hasMessages && (
          <div className="welcome">
            <div className="welcome-logo">
              <svg width="56" height="56" viewBox="0 0 64 64" aria-hidden="true">
                <defs>
                  <linearGradient id="welcome-grad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#6b8afd" />
                    <stop offset="100%" stopColor="#3d5afe" />
                  </linearGradient>
                </defs>
                <rect width="64" height="64" rx="18" fill="url(#welcome-grad)" />
                <path
                  d="M13 35.5c7.5 3 13 .6 18.2-4.2 4.8-4.4 9.6-6.6 17-4.4-1.6 12.4-11 21.6-22.6 21.6-7.4 0-12.4-4.6-14.8-9.6 1.2-.7 2.4-2.4 2.2-3.4Z"
                  fill="#ffffff"
                />
                <circle cx="43" cy="23.5" r="2.6" fill="#1d2b6b" />
              </svg>
            </div>
            <h2>Hi，我是 DeepSeek</h2>
            <p>我可以帮你写作、分析、编程、规划行程，支持深度思考与联网搜索</p>
            <div className="suggestions">
              {suggestions.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="suggestion-card"
                  onClick={() => onSuggestion(text)}
                >
                  <span className="suggestion-icon">
                    <IconSearch width={15} height={15} />
                  </span>
                  <span>{text}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message, index) =>
          message.role === 'user' ? (
            <div className="msg-row user" key={message.localId || message.id}>
              <div className="user-bubble">{message.content}</div>
            </div>
          ) : (
            <AssistantMessage
              key={message.localId || message.id}
              message={message}
              streaming={streaming}
              isLast={index === messages.length - 1}
              onRegenerate={onRegenerate}
            />
          ),
        )}
      </div>
    </div>
  );
}
