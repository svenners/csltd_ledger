import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/uk/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    proxy: {
      '/uk/api': {
        target: 'http://localhost:3000',
        rewrite: (p) => p.replace(/^\/uk/, ''),
      },
      '/api': 'http://localhost:3000',
    },
  },
});
