import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // Split the single ~1.1MB bundle into cacheable vendor chunks so app code
    // changes do not invalidate the framework/chart caches in the browser.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.match(/[\\/]react[\\/]/) || id.includes('react-router') || id.includes('scheduler')) return 'vendor-react';
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory')) return 'vendor-charts';
          return 'vendor-misc';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.js'],
  },
});
