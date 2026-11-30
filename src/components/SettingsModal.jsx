import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';

export function SettingsModal({
  isOpen,
  settings,
  serverStatus,
  conversationsCount,
  onUpdateSettings,
  onRefreshStatus,
  onExportConversations,
  onClearAllConversations,
  onClose,
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const closeBtnRef = useRef(null);

  const handleClose = useCallback(() => {
    setConfirmClear(false);
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    closeBtnRef.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const openaiStatus = serverStatus?.providers?.openai;
  const geminiStatus = serverStatus?.providers?.gemini;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus?.();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={handleClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="settings-modal-title" className="modal-title">
              Settings
            </h2>
            <p className="modal-subtitle">Configure AI provider, streaming, and chat preferences.</p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn"
            onClick={handleClose}
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Provider Selection */}
          <section className="settings-section">
            <div className="settings-section-head">
              <h3>AI Provider</h3>
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={handleRefresh}
                disabled={refreshing}
              >
                <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
                <span>Check status</span>
              </button>
            </div>

            <div className="provider-options">
              <label
                className={`provider-option-card ${
                  settings.provider === 'openai' ? 'selected' : ''
                }`}
              >
                <input
                  type="radio"
                  name="ai-provider"
                  value="openai"
                  checked={settings.provider === 'openai'}
                  onChange={() => onUpdateSettings({ ...settings, provider: 'openai' })}
                />
                <div className="provider-option-body">
                  <div className="provider-option-top">
                    <span className="provider-option-name">OpenAI</span>
                    <span
                      className={`status-pill ${
                        openaiStatus?.configured ? 'status-ok' : 'status-warn'
                      }`}
                    >
                      {openaiStatus?.configured ? (
                        <>
                          <CheckCircle2 size={12} />
                          <span>Configured</span>
                        </>
                      ) : (
                        <>
                          <XCircle size={12} />
                          <span>Key Missing</span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="provider-option-meta">
                    Model: <code>{openaiStatus?.model || 'gpt-4o-mini'}</code> · Env:{' '}
                    <code>OPENAI_API_KEY</code>
                  </div>
                </div>
              </label>

              <label
                className={`provider-option-card ${
                  settings.provider === 'gemini' ? 'selected' : ''
                }`}
              >
                <input
                  type="radio"
                  name="ai-provider"
                  value="gemini"
                  checked={settings.provider === 'gemini'}
                  onChange={() => onUpdateSettings({ ...settings, provider: 'gemini' })}
                />
                <div className="provider-option-body">
                  <div className="provider-option-top">
                    <span className="provider-option-name">Google Gemini</span>
                    <span
                      className={`status-pill ${
                        geminiStatus?.configured ? 'status-ok' : 'status-warn'
                      }`}
                    >
                      {geminiStatus?.configured ? (
                        <>
                          <CheckCircle2 size={12} />
                          <span>Configured</span>
                        </>
                      ) : (
                        <>
                          <XCircle size={12} />
                          <span>Key Missing</span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="provider-option-meta">
                    Model: <code>{geminiStatus?.model || 'gemini-2.5-flash'}</code> · Env:{' '}
                    <code>GEMINI_API_KEY</code>
                  </div>
                </div>
              </label>
            </div>

            <p className="settings-security-note">
              <ShieldCheck size={14} />
              <span>
                API keys are stored securely server-side in environment variables and are never sent to the browser.
              </span>
            </p>
          </section>

          {/* Streaming Toggle */}
          <section className="settings-section">
            <div className="toggle-row">
              <div>
                <div className="toggle-title">Stream responses</div>
                <div className="toggle-desc">
                  Display tokens in real time as the AI model generates them.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.stream}
                className={`switch-btn ${settings.stream ? 'on' : ''}`}
                onClick={() => onUpdateSettings({ ...settings, stream: !settings.stream })}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </section>

          {/* Custom Instructions */}
          <section className="settings-section">
            <label htmlFor="custom-system-prompt" className="settings-label">
              Custom Instructions (optional)
            </label>
            <textarea
              id="custom-system-prompt"
              className="settings-textarea"
              rows={3}
              maxLength={2000}
              placeholder="E.g. Always provide concise answers with practical TypeScript examples."
              value={settings.systemPrompt}
              onChange={(e) =>
                onUpdateSettings({ ...settings, systemPrompt: e.target.value })
              }
            />
          </section>

          {/* Data Controls */}
          <section className="settings-section settings-section-last">
            <h3>Conversation History ({conversationsCount})</h3>
            <div className="data-actions-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={onExportConversations}
                disabled={conversationsCount === 0}
              >
                <Download size={15} />
                <span>Export JSON</span>
              </button>

              {confirmClear ? (
                <div className="confirm-clear-group">
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => {
                      onClearAllConversations();
                      setConfirmClear(false);
                    }}
                  >
                    Confirm Clear All
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setConfirmClear(false)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-danger-outline"
                  onClick={() => setConfirmClear(true)}
                  disabled={conversationsCount === 0}
                >
                  <Trash2 size={15} />
                  <span>Clear All Chats</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
