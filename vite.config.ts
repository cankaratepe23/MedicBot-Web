import { existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: mode === 'mock' ? 3100 : 3000,
    // The real bot only accepts the page over https. See README.md for the certificate.
    https: mode === 'development' && existsSync('certs/localcert.pem')
      ? { key: readFileSync('certs/localcert.key'), cert: readFileSync('certs/localcert.pem') }
      : undefined,
    proxy: mode === 'mock'
      ? { '/api': { target: 'http://127.0.0.1:4010', rewrite: path => path.replace(/^\/api/, '') }, '/s/': 'http://127.0.0.1:4010' }
      : undefined,
  },
}));
