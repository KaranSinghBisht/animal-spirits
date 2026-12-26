import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Connect, defineConfig, loadEnv, type Plugin } from 'vite';
import { lend, LOCAL } from './server/fund';

const MAX_BODY = 500;
const MODELS = 'public/models';

/** Changes whenever a model or picture does, so browsers can keep them for good and still never mix old ones with new code. */
function modelsVersion(): string {
  const hash = createHash('sha256');
  for (const file of readdirSync(MODELS, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort()) {
    hash.update(file).update(readFileSync(file));
  }
  return hash.digest('hex').slice(0, 10);
}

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
    define: { global: 'globalThis', __MODELS_VERSION__: JSON.stringify(modelsVersion()) },
    server: { port: 5211, strictPort: true },
    preview: { port: 5212, strictPort: true, host: '127.0.0.1' },
    build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  };
});
