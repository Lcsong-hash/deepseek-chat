import React, { useEffect, useState } from 'react';
import { api, clearAuth, getCachedUser, getToken, setCachedUser, setToken } from './api.js';
import LoginPage from './pages/LoginPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import { Logo } from './components/Icons.jsx';

export default function App() {
  const [user, setUser] = useState(() => getCachedUser());
  const [bootstrapping, setBootstrapping] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!getToken()) {
        setBootstrapping(false);
        return;
      }
      try {
        const me = await api.me();
        if (!alive) return;
        setUser(me);
        setCachedUser(me);
      } catch {
        clearAuth();
        if (alive) setUser(null);
      } finally {
        if (alive) setBootstrapping(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const handleAuthed = (data) => {
    setToken(data.access_token);
    setCachedUser(data.user);
    setUser(data.user);
  };

  const handleLogout = () => {
    clearAuth();
    setUser(null);
  };

  const handleUserUpdate = (nextUser) => {
    if (!nextUser) return;
    setCachedUser(nextUser);
    setUser(nextUser);
  };

  if (bootstrapping) {
    return (
      <div className="splash-screen">
        <Logo size={48} />
        <div className="splash-text">正在进入 DeepSeek…</div>
      </div>
    );
  }

  if (!user) return <LoginPage onAuthed={handleAuthed} />;

  return <ChatPage user={user} onLogout={handleLogout} onUserUpdate={handleUserUpdate} />;
}
