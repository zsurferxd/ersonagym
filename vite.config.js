import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const APP_BUILD_VERSION = String(Date.now())

function emitVersionJsonPlugin() {
  return {
    name: 'emit-version-json',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version: APP_BUILD_VERSION }),
      })
    },
  }
}

export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_BUILD_VERSION': JSON.stringify(APP_BUILD_VERSION),
  },
  plugins: [react(), tailwindcss(), emitVersionJsonPlugin()],
})
