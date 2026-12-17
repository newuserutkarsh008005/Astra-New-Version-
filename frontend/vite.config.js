import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// three + R3F reach the page only through the lazy CosmosCanvas import, so Rollup
// splits them out naturally; a forced manualChunk made the entry modulepreload them.
export default defineConfig({
  plugins: [react()],
  build: { target: 'es2020', chunkSizeWarningLimit: 1000 },
  test: { environment: 'node' },
});
