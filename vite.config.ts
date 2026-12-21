import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import loginHandler from './api/login.ts'
import logoutHandler from './api/logout.ts'
import meHandler from './api/me.ts'
import dataHandler from './api/data.ts'

function loadLocalEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env.local')
  if (!fs.existsSync(envPath)) return
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (process.env[key] === undefined) {
      process.env[key] = val
    }
  }
}

function attachAuthMiddleware(
  server: { middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } },
) {
  loadLocalEnvFile()
  server.middlewares.use((req, res, next) => {
    const url = req.url ?? ''
    const pathname = url.split('?')[0] ?? ''
    if (pathname === '/api/login') {
      void loginHandler(req, res)
      return
    }
    if (pathname === '/api/logout') {
      logoutHandler(req, res)
      return
    }
    if (pathname === '/api/me') {
      meHandler(req, res)
      return
    }
    if (pathname === '/api/data' || pathname.startsWith('/data/')) {
      dataHandler(req, res)
      return
    }
    next()
  })
}

function localAuthAndDataPlugin() {
  return {
    name: 'local-auth-and-data',
    configureServer(server: { middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } }) {
      attachAuthMiddleware(server)
    },
    configurePreviewServer(server: { middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } }) {
      attachAuthMiddleware(server)
    },
  }
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss(), localAuthAndDataPlugin()],
  build: {
    target: 'es2022',
    sourcemap: false,
    // Emit fonts as standalone files rather than data: URIs so CSP font-src can stay strict ('self').
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Keep react, react-dom, scheduler, and react-router together so lazy chart libs
          // (recharts/d3) never accidentally absorb the React runtime and get modulepreloaded.
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('/node_modules/react-router/') ||
            id.includes('/node_modules/react-router-dom/')
          ) {
            return 'vendor-react'
          }
          if (id.includes('/node_modules/dexie')) {
            return 'db'
          }
        },
      },
    },
  },
})
