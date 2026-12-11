import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function localApiMiddleware(mode) {
  return {
    name: 'local-vercel-api-middleware',
    configureServer(server) {
      const env = loadEnv(mode, process.cwd(), '')
      if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) {
        process.env.GEMINI_API_KEY = env.GEMINI_API_KEY
      }

      server.middlewares.use('/api/analyze-resume', async (req, res) => {
        const { default: handler } = await import('./api/analyze-resume.js')
        await handler(req, res)
      })

      server.middlewares.use('/api/customize-resume', async (req, res) => {
        const { default: handler } = await import('./api/customize-resume.js')
        await handler(req, res)
      })

      server.middlewares.use('/api/apply-resume', async (req, res) => {
        const { default: handler } = await import('./api/apply-resume.js')
        await handler(req, res)
      })

      server.middlewares.use('/api/gemini-status', async (req, res) => {
        const { default: handler } = await import('./api/gemini-status.js')
        await handler(req, res)
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), localApiMiddleware(mode)],
}))
