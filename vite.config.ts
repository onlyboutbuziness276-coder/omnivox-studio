import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative paths so the app works at username.github.io/omnivox-studio/
  base: './',
  plugins: [react()],
});
