import React, { useEffect, useRef } from 'react';
import {
  IconChevronDown,
  IconGlobe,
  IconSend,
  IconStop,
  IconThink,
} from './Icons.jsx';

export const MODELS = [
  { value: 'flash', label: 'DeepSeek-V4.1-Flash' },
  { value: 'pro', label: 'DeepSeek-V4 Pro' },
];

export default function Composer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  model,
  onModelChange,
  deepThinking,
  onToggleThinking,
  webSearch,
  onToggleSearch,
}) {
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const submit = () => {
    if (streaming) return;
    const text = value.trim();
    if (!text) return;
    onSend(text);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const canSend = value.trim().length > 0 && !streaming;

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={textareaRef}
          value={value}
          rows={1}
          maxLength={8000}
          placeholder="给 DeepSeek 发送消息"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={streaming}
        />
        <div className="composer-toolbar">
          <div className="toolbar-left">
            <button
              type="button"
              className={`pill-toggle ${deepThinking ? 'active' : ''}`}
              onClick={onToggleThinking}
              aria-pressed={deepThinking}
              title="开启后展示模型的思考推理过程"
            >
              <IconThink width={15} height={15} />
              <span>深度思考</span>
            </button>
            <button
              type="button"
              className={`pill-toggle ${webSearch ? 'active' : ''}`}
              onClick={onToggleSearch}
              aria-pressed={webSearch}
              title="开启后先联网检索相关资料再回答"
            >
              <IconGlobe width={15} height={15} />
              <span>联网搜索</span>
            </button>
          </div>

          <div className="toolbar-right">
            <div className="model-select" title="切换模型">
              <select
                value={model}
                onChange={(e) => onModelChange(e.target.value)}
                aria-label="选择模型"
                disabled={streaming}
              >
                {MODELS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <IconChevronDown width={14} height={14} className="select-arrow" />
            </div>

            {streaming ? (
              <button type="button" className="send-btn stop" onClick={onStop} title="停止生成">
                <IconStop width={16} height={16} />
              </button>
            ) : (
              <button
                type="button"
                className="send-btn"
                onClick={submit}
                disabled={!canSend}
                title="发送（Enter）"
              >
                <IconSend width={17} height={17} />
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="composer-hint">
        Enter 发送 · Shift + Enter 换行 · 内容由 AI 生成，请注意甄别
      </div>
    </div>
  );
}
