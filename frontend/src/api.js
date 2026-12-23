// 与后端交互的轻量封装：REST + SSE 流式解析

const TOKEN_KEY = 'deepseek_chat_token';
const USER_KEY = 'deepseek_chat_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getCachedUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setCachedUser(user) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

export function clearAuth() {
  setToken('');
  setCachedUser(null);
}

async function parseError(res) {
  let message = `请求失败（${res.status}）`;
  try {
    const data = await res.json();
    const detail = data?.detail;
    if (typeof detail === 'string') message = detail;
    else if (Array.isArray(detail)) {
      message = detail
        .map((item) => (typeof item === 'string' ? item : item.msg || ''))
        .filter(Boolean)
        .join('；') || message;
    }
  } catch {
    // ignore
  }
  const error = new Error(message);
  error.status = res.status;
  return error;
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return null;
  if (!res.ok) throw await parseError(res);
  return res.json();
}

export const api = {
  // 注册：密码可选（仅用 API Key 也能注册），apiKey 为 DeepSeek API Key
  register: (username, { password, apiKey } = {}) => {
    const body = { username };
    if (password) body.password = password;
    if (apiKey) body.api_key = apiKey;
    return request('/auth/register', { method: 'POST', body, auth: false });
  },
  // 账号密码登录
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: { username, password }, auth: false }),
  // 用户名 + 该账号绑定的 DeepSeek API Key 登录（对话消耗 Key 主人自己的额度）
  loginWithApiKey: (username, apiKey) =>
    request('/auth/login', { method: 'POST', body: { username, api_key: apiKey }, auth: false }),
  me: () => request('/auth/me'),
  updateApiKey: (apiKey) => request('/auth/api-key', { method: 'PUT', body: { api_key: apiKey } }),
  health: () => request('/health', { auth: false }),

  listConversations: () => request('/conversations'),
  createConversation: (payload = {}) =>
    request('/conversations', { method: 'POST', body: payload }),
  renameConversation: (id, title) =>
    request(`/conversations/${id}`, { method: 'PATCH', body: { title } }),
  deleteConversation: (id) => request(`/conversations/${id}`, { method: 'DELETE' }),
  getMessages: (id) => request(`/conversations/${id}/messages`),
};

/**
 * 以 POST + ReadableStream 消费 SSE（EventSource 仅支持 GET，不适用）。
 * handlers: { meta, search, reasoning, delta, done, error }
 */
export async function streamChat(payload, handlers, signal) {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) throw await parseError(res);
  if (!res.body) throw new Error('当前浏览器不支持流式响应');

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatch = (rawFrame) => {
    const frame = rawFrame.replace(/\r\n/g, '\n');
    if (!frame.trim()) return;
    let eventName = 'message';
    const dataLines = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    let data;
    try {
      data = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }
    const handler = handlers[eventName];
    if (handler) handler(data);
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      dispatch(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) dispatch(buffer);
}
