import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw } from 'lucide-react';
import { LogoMark } from './Logo.jsx';
import { MarkdownRenderer } from './MarkdownRenderer.jsx';

export function ChatMessage({
  message,
  isStreaming = false,
  canRegenerate = false,
  onRegenerate,
  onRetry,
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  const handleCopy = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  if (isUser) {
    return (
      <div className="message-row message-row-user">
        <div className="user-bubble-group">
          <div className="user-bubble">{message.content}</div>
          <div className="message-actions user-actions">
            <button
              type="button"
              className="action-icon-btn"
              onClick={handleCopy}
              title="Copy message"
              aria-label="Copy message"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const providerLabel =
    message.provider === 'gemini'
      ? `Gemini${message.model ? ` · ${message.model}` : ''}`
      : `OpenAI${message.model ? ` · ${message.model}` : ''}`;

  return (
    <div className="message-row message-row-assistant">
      <div className="assistant-avatar">
        <LogoMark size={28} />
      </div>

      <div className="assistant-body">
        <div className="assistant-meta">
          <span className="assistant-name">SHANKARGPT</span>
          {message.provider && <span className="provider-tag">{providerLabel}</span>}
        </div>

        {message.error ? (
          <div className="message-error-card" role="alert">
            <div className="error-card-header">
              <AlertTriangle size={16} />
              <span>{message.error}</span>
            </div>
            {message.errorHelp && <p className="error-card-help">{message.errorHelp}</p>}
            {onRetry && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => onRetry(message.id)}
              >
                <RefreshCw size={13} />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : isStreaming && !message.content ? (
          <div className="thinking-indicator" aria-label="SHANKARGPT is thinking">
            <span className="thinking-dot" />
            <span className="thinking-dot" />
            <span className="thinking-dot" />
            <span className="thinking-label">Thinking…</span>
          </div>
        ) : (
          <div className={isStreaming ? 'streaming-content' : ''}>
            <MarkdownRenderer content={message.content} />
            {isStreaming && <span className="stream-cursor" aria-hidden="true" />}
          </div>
        )}

        {!isStreaming && !message.error && message.content && (
          <div className="message-actions">
            <button
              type="button"
              className="action-icon-btn"
              onClick={handleCopy}
              title="Copy response"
              aria-label="Copy response"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {canRegenerate && onRegenerate && (
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => onRegenerate(message.id)}
                title="Regenerate response"
                aria-label="Regenerate response"
              >
                <RefreshCw size={14} />
                <span>Regenerate</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
