import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// In development, /api goes to the API on port 3001. In production nginx does the same (see nginx.conf).
const proxy = { '/api': { target: 'http://localhost:3001', changeOrigin: false } };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 5173, proxy },
  build: {
    rollupOptions: {
      output: {
        // Split rarely-changing libraries out of the app code, so redeploys keep them cached.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](@xyflow|d3-[a-z-]+|zustand|classcat)[\\/]/.test(id)) return 'canvas';
          return 'vendor';
        },
      },
    },
  },
  test: { environment: 'jsdom' },
});
