import { defineConfig } from 'vite';
import { cashGateway } from './server/cash-gateway.js';
import { deliveryGateway } from './server/delivery-gateway.js';

export default defineConfig({
  plugins: [cashGateway(), deliveryGateway()],
  build: { rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/@supabase/') ? 'supabase' : undefined } } }
});
