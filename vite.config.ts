import { defineConfig } from 'vite';
// Dev server is deliberately localhost-only (see CVE-2026-140097).
export default defineConfig({ base: './', server: { host: '127.0.0.1', port: 5199, strictPort: true }, preview: { host: '127.0.0.1', port: 5198 } });
