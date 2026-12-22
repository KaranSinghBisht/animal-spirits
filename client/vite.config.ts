import react from '@vitejs/plugin-react';
import { type Connect, defineConfig, loadEnv, type Plugin } from 'vite';
import { lend, LOCAL } from './server/fund';

const MAX_BODY = 500;

const fund: Connect.NextHandleFunction = (request, response) => {
  let text = '';
  request.on('data', (chunk: Buffer) => { if (text.length < MAX_BODY) text += chunk.toString(); });
  request.on('end', () => {
    let body = {};
    try { body = JSON.parse(text) as object; } catch { body = {}; }
    void lend(body, LOCAL).then(({ status, ...answer }) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
  });
};

/** Serves /api/fund on this machine. In production the same code runs as a Vercel function. */
function localFund(): Plugin {
  return {
    name: 'local-fund',
    configureServer: (server) => { server.middlewares.use('/api/fund', fund); },
    configurePreviewServer: (server) => { server.middlewares.use('/api/fund', fund); },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ['FUNDER_', 'BASE_']));
  return {
    plugins: [react(), localFund()],
    define: { global: 'globalThis' },
    server: { port: 5211, strictPort: true },
    preview: { port: 5212, strictPort: true, host: '127.0.0.1' },
    build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  };
});
