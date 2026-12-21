import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  publicDir: mode === 'live' ? 'extension' : 'public',
  build: {
    outDir: mode === 'live' ? 'dist-live' : 'dist',
    // Keep injected functions self-contained when Chrome serializes their source.
    minify: mode !== 'live',
  },
}))
