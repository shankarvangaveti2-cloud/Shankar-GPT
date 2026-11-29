import { spawn } from 'node:child_process';
import { loadEnvOnce } from './config.js';
import { createAppServer } from './devServer.js';

loadEnvOnce();

const apiPort = Number(process.env.API_PORT || 3001);
const vitePort = Number(process.env.PORT || 5173);

const apiServer = createAppServer({ serveDist: false });

apiServer.listen(apiPort, '127.0.0.1', () => {
  console.log(`[SHANKARGPT] Local API server listening at http://127.0.0.1:${apiPort}`);

  const viteBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const viteProc = spawn(
    viteBin,
    ['vite', '--host', '0.0.0.0', '--port', String(vitePort)],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        API_PORT: String(apiPort),
      },
    }
  );

  let shuttingDown = false;
  const shutdown = (signal = 'SIGTERM') => {
    if (shuttingDown) return;
    shuttingDown = true;
    viteProc.kill(signal);
    apiServer.close(() => {
      process.exit(0);
    });
  };

  viteProc.on('exit', (code) => {
    if (!shuttingDown) {
      apiServer.close(() => process.exit(code ?? 0));
    }
  });

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
});
