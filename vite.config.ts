import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Personal Finance',
        short_name: 'Finance',
        description: 'Track your expenses, budgets and trips',
        theme_color: '#ffffff',
        // "Share" a bank SMS to the app; it's read from the app's offline copy, not the server
        share_target: {
          action: '/capture',
          method: 'GET',
          params: { title: 'title', text: 'text' }
        },
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      },
      workbox: {
        // .mjs: the PDF reader's worker, so card bills can be read offline too
        globPatterns: ['**/*.{js,mjs,css,html}']
      },
      devOptions: {
        enabled: true
      }
    })
  ],
})
