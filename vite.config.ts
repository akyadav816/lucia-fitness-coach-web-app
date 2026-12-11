/// <reference types="vitest/config" />
/**
 * Vite (dev server and build) and Vitest.
 *
 * In development the web app calls the Lucia API through this server at /api
 * (same origin), so the HttpOnly sign-in cookie works without CORS. Point
 * LUCIA_API_URL at the API (server/) if it isn't on http://localhost:8000.
 */
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = env.LUCIA_API_URL || 'http://localhost:8000';
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': { target: api, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
      },
    },
    preview: {
      port: 4173,
      proxy: {
        '/api': { target: api, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
      },
    },
    build: { sourcemap: false, target: 'es2022' },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      exclude: ['server/**', 'node_modules/**', 'dist/**'],
    },
  };
});
