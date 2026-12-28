import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Relative base for the production build so it works from any path —
  // including GitHub Pages (https://<user>.github.io/<repo>/). The dev server
  // keeps '/' so `npm run dev` behaves exactly as before.
  base: command === 'build' ? './' : '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png'],
      manifest: {
        name: 'Ninja Goo',
        short_name: 'Ninja Goo',
        description: 'Slingshot ninja platformer — web port of the classic iOS game.',
        // Relative so the PWA resolves correctly under a GitHub Pages subpath.
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'landscape',
        background_color: '#0d171d',
        theme_color: '#0d171d',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // precache everything so the game runs fully offline
        globPatterns: ['**/*.{js,css,html,png,wav,tmx}'],
        maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
      },
    }),
  ],
  server: {
    headers: {
      // SharedArrayBuffer not needed; keep defaults simple
    },
  },
}))
