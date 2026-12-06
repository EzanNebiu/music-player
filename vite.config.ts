import { defineConfig } from 'vite';

// Relative base so the built app loads from file:// inside Electron.
export default defineConfig({
  base: './',
  server: { port: 5173, strictPort: true },
});
