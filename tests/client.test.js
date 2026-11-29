import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { getPublicStatus, getServerConfig } from '../server/config.js';
import { createLoginHandler, createSessionHandler } from '../server/handlers.js';
import { sendChatRequest } from '../src/services/apiClient.js';
import {
  clearUserConversations,
  createEmptyConversation,
  deriveChatTitle,
  loadUserConversations,
  loadUserSettings,
  saveUserConversations,
  saveUserSettings,
} from '../src/services/storage.js';

test('Per-user conversation & settings isolation in storage.js', () => {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };

  try {
    const chatA = createEmptyConversation('openai');
    chatA.title = deriveChatTitle('   How do   I deploy Vite to Vercel cleanly?   ');
    assert.equal(chatA.title, 'How do I deploy Vite to Vercel cleanly?');

    const longTitle = deriveChatTitle('A'.repeat(80));
    assert.ok(longTitle.endsWith('…'));
    assert.ok(longTitle.length <= 45);

    saveUserConversations('user_A', [chatA]);
    saveUserSettings('user_A', { provider: 'gemini', stream: false, systemPrompt: 'Concise' });

    // User B must never see User A's conversations or settings
    assert.deepEqual(loadUserConversations('user_B'), []);
    assert.deepEqual(loadUserSettings('user_B'), {
      provider: 'openai',
      stream: true,
      systemPrompt: '',
    });

    assert.equal(loadUserConversations('user_A').length, 1);
    assert.equal(loadUserSettings('user_A').provider, 'gemini');

    clearUserConversations('user_A');
    assert.deepEqual(loadUserConversations('user_A'), []);
  } finally {
    delete globalThis.window;
  }
});

test('apiClient sendChatRequest parses chunked SSE events accurately', async () => {
  const sseServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    // Intentionally split SSE payload across irregular chunks
    res.write('data: {"type":"meta","provider":"openai","mode');
    setTimeout(() => {
      res.write('l":"gpt-4o-mini"}\n\n');
      res.write('data: {"type":"delta","content":"Hello "}\n\n');
    }, 10);
    setTimeout(() => {
      res.write('data: {"type":"delta","content":"world"}\n\n');
      res.write('data: {"type":"done","usage":{"totalTokens":9}}\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    }, 20);
  });

  await new Promise((resolve) => sseServer.listen(0, '127.0.0.1', resolve));
  const { port } = sseServer.address();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' && input.startsWith('/')
      ? `http://127.0.0.1:${port}${input}`
      : input;
    return originalFetch(url, init);
  };

  try {
    let metaReceived = null;
    let deltaCombined = '';
    let doneUsage = null;

    const result = await sendChatRequest({
      provider: 'openai',
      messages: [{ role: 'user', content: 'Hi' }],
      stream: true,
      onMeta: (m) => {
        metaReceived = m;
      },
      onDelta: (d) => {
        deltaCombined += d;
      },
      onDone: (u) => {
        doneUsage = u;
      },
    });

    assert.deepEqual(metaReceived, { provider: 'openai', model: 'gpt-4o-mini' });
    assert.equal(deltaCombined, 'Hello world');
    assert.equal(result.content, 'Hello world');
    assert.deepEqual(doneUsage, { totalTokens: 9 });
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => sseServer.close(resolve));
  }
});

test('Vercel production config requires AUTH_SECRET & APP_ACCESS_CODE without fallback secret', async () => {
  const unconfigured = getServerConfig({
    VERCEL: '1',
    NODE_ENV: 'production',
    OPENAI_API_KEY: 'sk-test-123',
  });
  assert.equal(unconfigured.auth.secret, null);
  assert.equal(unconfigured.auth.configured, false);
  assert.ok(unconfigured.auth.missingEnvVars.includes('AUTH_SECRET'));
  assert.ok(unconfigured.auth.missingEnvVars.includes('APP_ACCESS_CODE'));

  const status = getPublicStatus(unconfigured);
  assert.equal(status.auth.configured, false);

  const configured = getServerConfig({
    VERCEL: '1',
    NODE_ENV: 'production',
    AUTH_SECRET: '0123456789abcdef0123456789abcdef',
    APP_ACCESS_CODE: 'vercel-prod-code',
    OPENAI_API_KEY: 'sk-test-123',
  });
  const configuredStatus = getPublicStatus(configured);
  assert.equal(configuredStatus.auth.configured, true);
  assert.equal(configuredStatus.auth.supportsAccessCode, true);
  assert.equal(configuredStatus.auth.supportsLocalAccounts, false);

  const loginHandler = createLoginHandler({
    getConfig: () => configured,
    rateLimitStore: new Map(),
  });
  const sessionHandler = createSessionHandler({
    getConfig: () => configured,
  });

  const server = http.createServer(async (req, res) => {
    if (req.url === '/api/auth/login') return loginHandler(req, res);
    if (req.url === '/api/auth/session') return sessionHandler(req, res);
    res.statusCode = 404;
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const loginRes = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({
        mode: 'access_code',
        name: 'Shankar',
        email: 'shankar@example.com',
        accessCode: 'vercel-prod-code',
      }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.getSetCookie()[0];
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('Secure'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
