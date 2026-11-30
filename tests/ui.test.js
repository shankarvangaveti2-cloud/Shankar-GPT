import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import react from '@vitejs/plugin-react';
import { JSDOM } from 'jsdom';
import { build as viteBuild } from 'vite';

function startBackendWorker(usersFilePath) {
  return new Promise((resolve, reject) => {
    const workerUrl = new URL('./helpers/uiTestServer.mjs', import.meta.url);
    const worker = new Worker(workerUrl, { workerData: { usersFilePath } });
    worker.on('message', (msg) => {
      if (msg?.ready) {
        resolve({
          apiUrl: msg.apiUrl,
          close: () =>
            new Promise((res) => {
              worker.once('message', () => {
                worker.terminate().then(() => res(), () => res());
              });
              worker.postMessage('close');
            }),
        });
      }
    });
    worker.on('error', reject);
  });
}

function setupJsdom(baseUrl) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: baseUrl,
    pretendToBeVisual: true,
  });

  const keys = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'HTMLButtonElement',
    'Event',
    'KeyboardEvent',
    'MouseEvent',
    'CustomEvent',
    'MutationObserver',
    'Node',
    'localStorage',
    'getComputedStyle',
  ];

  const previous = new Map();
  for (const k of keys) {
    previous.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, {
      configurable: true,
      writable: true,
      value: dom.window[k],
    });
  }

  let lastCopiedText = '';
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text) => {
        lastCopiedText = text;
      },
    },
  });
  dom.window.HTMLElement.prototype.scrollTo = function scrollTo(opts) {
    if (opts && typeof opts.top === 'number') {
      this.scrollTop = opts.top;
    }
  };
  globalThis.URL.createObjectURL = () => 'blob:mock-url';
  globalThis.URL.revokeObjectURL = () => {};

  return {
    dom,
    getCopiedText: () => lastCopiedText,
    teardown: () => {
      dom.window.close();
      for (const [k, desc] of previous.entries()) {
        if (desc) {
          Object.defineProperty(globalThis, k, desc);
        } else {
          delete globalThis[k];
        }
      }
    },
  };
}

test('Full React UI interactive flow in JSDOM: Auth, Chat streaming, Markdown, Rename/Delete, Settings, Provider switch, Logout', async () => {
  const baseDataDir = path.resolve(process.cwd(), '.data');
  await fs.mkdir(baseDataDir, { recursive: true });
  const tmpDir = await fs.mkdtemp(path.join(baseDataDir, 'ui-test-'));
  const usersFilePath = path.join(tmpDir, 'users.json');

  const backend = await startBackendWorker(usersFilePath);

  const prevNodeEnv = process.env.NODE_ENV;
  await viteBuild({
    configFile: false,
    logLevel: 'silent',
    mode: 'test',
    plugins: [react()],
    build: {
      outDir: tmpDir,
      emptyOutDir: false,
      minify: false,
      lib: {
        entry: path.resolve(process.cwd(), 'src/App.jsx'),
        formats: ['es'],
        fileName: () => 'app-bundle.mjs',
      },
      rolldownOptions: {
        external: [
          'react',
          'react-dom',
          'react-dom/client',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
        ],
        output: {
          codeSplitting: false,
        },
      },
    },
  });
  process.env.NODE_ENV = prevNodeEnv || 'test';
  const bundlePath = path.join(tmpDir, 'app-bundle.mjs');

  const env = setupJsdom(backend.apiUrl);
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const consoleErrors = [];
  console.error = (...args) => {
    const text = args.map(String).join(' ');
    if (!text.includes('not wrapped in act')) {
      consoleErrors.push(text);
    }
  };

  let cookieJar = '';
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' && input.startsWith('/')
      ? `${backend.apiUrl}${input}`
      : input;
    const headers = {
      ...(init.headers || {}),
    };
    if (cookieJar) {
      headers.Cookie = cookieJar;
    }
    const res = await originalFetch(url, { ...init, headers });
    const setCookies = res.headers.getSetCookie?.() || [];
    for (const sc of setCookies) {
      const pair = sc.split(';')[0];
      if (pair.includes('Max-Age=0') || sc.includes('Max-Age=0')) {
        cookieJar = '';
      } else if (pair.startsWith('shankargpt_session=')) {
        cookieJar = pair;
      }
    }
    return res;
  };

  try {
    const { default: App } = await import(pathToFileURL(bundlePath).href);
    const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react');
    const React = await import('react');

    render(React.createElement(App));

    // 1. Renders AuthGate after loading session
    await screen.findByText('Sign in to protect your conversations and access AI models securely.');
    assert.ok(screen.getByText('SHANKARGPT'));
    assert.ok(screen.getByText('Think clearly. Build anything.'));

    // 2. Switch to Create Account tab & register
    fireEvent.click(screen.getByRole('tab', { name: 'Create Account' }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Shankar Tester' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ui@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongPassword123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Account & Continue' }));

    // 3. Lands on ChatPage Welcome Screen
    await screen.findByText('How can I help you today?');
    assert.ok(screen.getByText('Shankar Tester'));

    // 4. Shift+Enter adds newline without sending; Enter sends message
    const textarea = screen.getByLabelText('Message SHANKARGPT');
    fireEvent.change(textarea, { target: { value: 'Line 1' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    let stats = await (await originalFetch(`${backend.apiUrl}/__stats`)).json();
    assert.equal(stats.openAiCount, 0);

    fireEvent.change(textarea, { target: { value: 'Write JS code' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });

    await screen.findByText(/Reply #1/);
    await screen.findByRole('button', { name: 'Copy js code' });

    // 5. Copy response works
    fireEvent.click(screen.getByRole('button', { name: 'Copy response' }));
    await waitFor(() => {
      assert.ok(env.getCopiedText().includes('Reply #1'));
    });

    // 6. Regenerate response hits OpenAI again
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate response' }));
    await screen.findByText(/Reply #2/);
    stats = await (await originalFetch(`${backend.apiUrl}/__stats`)).json();
    assert.equal(stats.openAiCount, 2);

    // 7. Rename conversation inline
    fireEvent.click(screen.getByRole('button', { name: 'Rename conversation' }));
    const renameInput = screen.getByLabelText('Rename conversation');
    fireEvent.change(renameInput, { target: { value: 'JS Code Helper' } });
    fireEvent.keyDown(renameInput, { key: 'Enter' });
    const renamedNodes = await screen.findAllByText('JS Code Helper');
    assert.equal(renamedNodes.length, 2);

    // 8. Search conversations filters sidebar
    const searchInput = screen.getByLabelText('Search conversations');
    fireEvent.change(searchInput, { target: { value: 'nonexistent-xyz' } });
    assert.ok(screen.getByText('No matching conversations.'));
    fireEvent.change(searchInput, { target: { value: '' } });
    assert.equal(screen.getAllByText('JS Code Helper').length, 2);

    // 9. Settings Modal: switch to Google Gemini, verify Escape closes, test confirmClear reset
    fireEvent.click(screen.getAllByRole('button', { name: 'Settings' })[0]);
    await screen.findByText('AI Provider');
    const geminiRadio = screen.getByDisplayValue('gemini');
    fireEvent.click(geminiRadio);

    fireEvent.click(screen.getByRole('button', { name: /Clear All Chats/i }));
    assert.ok(screen.getByRole('button', { name: 'Confirm Clear All' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      assert.equal(screen.queryByText('AI Provider'), null);
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Settings' })[0]);
    assert.equal(screen.queryByRole('button', { name: 'Confirm Clear All' }), null);
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));

    // 10. New chat + send message using Gemini
    fireEvent.click(screen.getAllByRole('button', { name: 'New Chat' })[0]);
    await screen.findByText('How can I help you today?');

    fireEvent.change(screen.getByLabelText('Message SHANKARGPT'), {
      target: { value: 'Hello Gemini' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await screen.findByText('Gemini response #1');
    stats = await (await originalFetch(`${backend.apiUrl}/__stats`)).json();
    assert.equal(stats.geminiCount, 1);

    // 11. Mobile sidebar drawer open & Escape close
    fireEvent.click(screen.getByRole('button', { name: 'Open sidebar' }));
    const sidebarAside = document.querySelector('aside.sidebar');
    assert.ok(sidebarAside.classList.contains('sidebar-mobile-open'));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      assert.ok(!sidebarAside.classList.contains('sidebar-mobile-open'));
    });

    // 12. Delete conversation with confirmation
    const deleteBtns = screen.getAllByRole('button', { name: 'Delete conversation' });
    fireEvent.click(deleteBtns[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete conversation' }));
    await waitFor(() => {
      assert.equal(screen.queryAllByText('Hello Gemini').length, 0);
    });

    // 13. Sign Out returns cleanly to AuthGate
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByText('Sign in to protect your conversations and access AI models securely.');

    cleanup();
    assert.deepEqual(consoleErrors, []);
  } finally {
    console.error = originalConsoleError;
    globalThis.fetch = originalFetch;
    env.teardown();
    await backend.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
