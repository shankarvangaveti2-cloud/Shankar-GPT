import React, { useEffect, useRef } from 'react';
import { ArrowUp, SlidersHorizontal, Square } from 'lucide-react';

export function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  isLoading = false,
  provider = 'openai',
  modelName = '',
  onOpenSettings,
}) {
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 200);
    el.style.height = `${nextHeight}px`;
  }, [value]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isLoading && value.trim()) {
        onSend();
      }
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isLoading) {
      onStop?.();
      return;
    }
    if (value.trim()) {
      onSend();
    }
  };

  const providerLabel = provider === 'gemini' ? 'Gemini' : 'OpenAI';

  return (
    <div className="composer-container">
      <form className="composer-box" onSubmit={handleSubmit}>
        <textarea
          ref={textareaRef}
          className="composer-textarea"
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message SHANKARGPT..."
          aria-label="Message SHANKARGPT"
          maxLength={16000}
        />

        <div className="composer-toolbar">
          <div className="composer-left">
            <button
              type="button"
              className="composer-provider-pill"
              onClick={onOpenSettings}
              title="Change AI provider in Settings"
            >
              <SlidersHorizontal size={13} />
              <span>{providerLabel}</span>
              {modelName && <span className="composer-model-name">· {modelName}</span>}
            </button>
          </div>

          <div className="composer-right">
            {value.length > 12000 && (
              <span className="composer-char-count">
                {value.length.toLocaleString()} / 16,000
              </span>
            )}

            {isLoading ? (
              <button
                type="button"
                className="composer-send-btn composer-stop-btn"
                onClick={onStop}
                title="Stop generating"
                aria-label="Stop generating"
              >
                <Square size={15} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                className="composer-send-btn"
                disabled={!value.trim()}
                title="Send message (Enter)"
                aria-label="Send message"
              >
                <ArrowUp size={18} strokeWidth={2.3} />
              </button>
            )}
          </div>
        </div>
      </form>

      <p className="composer-footnote">
        <span>Enter to send · Shift + Enter for new line.</span>{' '}
        <span>SHANKARGPT can make mistakes. Check important info.</span>
      </p>
    </div>
  );
}
