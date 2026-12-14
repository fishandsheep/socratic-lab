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
  },
});
