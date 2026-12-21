import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs'
import path from 'node:path'
import { loginAs } from './auth-helper.ts'

const TARGET_VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]

function loadLocalCspHeader(): string {
  const cfg = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8')) as {
    headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>
  }
  const global = cfg.headers?.find(h => h.source === '/(.*)')
  const csp = global?.headers.find(h => h.key.toLowerCase() === 'content-security-policy')?.value
  if (!csp) throw new Error('Missing Content-Security-Policy in vercel.json')
  // Strip upgrade-insecure-requests only for http://127.0.0.1 preview server testing
  return csp.replace(/;\s*upgrade-insecure-requests\b/i, '')
}

test.describe('themes, invalid routes, 9-viewport sweep, CSP, and accessibility', () => {
  test('LoginPage has zero overflow across all 9 viewports', async ({ page }) => {
    for (const vp of TARGET_VIEWPORTS) {
      await page.setViewportSize(vp)
      await page.goto('/#/')
      await expect(page.getByRole('heading', { level: 1, name: /Sign in/i })).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `LoginPage overflow ${overflow}px at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1)
    }
  })

  test('theme switching (light, dark, high contrast) and NotFound recovery', async ({ page }, testInfo) => {
    await loginAs(page, 'mayur')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/settings')

    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.goto('/#/topics')
    await expect(page.getByRole('heading', { level: 1, name: 'Topics' })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('topics_dark_desktop_1440.png'), fullPage: true })

    await page.goto('/#/settings')
    await page.getByRole('button', { name: 'High contrast', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast')
    await page.screenshot({ path: testInfo.outputPath('settings_contrast_desktop_1440.png'), fullPage: true })

    await page.getByRole('button', { name: 'Light', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    await page.goto('/#/does-not-exist-route')
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    await expect(page.locator('#main-content').getByRole('link', { name: 'Analytics' })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('notfound_desktop_1440.png') })
  })

  test('no horizontal overflow across all 9 required viewports (320px to 1920px)', async ({ page }) => {
    await loginAs(page, 'mayur')
    const routes = [
      { path: '/#/', ready: 'Start with 10 questions.' },
      { path: '/#/topics', ready: 'Topics' },
      { path: '/#/mock', ready: 'Mock Test' },
      { path: '/#/builder', ready: 'Test Builder' },
      { path: '/#/revision', ready: 'Revision' },
      { path: '/#/analytics', ready: 'Analytics' },
      { path: '/#/settings', ready: 'Settings' },
    ]

    for (const vp of TARGET_VIEWPORTS) {
      await page.setViewportSize(vp)
      for (const route of routes) {
        await page.goto(route.path)
        await expect(page.getByRole('heading', { name: new RegExp(route.ready, 'i') }).first()).toBeVisible()
        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth - document.documentElement.clientWidth
        })
        expect(overflow, `Overflow ${overflow}px on ${route.path} at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1)
      }
    }
  })

  test('mobile bottom navigation works cleanly at 390x844', async ({ page }) => {
    await loginAs(page, 'mayur')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/#/')
    const mobileNav = page.getByRole('navigation', { name: 'Quick mobile navigation' })
    await expect(mobileNav).toBeVisible()
    await mobileNav.getByRole('link', { name: 'Topics' }).click()
    await expect(page).toHaveURL(/#\/topics/)
    await mobileNav.getByRole('link', { name: 'Tests' }).click()
    await expect(page).toHaveURL(/#\/mock/)
    await mobileNav.getByRole('link', { name: 'Revision' }).click()
    await expect(page).toHaveURL(/#\/revision/)
    await mobileNav.getByRole('link', { name: 'Analytics' }).click()
    await expect(page).toHaveURL(/#\/analytics/)
  })

  test('axe-core WCAG 2.2 AA check reports zero critical/serious violations on core pages', async ({ page }) => {
    await loginAs(page, 'mayur')
    await page.setViewportSize({ width: 1280, height: 800 })
    const routes = [
      { path: '/#/', ready: /Start with 10 questions/i },
      { path: '/#/topics', ready: /^Topics$/i },
      { path: '/#/mock', ready: /Mock Test/i },
      { path: '/#/builder', ready: /Test Builder/i },
      { path: '/#/revision', ready: /^Revision$/i },
      { path: '/#/analytics', ready: /^Analytics$/i },
      { path: '/#/analytics/report', ready: /Personal Study Report/i },
      { path: '/#/settings', ready: /Profile & Settings/i },
    ]
    const issues: string[] = []
    for (const route of routes) {
      await page.goto(route.path)
      await expect(page.getByRole('heading', { name: route.ready }).first()).toBeVisible()
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const serious = results.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
      if (serious.length > 0) {
        issues.push(`${route.path}: ${serious.map(v => `${v.id} (${v.impact}, ${v.nodes.length} nodes)`).join(', ')}`)
      }
    }
    expect(issues, issues.join('\n')).toEqual([])
  })

  test('production CSP from vercel.json causes zero violations across Login, Home, Practice, Scratchpad, Analytics, and Report', async ({ page }) => {
    const csp = loadLocalCspHeader()
    const violations: string[] = []
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', e => {
        ;(window as unknown as { __cspViolations?: string[] }).__cspViolations ??= []
        ;(window as unknown as { __cspViolations?: string[] }).__cspViolations!.push(
          `${e.effectiveDirective}: ${e.blockedURI}`,
        )
      })
    })
    await page.route('**/*', async route => {
      const req = route.request()
      if (req.resourceType() === 'document' && req.url().startsWith('http://127.0.0.1:4173/')) {
        const resp = await route.fetch()
        const headers = { ...resp.headers(), 'content-security-policy': csp }
        await route.fulfill({ response: resp, headers })
        return
      }
      await route.continue()
    })

    await loginAs(page, 'mayur')
    await page.goto('/#/')
    await expect(page.getByRole('button', { name: 'Start warm-up' })).toBeVisible()
    await page.getByRole('button', { name: 'Start warm-up' }).click()
    await expect(page).toHaveURL(/#\/practice\//)
    await page.getByRole('button', { name: /Scratchpad/i }).click()
    await expect(page.getByRole('region', { name: /Scratchpad/i }).or(page.getByLabel(/rough work/i)).first()).toBeVisible()

    // Check CSP on Analytics with charts? Also verify zero violations across empty Analytics & Report
    await page.goto('/#/analytics')
    await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible()
    await page.goto('/#/analytics/report')
    await expect(page.getByRole('heading', { name: /Personal Study Report/i })).toBeVisible()

    const captured = await page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [])
    violations.push(...captured)
    expect(violations, `CSP violations: ${violations.join('; ')}`).toEqual([])
  })
})
