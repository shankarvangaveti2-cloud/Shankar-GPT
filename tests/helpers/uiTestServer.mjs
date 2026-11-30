import http from 'node:http';
import { parentPort, workerData } from 'node:worker_threads';
import { getServerConfig } from '../../server/config.js';
import {
  createChatHandler,
  createHealthHandler,
  createLoginHandler,
  createLogoutHandler,
  createRegisterHandler,
  createSessionHandler,
} from '../../server/handlers.js';

function startHttpServer(listener) {
  return new Promise((resolve) => {
    const server = http.createServer(listener);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

let openAiCount = 0;
let geminiCount = 0;

const mockOpenAI = await startHttpServer(async (req, res) => {
  openAiCount += 1;
  const chunks = [];
  for await (const c of req) chunks.push(c);

  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write(
    `data: ${JSON.stringify({
      choices: [{ delta: { content: `Reply #${openAiCount}\n\n\`\`\`js\nconst ok = true;\n\`\`\`` } }],
    })}\n\n`
  );
  res.write('data: [DONE]\n\n');
  res.end();
});

const mockGemini = await startHttpServer(async (req, res) => {
  geminiCount += 1;
  const chunks = [];
  for await (const c of req) chunks.push(c);

  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write(
    `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text: `Gemini response #${geminiCount}` }] } }],
    })}\n\n`
  );
  res.end();
});

const envOverrides = {
  NODE_ENV: 'test',
  AUTH_SECRET: '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
  OPENAI_API_KEY: 'sk-ui-test-key-123456',
  OPENAI_MODEL: 'gpt-4o-mini',
  OPENAI_BASE_URL: mockOpenAI.url,
  GEMINI_API_KEY: 'AIzaUiTestGeminiKey123456',
  GEMINI_MODEL: 'gemini-2.5-flash',
  GEMINI_BASE_URL: mockGemini.url,
  RATE_LIMIT_MAX_REQUESTS: '50',
};

const deps = {
  getConfig: () => getServerConfig(envOverrides),
  usersFilePath: workerData.usersFilePath,
  rateLimitStore: new Map(),
};

const routes = {
  '/api/health': createHealthHandler(deps),
  '/api/auth/session': createSessionHandler(deps),
  '/api/auth/login': createLoginHandler(deps),
  '/api/auth/register': createRegisterHandler(deps),
  '/api/auth/logout': createLogoutHandler(deps),
  '/api/chat': createChatHandler(deps),
};

const apiServer = await startHttpServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/__stats') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ openAiCount, geminiCount }));
    return;
  }
  const handler = routes[pathname];
  if (!handler) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }
  await handler(req, res);
});

parentPort.on('message', async (msg) => {
  if (msg === 'close') {
    await apiServer.close();
    await mockOpenAI.close();
    await mockGemini.close();
    parentPort.postMessage({ closed: true });
  }
});

parentPort.postMessage({ ready: true, apiUrl: apiServer.url });
