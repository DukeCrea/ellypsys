import { defineConfig } from 'vite';
// Todo local: en desarrollo, /obras, /config.json y /ws se piden al proceso de visión.
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/obras': 'http://127.0.0.1:8766',
      '/config.json': 'http://127.0.0.1:8766',
      '/ws': { target: 'ws://127.0.0.1:8766', ws: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
