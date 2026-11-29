import React, { useCallback, useEffect, useState } from 'react';
import { AuthGate } from './components/AuthGate.jsx';
import { LogoMark } from './components/Logo.jsx';
import { ChatPage } from './pages/ChatPage.jsx';
import { fetchSession, logoutUser } from './services/apiClient.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [serverStatus, setServerStatus] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [initError, setInitError] = useState('');

  const loadSession = useCallback(async () => {
    setInitializing(true);
    setInitError('');
    try {
      const data = await fetchSession();
      setUser(data.authenticated ? data.user : null);
      setServerStatus(data.status || null);
    } catch (err) {
      setInitError(err?.message || 'Unable to connect to the SHANKARGPT backend.');
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const handleLogout = useCallback(async () => {
    try {
      await logoutUser();
    } catch {
      // Clear local session state even if network fails
    }
    setUser(null);
  }, []);

  const handleSessionExpired = useCallback(() => {
    setUser(null);
  }, []);

  if (initializing) {
    return (
      <div className="splash-screen">
        <LogoMark size={48} className="pulse-logo" />
        <span className="splash-label">Loading SHANKARGPT…</span>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="splash-screen">
        <LogoMark size={48} />
        <p className="splash-error">{initError}</p>
        <button type="button" className="btn-primary" onClick={loadSession}>
          Retry Connection
        </button>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        serverStatus={serverStatus}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          loadSession();
        }}
      />
    );
  }

  return (
    <ChatPage
      user={user}
      serverStatus={serverStatus}
      onServerStatusChange={setServerStatus}
      onLogout={handleLogout}
      onSessionExpired={handleSessionExpired}
    />
  );
}
