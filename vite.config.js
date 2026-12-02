import { defineConfig } from 'vite';

export default defineConfig({
  build: { rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/@supabase/') ? 'supabase' : undefined } } }
});
