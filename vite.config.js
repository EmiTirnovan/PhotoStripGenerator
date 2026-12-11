import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base path configured for GitHub Pages repo: EmiTirnovan/PhotoStripGenerator
// Override with VITE_BASE_PATH=/ for custom root domain deployments if needed.
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/PhotoStripGenerator/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
