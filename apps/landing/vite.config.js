import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Landing page có thể chạy độc lập (5177) hoặc phục vụ dưới /landing/ trong Nginx (VITE_BASE=/landing/)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../../', '')

  return {
    base: env.VITE_BASE || '/',
    envDir: '../../',
    publicDir: '../../public',
    plugins: [react()],
    server: { port: 5177 },
    preview: { port: 5177, strictPort: true },
    build: { target: 'esnext', minify: true }
  }
})
