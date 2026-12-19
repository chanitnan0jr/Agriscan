import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // Local env lives in the repo-root .env (shared with Docker Compose).
  const env = loadEnv(mode, '..', 'VITE_')
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8082'

  return {
    envDir: '..',
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': apiTarget,
        '/health': apiTarget,
      },
    },
  }
})
