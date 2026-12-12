import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// Les catalogues de traduction sont partagés avec le backend Rust :
// ils vivent dans ../locales, hors du dossier frontend.
const locales = fileURLToPath(new URL('../locales', import.meta.url));

export default defineConfig({
  plugins: [svelte()],
  resolve: { alias: { '@locales': locales } },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true, // Tauri attend exactement ce port
    fs: { allow: ['..'] },
  },
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
