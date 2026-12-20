import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs'
import path from 'node:path'
import { loginAs } from './auth-helper.ts'

const SHOTS_DIR = '/home/sakshi/.gemini/antigravity/brain/8d12157c-2849-47a1-812b-4322bc890c37/scratch/e2e_screenshots'
fs.mkdirSync(SHOTS_DIR, { recursive: true })

test.describe('themes, invalid routes, overflow sweep, and accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'mayur')
  })

  test('theme switching (light, dark, high contrast, system) and NotFound recovery', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/settings')

    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.goto('/#/topics')
    await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_topics_dark_desktop_1440.png'), fullPage: true })

    await page.goto('/#/settings')
    await page.getByRole('button', { name: 'High contrast', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast')

    await page.getByRole('button', { name: 'Light', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    // Invalid route recovery
    await page.goto('/#/does-not-exist-route')
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    await expect(page.locator('#main-content').getByRole('link', { name: 'Analytics' })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_notfound_desktop_1440.png') })
  })

  test('no horizontal overflow across all key viewports (320px to 1920px)', async ({ page }) => {
    const viewports = [
      { width: 320, height: 640 },
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]
    const routes = ['/#/', '/#/topics', '/#/mock', '/#/builder', '/#/revision', '/#/analytics', '/#/settings']

    for (const vp of viewports) {
      await page.setViewportSize(vp)
      for (const route of routes) {
        await page.goto(route)
        await page.waitForLoadState('domcontentloaded')
        await page.waitForTimeout(120)
        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth - document.documentElement.clientWidth
        })
        expect(overflow, `Overflow ${overflow}px on ${route} at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1)
      }
    }
  })

  test('mobile bottom navigation works cleanly at 390x844', async ({ page }) => {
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

  test('axe-core accessibility audit reports zero critical/serious violations on core pages', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    const routes = ['/#/', '/#/topics', '/#/mock', '/#/builder', '/#/revision', '/#/analytics', '/#/analytics/report', '/#/settings']
    const issues: string[] = []
    for (const route of routes) {
      await page.goto(route)
      await page.waitForTimeout(250)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const serious = results.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
      if (serious.length > 0) {
        issues.push(`${route}: ${serious.map(v => `${v.id} (${v.impact}, ${v.nodes.length} nodes)`).join(', ')}`)
      }
    }
    expect(issues, issues.join('\n')).toEqual([])
  })
})
