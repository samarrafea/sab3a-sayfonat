import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const API = process.env.API_URL || 'http://localhost:3000';

export default defineConfig({
  root: path.resolve(__dirname, 'client'),
  plugins: [react()],
  resolve: { alias: { '@shared': path.resolve(__dirname, 'shared/src') } },
  server: {
    port: 5173,
    fs: { allow: [path.resolve(__dirname)] },
    proxy: {
      '/api': API,
      '/socket.io': { target: API, ws: true },
    },
  },
  build: { outDir: path.resolve(__dirname, 'client/dist'), emptyOutDir: true, chunkSizeWarningLimit: 700 },
});
