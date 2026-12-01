import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist',
    assetsDir: 'bundles',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:19083',
      '/capi': 'http://127.0.0.1:19083',
      '/goodsshopquery.php': 'http://127.0.0.1:19083',
      '/rez': 'http://127.0.0.1:19083',
      '/admin': 'http://127.0.0.1:19083',
      '/html5/ws': {
        target: 'ws://127.0.0.1:19083',
        ws: true,
      },
    },
  },
});
