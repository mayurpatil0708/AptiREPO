import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs'
import path from 'node:path'
import { E2E_ACCOUNTS, loginAs } from './auth-helper.ts'

const SHOTS_DIR = '/home/sakshi/.gemini/antigravity/brain/8d12157c-2849-47a1-812b-4322bc890c37/scratch/e2e_screenshots'
fs.mkdirSync(SHOTS_DIR, { recursive: true })

test.describe('server-side authentication and per-user isolation', () => {
  test('blocks unauthenticated access to all routes and /data/manifest.json, denies invalid credentials', async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    // Direct unauthenticated API/data requests MUST return 401
    const meRes = await request.get('/api/me')
    expect(meRes.status()).toBe(401)
    const dataRes = await request.get('/data/manifest.json')
    expect(dataRes.status()).toBe(401)

    // Protected SPA routes must show ONLY LoginPage
    for (const route of ['/#/', '/#/topics', '/#/analytics', '/#/settings']) {
      await page.goto(route)
      await expect(page.getByRole('heading', { name: /Sign in to continue/i })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0)
    }

    await page.screenshot({ path: path.join(SHOTS_DIR, 'auth_login_desktop_1440.png'), fullPage: true })

    // Accessibility check on LoginPage
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const serious = axe.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
    expect(serious).toEqual([])

    // Wrong credentials -> access denied
    await page.getByLabel(/Email address/i).fill('intruder@example.test')
    await page.getByLabel(/^Password$/i).fill('wrong-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toContainText(/Access denied/i)
    await expect(page.getByLabel(/^Password$/i)).toHaveValue('')

    await page.screenshot({ path: path.join(SHOTS_DIR, 'auth_login_denied_desktop_1440.png'), fullPage: true })

    // Mobile login layout check (no overflow)
    await page.setViewportSize({ width: 390, height: 844 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
    await page.screenshot({ path: path.join(SHOTS_DIR, 'auth_login_mobile_390.png'), fullPage: true })
  })

  test('isolates Mayur and Sakshi local databases and protects /data/manifest.json after sign out', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    // Sign in as Mayur and change daily goal to 33
    await loginAs(page, 'mayur')
    await expect(page.getByRole('heading', { name: 'Start with 10 questions.' })).toBeVisible()

    // Authenticated /data/manifest.json MUST succeed
    const okData = await page.request.get('/data/manifest.json')
    expect(okData.status()).toBe(200)

    await page.goto('/#/settings')
    await expect(page.getByText(E2E_ACCOUNTS.mayur.email)).toBeVisible()
    const dailyInput = page.getByLabel(/Daily goal/i)
    await dailyInput.fill('33')
    await dailyInput.blur()
    await expect(dailyInput).toHaveValue('33')

    // Sign out -> returns to Login and /data/manifest.json is blocked again
    await page.getByRole('button', { name: 'Sign out' }).first().click()
    await expect(page.getByRole('heading', { name: /Sign in to continue/i })).toBeVisible()
    const lockedData = await page.request.get('/data/manifest.json')
    expect(lockedData.status()).toBe(401)

    // Sign in as Sakshi -> separate IndexedDB workspace (default dailyGoal 20, NOT 33)
    await loginAs(page, 'sakshi')
    await page.goto('/#/settings')
    await expect(page.getByText(E2E_ACCOUNTS.sakshi.email)).toBeVisible()
    await expect(page.getByLabel(/Daily goal/i)).toHaveValue('20')
  })
})
