import { defineConfig, minimal2023Preset as p } from '@vite-pwa/assets-generator/config'

// Фон маскируемой и apple-иконки — лайм логотипа, иначе по краям белая рамка.
const bg = { background: '#bff549' }
export default defineConfig({
  preset: {
    ...p,
    maskable: { ...p.maskable, resizeOptions: { ...p.maskable.resizeOptions, ...bg } },
    apple: { ...p.apple, resizeOptions: { ...p.apple.resizeOptions, ...bg } },
  },
  images: ['public/logo.svg'],
})
