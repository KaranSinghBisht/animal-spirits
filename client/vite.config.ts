import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import { networkNamed } from './src/chain/config';
import deployed from './src/gen/deployed.json';

const MODELS = 'public/models';

/** Changes whenever a model or picture does, so browsers can keep them for good and still never mix old ones with new code. */
function modelsVersion(): string {
  const hash = createHash('sha256');
  for (const file of readdirSync(MODELS, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort()) {
    hash.update(file).update(readFileSync(file));
  }
  return hash.digest('hex').slice(0, 10);
}

export default defineConfig(({ mode }) => {
  // A misspelt network has to stop the build, not the page.
  networkNamed(loadEnv(mode, process.cwd()).VITE_NETWORK || deployed.network);
  return {
    plugins: [react()],
    define: { global: 'globalThis', __MODELS_VERSION__: JSON.stringify(modelsVersion()) },
    server: { port: 5211, strictPort: true },
    preview: { port: 5212, strictPort: true, host: '127.0.0.1' },
    build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  };
});
