/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// В приложении Tauri service worker не нужен (свой origin, файлы и так локальные).
const isTauri = !!process.env.TAURI_ENV_PLATFORM

// Replay в браузере (только dev): бары из «Документы/Trading Journal Data/replay» по /replay-data/.
const replayDir = path.join(os.homedir(), 'Documents', 'Trading Journal Data', 'replay')
const replayData: Plugin = {
  name: 'replay-data',
  configureServer(server) {
    server.middlewares.use('/replay-data', (req, res, next) => {
      const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '')
      const file = path.resolve(replayDir, rel)
      if (!file.startsWith(replayDir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next()
      res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream')
      fs.createReadStream(file).pipe(res)
    })
  },
}

export default defineConfig({
  clearScreen: false,
  plugins: [
    react(),
    replayData,
    tailwindcss(),
    !isTauri && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'logo.svg'],
      workbox: {
        // Офлайн: шрифты тоже в кэш, но без лишних наборов символов.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        globIgnores: ['**/*vietnamese*', '**/*-ext-*'],
      },
      manifest: {
        name: 'Trading Workspace',
        short_name: 'Trading',
        description: 'A local-first trading journal',
        lang: 'en',
        start_url: '/',
        display: 'standalone',
        background_color: '#0b0b0c',
        theme_color: '#0b0b0c',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
