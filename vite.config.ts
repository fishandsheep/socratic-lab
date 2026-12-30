import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const coopCoepHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['unkernel'],
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    headers: coopCoepHeaders,
    proxy: {
      // Keep local HMR while serving the smaller production bundle over tunnels.
      '^/(?:index[.]html|assets/.*)?(?:[?].*)?$': {
        target: 'http://127.0.0.1:3737',
        changeOrigin: false,
        bypass(req) {
          const local = /^(localhost|127[.]0[.]0[.]1|\[::1\])(:\d+)?$/i.test(req.headers.host ?? '');
          if (local || !existsSync('dist/web/index.html')) return req.url;
        },
      },
      '/api': {
        target: 'http://127.0.0.1:3737',
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    headers: coopCoepHeaders,
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@xterm/')) return 'xterm';
          if (
            id.includes('node_modules/react-markdown') ||
            id.includes('node_modules/remark-') ||
            id.includes('node_modules/rehype-') ||
            id.includes('node_modules/highlight.js') ||
            id.includes('node_modules/lowlight') ||
            id.includes('node_modules/unified') ||
            id.includes('node_modules/micromark') ||
            id.includes('node_modules/mdast') ||
            id.includes('node_modules/hast')
          ) {
            return 'markdown';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/lucide-react')) {
            return 'vendor';
          }
        },
      },
    },
  },
});
