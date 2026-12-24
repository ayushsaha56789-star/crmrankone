import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const sharedSource = fileURLToPath(new URL('../packages/shared/src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // Always bundle the shared contract from source, so the web app never needs a separate build step.
      { find: /^@rankone\/shared$/, replacement: sharedSource },
      { find: /^@\//, replacement: fileURLToPath(new URL('./src/', import.meta.url)) },
    ],
  },
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin proxy: the SameSite=Strict refresh cookie only works when the API looks same-origin.
    proxy: {
      '/v1': { target: 'http://localhost:4000', changeOrigin: false },
    },
  },
  preview: { port: 4173 },
  build: {
    // Maps are generated for error tracking but not referenced from the served JS.
    sourcemap: 'hidden',
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: app deploys don't invalidate the framework cache.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-motion',
              test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-charts',
              test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|decimal\.js-light|es-toolkit|immer|reselect|@reduxjs|redux|react-redux)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-forms',
              test: /node_modules[\\/](zod|react-hook-form|@hookform)[\\/]/,
              priority: 10,
            },
            { name: 'vendor-data', test: /node_modules[\\/](@tanstack|zustand)[\\/]/, priority: 10 },
            {
              name: 'vendor-ui',
              test: /node_modules[\\/](@radix-ui|@floating-ui|cmdk|sonner|tailwind-merge|clsx)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
