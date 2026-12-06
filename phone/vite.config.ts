import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Sur le Mac mini, la page est servie sous /telephone/ (AETHER_BASE=/telephone/ au build).
  base: process.env.AETHER_BASE ?? '/',
  // Les composants partagés sont dans ../ui (Romain).
  server: { port: 5174, fs: { allow: ['..'] } },
});
