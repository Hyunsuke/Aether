import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Les composants partagés sont dans ../ui (Romain).
  server: { port: 5174, fs: { allow: ['..'] } },
});
