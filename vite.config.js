import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';

function isPublicSupabaseKey(key) {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))?.role === 'anon'; }
  catch { return false; }
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const { VITE_SUPABASE_ANON_KEY: key } = loadEnv(mode, process.cwd());
    if (key && !isPublicSupabaseKey(key)) {
      throw new Error('VITE_SUPABASE_ANON_KEY exige uma chave pública do Supabase (publishable ou anon).');
    }
  }
  return {
    plugins: [tailwindcss()],
    build: {
      sourcemap: false,
      rollupOptions: {
        input: { app: 'index.html', cliqueaqui: 'cliqueaqui.html', appearance: 'src/public-appearance.js' },
        output: {
          entryFileNames: chunk => chunk.name === 'appearance' ? 'ui-mode.js' : 'assets/[name]-[hash].js',
          manualChunks: id => id.includes('/node_modules/@supabase/') ? 'supabase' : undefined
        }
      }
    }
  };
});
