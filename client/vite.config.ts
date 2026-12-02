import { defineConfig } from 'vite';

const configFilePath = (rel: string): string => {
  const raw = decodeURIComponent(new URL(rel, import.meta.url).pathname);
  return /^\/[A-Za-z]:\//.test(raw) ? raw.slice(1) : raw;
};

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist',
    assetsDir: 'bundles',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: configFilePath('./index.html'),
        tankStudio: configFilePath('./dev/tank-studio/index.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:19083',
      '/capi': 'http://127.0.0.1:19083',
      '/goodsshopquery.php': 'http://127.0.0.1:19083',
      '/rez': 'http://127.0.0.1:19083',
      '/admin': 'http://127.0.0.1:19083',
      '/organized-assets': 'http://127.0.0.1:19083',
      '/custom-tanks': 'http://127.0.0.1:19083',
      '/html5': 'http://127.0.0.1:19083',
      '/html5/ws': {
        target: 'ws://127.0.0.1:19083',
        ws: true,
      },
    },
  },
});
