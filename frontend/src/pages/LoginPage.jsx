import React, { useState } from 'react';
import { api } from '../api.js';
import { Logo } from '../components/Icons.jsx';

export default function LoginPage({ onAuthed }) {
  const [mode, setMode] = useState('login'); // login | register
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isRegister = mode === 'register';

  const switchMode = () => {
    setMode(isRegister ? 'login' : 'register');
    setError('');
  };

  const validate = () => {
    const name = username.trim();
    if (!name) return '请输入用户名';
    if (isRegister && (name.length < 3 || name.length > 20)) return '用户名长度需为 3–20 位';
    if (!password) return '请输入密码';
    if (isRegister && password.length < 6) return '密码长度至少 6 位';
    if (isRegister && password !== confirm) return '两次输入的密码不一致';
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const msg = validate();
    if (msg) {
      setError(msg);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = isRegister
        ? await api.register(username.trim(), password)
        : await api.login(username.trim(), password);
      onAuthed(data);
    } catch (err) {
      setError(err.message || '操作失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-1" />
      <div className="auth-glow auth-glow-2" />
      <div className="auth-card">
        <div className="auth-brand">
          <Logo size={44} />
          <div>
            <h1>DeepSeek</h1>
            <p>探索未至之境 · AI 对话助手</p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            className={`auth-tab ${!isRegister ? 'active' : ''}`}
            onClick={() => !isRegister || switchMode()}
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            className={`auth-tab ${isRegister ? 'active' : ''}`}
            onClick={() => isRegister || switchMode()}
          >
            注册
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span>用户名</span>
            <input
              type="text"
              value={username}
              autoComplete="username"
              autoFocus
              placeholder={isRegister ? '3–20 位字母、数字、下划线或中文' : '请输入用户名'}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={20}
            />
          </label>

          <label className="field">
            <span>密码</span>
            <input
              type="password"
              value={password}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              placeholder={isRegister ? '至少 6 位密码' : '请输入密码'}
              onChange={(e) => setPassword(e.target.value)}
              maxLength={64}
            />
          </label>

          {isRegister && (
            <label className="field field-anim">
              <span>确认密码</span>
              <input
                type="password"
                value={confirm}
                autoComplete="new-password"
                placeholder="请再次输入密码"
                onChange={(e) => setConfirm(e.target.value)}
                maxLength={64}
              />
            </label>
          )}

          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? '请稍候…' : isRegister ? '注册并进入' : '登录'}
          </button>
        </form>

        <div className="auth-switch">
          {isRegister ? '已有账号？' : '还没有账号？'}
          <button type="button" onClick={switchMode}>
            {isRegister ? '去登录' : '立即注册'}
          </button>
        </div>

        <p className="auth-note">登录后即可使用流式对话、深度思考、联网搜索与多会话管理</p>
      </div>
    </div>
  );
}
