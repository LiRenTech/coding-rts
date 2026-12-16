import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { rolldownOptions: { input: ['index.html', 'api.html'] } },
  worker: { format: 'es' },
  optimizeDeps: {
    include: ['codemirror', '@codemirror/lang-javascript', '@codemirror/language', '@lezer/highlight'],
    exclude: ['quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'],
  },
})
