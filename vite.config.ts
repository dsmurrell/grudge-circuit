import { defineConfig } from 'vite';
// Dev server is deliberately localhost-only (see CVE-2026-140097).
export default defineConfig({ base: './', build: { target: 'es2023', chunkSizeWarningLimit: 1600 }, server: { host: '127.0.0.1', port: 5199, strictPort: true, watch: { ignored: ['**/shots/**', '**/audio-src/**', '**/dist/**'] } }, preview: { host: '127.0.0.1', port: 5198 } });
