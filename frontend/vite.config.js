import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// three + R3F reach the page only through the lazy CosmosCanvas import, so Rollup
// splits them out naturally; a forced manualChunk made the entry modulepreload them.
export default defineConfig({
  plugins: [
    react(),
    // Installable app shell. Only built static files are cached: API responses
    // (bookings, payments, charts) are never cached and always come live.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'ASTRA',
        short_name: 'ASTRA',
        description: 'A more personal perspective on astrology, through technology and human guidance.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#03050D',
        theme_color: '#03050D',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App code and styles only; fonts, photos and textures use the normal HTTP cache.
        globPatterns: ['**/*.{js,css,html,svg}', 'icons/*.png'],
        globIgnores: ['**/photos/**', '**/space/**', '**/textures/**', '**/m/**'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [],
      },
    }),
  ],
  build: { target: 'es2020', chunkSizeWarningLimit: 1000 },
  test: { environment: 'node' },
});
