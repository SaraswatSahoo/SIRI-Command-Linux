import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // No envDir: nothing from the project .env (secrets) can leak into the public bundle.
  envDir: false,
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: process.env.JARVIS_URL || 'http://localhost:7341',
        changeOrigin: true,
      },
      '/socket.io': {
        target: process.env.JARVIS_URL || 'http://localhost:7341',
        ws: true,
      },
    },
  },
});
