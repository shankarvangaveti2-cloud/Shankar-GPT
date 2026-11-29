import React from 'react';
import { AlertCircle, Code2, Cpu, FileText, Sparkles } from 'lucide-react';
import { LogoMark } from './Logo.jsx';

const STARTER_PROMPTS = [
  {
    icon: Code2,
    title: 'Build a clean React hook',
    prompt: 'Write a reusable React custom hook for debounced search with TypeScript-style JSDoc and abort cancellation.',
  },
  {
    icon: Cpu,
    title: 'Design a scalable API',
    prompt: 'Design a rate-limited Node.js API endpoint architecture with clear error codes and request validation.',
  },
  {
    icon: Sparkles,
    title: 'Explain simply',
    prompt: 'Explain how Server-Sent Events (SSE) compare to WebSockets for streaming AI responses, with trade-offs.',
  },
  {
    icon: FileText,
    title: 'Production launch checklist',
    prompt: 'Create a practical security and deployment checklist for shipping a Vite + Vercel Serverless web app.',
  },
];

export function WelcomeScreen({
  provider = 'openai',
  serverStatus = null,
  onSelectPrompt,
  onOpenSettings,
}) {
  const providerInfo = serverStatus?.providers?.[provider];
  const isProviderConfigured = providerInfo ? providerInfo.configured : true;
  const envVarName = provider === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY';
  const providerLabel = provider === 'gemini' ? 'Google Gemini' : 'OpenAI';

  return (
    <div className="welcome-screen">
      <div className="welcome-hero">
        <div className="welcome-logo-glow">
          <LogoMark size={64} />
        </div>
        <h1 className="welcome-brand">SHANKARGPT</h1>
        <p className="welcome-tagline">Think clearly. Build anything.</p>
        <h2 className="welcome-greeting">How can I help you today?</h2>
      </div>

      {serverStatus && !isProviderConfigured && (
        <div className="setup-banner" role="status">
          <AlertCircle size={18} className="setup-banner-icon" />
          <div className="setup-banner-content">
            <strong>{providerLabel} API key not configured yet</strong>
            <p>
              Set <code>{envVarName}</code> in your <code>.env</code> file (local) or Vercel Project Settings → Environment Variables to start chatting with {providerLabel}.
            </p>
          </div>
          <button type="button" className="btn-secondary btn-sm" onClick={onOpenSettings}>
            Settings
          </button>
        </div>
      )}

      <div className="starter-grid">
        {STARTER_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              className="starter-card"
              onClick={() => onSelectPrompt(item.prompt)}
            >
              <div className="starter-card-icon">
                <Icon size={17} />
              </div>
              <div className="starter-card-text">
                <span className="starter-card-title">{item.title}</span>
                <span className="starter-card-preview">{item.prompt}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
