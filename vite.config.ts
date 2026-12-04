import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: fileURLToPath(new URL('./web', import.meta.url)),
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        // The API refuses a change whose Origin is not PUBLIC_URL (MOQ-4 design D8, D10): calls
        // from this dev server's own pages are passed on as from http://localhost:3000. Other
        // origins are passed on unchanged, and refused.
        configure: (proxy) => {
          proxy.on('proxyReq', (request) => {
            if (request.getHeader('origin') === 'http://localhost:5173') {
              request.setHeader('origin', 'http://localhost:3000');
            }
          });
        },
      },
      '/health': 'http://localhost:3000',
    },
  },
});
