import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  if (mode === 'live')
    return {
      publicDir: 'extension',
      build: {
        outDir: 'dist-live',
        // Preserve the standalone reader functions passed to chrome.scripting.
        minify: false,
        lib: {
          entry: 'src/connector.ts',
          name: 'ItoConnector',
          formats: ['iife' as const],
          fileName: () => 'connector.js',
        },
      },
    }
  return { base: './', plugins: [react()] }
})
