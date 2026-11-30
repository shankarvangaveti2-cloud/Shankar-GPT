import React, { useMemo, useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Lock, Mail, User } from 'lucide-react';
import { loginUser, registerUser } from '../services/apiClient.js';
import { LogoMark } from './Logo.jsx';

export function AuthGate({ serverStatus, onAuthenticated }) {
  const authInfo = serverStatus?.auth || {
    configured: true,
    supportsAccessCode: false,
    supportsLocalAccounts: true,
    supportsEnvUsers: false,
    missingEnvVars: [],
  };

  const canPasswordLogin = authInfo.supportsLocalAccounts || authInfo.supportsEnvUsers;
  const canRegister = authInfo.supportsLocalAccounts;
  const canAccessCode = authInfo.supportsAccessCode;

  const availableTabs = useMemo(() => {
    const tabs = [];
    if (canPasswordLogin) tabs.push('login');
    if (canRegister) tabs.push('register');
    if (canAccessCode) tabs.push('access_code');
    return tabs.length > 0 ? tabs : ['login'];
  }, [canPasswordLogin, canRegister, canAccessCode]);

  const [selectedTab, setSelectedTab] = useState(availableTabs[0]);
  const tab = availableTabs.includes(selectedTab) ? selectedTab : availableTabs[0];
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      let result;
      if (tab === 'register') {
        result = await registerUser({ name, email, password });
      } else if (tab === 'access_code') {
        result = await loginUser({
          mode: 'access_code',
          name,
          email,
          accessCode,
        });
      } else {
        result = await loginUser({
          mode: 'password',
          email,
          password,
        });
      }
      if (result?.user) {
        onAuthenticated(result.user);
      }
    } catch (err) {
      setError(err?.message || 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-header">
          <LogoMark size={52} />
          <h1 className="auth-title">SHANKARGPT</h1>
          <p className="auth-tagline">Think clearly. Build anything.</p>
          <p className="auth-desc">
            Sign in to protect your conversations and access AI models securely.
          </p>
        </div>

        {!authInfo.configured ? (
          <div className="auth-config-warning" role="alert">
            <AlertCircle size={18} />
            <div>
              <strong>Server authentication configuration needed</strong>
              <p>
                Add the following environment variables in your Vercel Project Settings (or local{' '}
                <code>.env</code>) and redeploy:
              </p>
              <ul>
                {(authInfo.missingEnvVars?.length
                  ? authInfo.missingEnvVars
                  : ['AUTH_SECRET', 'APP_ACCESS_CODE']
                ).map((varName) => (
                  <li key={varName}>
                    <code>{varName}</code>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <>
            <div className="auth-tabs" role="tablist">
              {canPasswordLogin && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'login'}
                  className={`auth-tab ${tab === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTab('login');
                    setError('');
                  }}
                >
                  Sign In
                </button>
              )}
              {canRegister && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'register'}
                  className={`auth-tab ${tab === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTab('register');
                    setError('');
                  }}
                >
                  Create Account
                </button>
              )}
              {canAccessCode && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'access_code'}
                  className={`auth-tab ${tab === 'access_code' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTab('access_code');
                    setError('');
                  }}
                >
                  Access Code
                </button>
              )}
            </div>

            {error && (
              <div className="auth-error" role="alert">
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <form className="auth-form" onSubmit={handleSubmit}>
              {(tab === 'register' || tab === 'access_code') && (
                <div className="form-field">
                  <label htmlFor="auth-name">Full Name</label>
                  <div className="input-with-icon">
                    <User size={16} className="field-icon" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      maxLength={60}
                      placeholder="Shankar"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                    />
                  </div>
                </div>
              )}

              <div className="form-field">
                <label htmlFor="auth-email">Email</label>
                <div className="input-with-icon">
                  <Mail size={16} className="field-icon" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    maxLength={160}
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </div>
              </div>

              {tab === 'access_code' ? (
                <div className="form-field">
                  <label htmlFor="auth-access-code">Workspace Access Code</label>
                  <div className="input-with-icon">
                    <KeyRound size={16} className="field-icon" />
                    <input
                      id="auth-access-code"
                      type={showSecret ? 'text' : 'password'}
                      required
                      placeholder="Enter server APP_ACCESS_CODE"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      className="toggle-secret-btn"
                      onClick={() => setShowSecret((prev) => !prev)}
                      aria-label={showSecret ? 'Hide access code' : 'Show access code'}
                    >
                      {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="form-field">
                  <label htmlFor="auth-password">Password</label>
                  <div className="input-with-icon">
                    <Lock size={16} className="field-icon" />
                    <input
                      id="auth-password"
                      type={showSecret ? 'text' : 'password'}
                      required
                      minLength={tab === 'register' ? 8 : 1}
                      maxLength={128}
                      placeholder={tab === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                    />
                    <button
                      type="button"
                      className="toggle-secret-btn"
                      onClick={() => setShowSecret((prev) => !prev)}
                      aria-label={showSecret ? 'Hide password' : 'Show password'}
                    >
                      {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              )}

              <button type="submit" className="btn-primary auth-submit-btn" disabled={submitting}>
                {submitting
                  ? 'Signing in…'
                  : tab === 'register'
                  ? 'Create Account & Continue'
                  : tab === 'access_code'
                  ? 'Unlock SHANKARGPT'
                  : 'Sign In'}
              </button>
            </form>
          </>
        )}

        <p className="auth-security-footer">
          Protected with HttpOnly signed session cookies & server-side rate limiting.
        </p>
      </div>
    </div>
  );
}
