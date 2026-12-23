import React, { useState } from 'react';
import { api } from '../api.js';
import { Logo } from '../components/Icons.jsx';

export default function LoginPage({ onAuthed }) {
  const [mode, setMode] = useState('login'); // login | register
  const [loginBy, setLoginBy] = useState('apikey'); // apikey | password
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isRegister = mode === 'register';
  const useApiKey = isRegister || loginBy === 'apikey';

  const switchMode = () => {
    setMode(isRegister ? 'login' : 'register');
    setError('');
  };

  const switchLoginBy = () => {
    setLoginBy(loginBy === 'apikey' ? 'password' : 'apikey');
    setError('');
  };

  const validate = () => {
    const name = username.trim();
    const key = apiKey.trim();
    if (!name) return '请输入用户名';
    if (isRegister && (name.length < 3 || name.length > 20)) return '用户名长度需为 3–20 位';
    if (!useApiKey && !password) return '请输入密码';
    if (isRegister && password) {
      if (password.length < 6) return '密码长度至少 6 位';
      if (password !== confirm) return '两次输入的密码不一致';
    }
    if (useApiKey) {
      if (!key) return '请输入 DeepSeek API Key';
      if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(key)) {
        return 'API Key 格式不正确（应为 sk- 开头，可在 platform.deepseek.com 创建）';
      }
    }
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
      const name = username.trim();
      let data;
      if (isRegister) {
        data = await api.register(name, { password, apiKey: apiKey.trim() });
      } else if (loginBy === 'apikey') {
        data = await api.loginWithApiKey(name, apiKey.trim());
      } else {
        data = await api.login(name, password);
      }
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

          {useApiKey && (
            <label className="field">
              <span>DeepSeek API Key</span>
              <input
                type="password"
                value={apiKey}
                autoComplete="off"
                spellCheck={false}
                placeholder="sk-xxxxxxxxxxxxxxxxxxxxxxxx"
                onChange={(e) => setApiKey(e.target.value)}
                maxLength={128}
              />
              <small className="field-hint">
                {isRegister
                  ? '注册时会联网校验；Key 加密保存，仅用于你本人的对话，消耗的是你自己的额度'
                  : '用注册时绑定的 API Key 登录，对话 token 全部计入你自己的 DeepSeek 账户'}
              </small>
            </label>
          )}

          {!useApiKey && (
            <label className="field">
              <span>密码</span>
              <input
                type="password"
                value={password}
                autoComplete="current-password"
                placeholder="请输入密码"
                onChange={(e) => setPassword(e.target.value)}
                maxLength={64}
              />
            </label>
          )}

          {isRegister && (
            <>
              <label className="field">
                <span>设置密码（可选）</span>
                <input
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  placeholder="留空则仅用 API Key 登录；填写后也可用密码登录"
                  onChange={(e) => setPassword(e.target.value)}
                  maxLength={64}
                />
              </label>
              <label className="field field-anim">
                <span>确认密码</span>
                <input
                  type="password"
                  value={confirm}
                  autoComplete="new-password"
                  placeholder="再次输入密码"
                  onChange={(e) => setConfirm(e.target.value)}
                  maxLength={64}
                />
              </label>
            </>
          )}

          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? '请稍候…' : isRegister ? '注册并进入' : useApiKey ? '使用 API Key 登录' : '登录'}
          </button>

          {!isRegister && (
            <button type="button" className="auth-alt" onClick={switchLoginBy}>
              {useApiKey ? '改用账号密码登录' : '改用 DeepSeek API Key 登录'}
            </button>
          )}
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
