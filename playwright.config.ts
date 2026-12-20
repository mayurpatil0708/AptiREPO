import { randomBytes, scryptSync } from 'node:crypto'
import { defineConfig, devices } from '@playwright/test'

function makeTestHash(password: string): string {
  const salt = randomBytes(16)
  const dk = scryptSync(password, salt, 32)
  return `scrypt:${salt.toString('hex')}:${dk.toString('hex')}`
}

const e2eEnv = {
  AUTH_SECRET: process.env.AUTH_SECRET || randomBytes(32).toString('hex'),
  AUTH_MAYUR_EMAIL: process.env.AUTH_MAYUR_EMAIL || 'mayur.e2e@example.test',
  AUTH_MAYUR_PASSWORD_HASH: process.env.AUTH_MAYUR_PASSWORD_HASH || makeTestHash('e2e-only-mayur-password'),
  AUTH_SAKSHI_EMAIL: process.env.AUTH_SAKSHI_EMAIL || 'sakshi.e2e@example.test',
  AUTH_SAKSHI_PASSWORD_HASH: process.env.AUTH_SAKSHI_PASSWORD_HASH || makeTestHash('e2e-only-sakshi-password'),
}

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 30_000,
    env: e2eEnv,
  },
})
