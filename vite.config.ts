import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = 'http://127.0.0.1:5179';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5173,
    // Trailing slashes matter: '/api' alone would also catch the source file /api.ts.
    proxy: { '/api/': API, '/media/': API, '/thumb/': API },
  },
});
