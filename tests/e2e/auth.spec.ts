import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { E2E_ACCOUNTS, loginAs } from './auth-helper.ts'

test.describe('server-side authentication, security, and per-user isolation', () => {
  test('blocks unauthenticated access to all routes, /api/me, and protected question files; enforces CSRF & generic errors', async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    // Direct unauthenticated API/data requests MUST return 401 with no-store & Vary: Cookie
    const meRes = await request.get('/api/me')
    expect(meRes.status()).toBe(401)
    expect(meRes.headers()['vary']).toContain('Cookie')
    expect(meRes.headers()['cache-control']).toContain('no-store')

    const manifestRes = await request.get('/data/manifest.json')
    expect(manifestRes.status()).toBe(401)
    expect(manifestRes.headers()['vary']).toContain('Cookie')

    const nestedRes = await request.get('/data/' + 'a'.repeat(64) + '/Quantitative%20Aptitude/Percentage/easy.json')
    expect(nestedRes.status()).toBe(401)

    // Cross-origin POST to login must be denied with 403
    const csrfRes = await request.post('/api/login', {
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      data: { email: E2E_ACCOUNTS.mayur.email, password: E2E_ACCOUNTS.mayur.password },
    })
    expect(csrfRes.status()).toBe(403)

    // Protected SPA routes must show ONLY LoginPage
    for (const route of ['/#/', '/#/topics', '/#/analytics', '/#/settings']) {
      await page.goto(route)
      await expect(page.getByRole('heading', { level: 1, name: /Sign in/i })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0)
    }

    await page.screenshot({ path: testInfo.outputPath('auth_login_desktop_1440.png'), fullPage: true })

    // Accessibility check on LoginPage
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const serious = axe.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
    expect(serious).toEqual([])

    // Wrong credentials -> generic access denied & password cleared
    await page.getByLabel(/Email address/i).fill('intruder@example.test')
    await page.getByLabel(/^Password$/i).fill('wrong-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toContainText(/Access denied/i)
    await expect(page.getByLabel(/^Password$/i)).toHaveValue('')

    await page.screenshot({ path: testInfo.outputPath('auth_login_denied_desktop_1440.png'), fullPage: true })

    // Mobile login layout check (no overflow)
    await page.setViewportSize({ width: 390, height: 844 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
    await page.screenshot({ path: testInfo.outputPath('auth_login_mobile_390.png'), fullPage: true })
  })

  test('sets HttpOnly SameSite=Lax cookies, isolates Mayur and Sakshi workspaces, and blocks /data/* after logout', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    // Sign in as Mayur and verify session cookie flags
    await loginAs(page, 'mayur')
    await expect(page.getByRole('heading', { name: 'Start with 10 questions.' })).toBeVisible()

    const cookies = await context.cookies()
    const sessionCookie = cookies.find(c => c.name === 'ccpp_session')
    expect(sessionCookie, 'ccpp_session cookie must be present').toBeDefined()
    expect(sessionCookie?.httpOnly).toBe(true)
    expect(sessionCookie?.sameSite).toBe('Lax')

    // Authenticated manifest + versioned question file succeed with private cache headers
    const okManifest = await page.request.get('/data/manifest.json')
    expect(okManifest.status()).toBe(200)
    expect(okManifest.headers()['cache-control']).toContain('private')
    expect(okManifest.headers()['vary']).toContain('Cookie')
    const manifest = (await okManifest.json()) as {
      version: string
      topics: Array<{ section: string; folder: string; files: Array<{ difficulty: string }> }>
    }
    const firstTopic = manifest.topics[0]!
    const questionUrl = `/data/${manifest.version}/${encodeURIComponent(firstTopic.section)}/${encodeURIComponent(firstTopic.folder)}/${firstTopic.files[0]!.difficulty}.json`
    const okFile = await page.request.get(questionUrl)
    expect(okFile.status()).toBe(200)
    expect(okFile.headers()['cache-control']).toContain('private')
    expect(okFile.headers()['vary']).toContain('Cookie')

    // Change Mayur daily goal to 33 and reload to prove IndexedDB persistence
    await page.goto('/#/settings')
    await expect(page.getByText(E2E_ACCOUNTS.mayur.email)).toBeVisible()
    const dailyInput = page.getByLabel(/Daily goal/i)
    await dailyInput.fill('33')
    await dailyInput.blur()
    await page.reload()
    await expect(page.getByLabel(/Daily goal/i)).toHaveValue('33')

    // Sign out -> returns to Login and BOTH manifest & versioned question JSON return 401
    await page.getByRole('button', { name: 'Sign out' }).first().click()
    await expect(page.getByRole('heading', { level: 1, name: /Sign in/i })).toBeVisible()
    expect((await page.request.get('/data/manifest.json')).status()).toBe(401)
    expect((await page.request.get(questionUrl)).status()).toBe(401)

    // Sign in as Sakshi -> separate IndexedDB workspace (default dailyGoal 20, NOT 33)
    await loginAs(page, 'sakshi')
    await page.goto('/#/settings')
    await expect(page.getByText(E2E_ACCOUNTS.sakshi.email)).toBeVisible()
    await expect(page.getByLabel(/Daily goal/i)).toHaveValue('20')
  })

  test('synchronizes logout across tabs and recovers safely when session expires mid-practice', async ({ context }) => {
    const tab1 = await context.newPage()
    const tab2 = await context.newPage()

    await loginAs(tab1, 'mayur')
    await tab2.goto('/#/')
    await expect(tab2.getByRole('button', { name: 'Start warm-up' })).toBeVisible()

    // Start a practice session in tab2, wait for Question 1 to mount, and select an option
    await tab2.getByRole('button', { name: 'Start warm-up' }).click()
    await expect(tab2).toHaveURL(/#\/practice\//)
    await expect(tab2.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
    await tab2.keyboard.press('2')
    await expect(tab2.getByRole('radio').nth(1)).toBeChecked()

    // Simulate session expiration on /api/me in tab2 -> warns without wiping progress!
    await tab2.route('**/api/me', route =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ authenticated: false }) }),
    )
    await tab2.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(tab2.getByRole('alert')).toContainText(/session expired/i)
    await expect(tab2).toHaveURL(/#\/practice\//)
    await expect(tab2.getByRole('radio').nth(1)).toBeChecked()
    await tab2.unroute('**/api/me')

    // Logging out in tab1 propagates to tab2 cleanly
    await tab1.goto('/#/settings')
    await tab1.getByRole('button', { name: 'Sign out' }).first().click()
    await expect(tab1.getByRole('heading', { level: 1, name: /Sign in/i })).toBeVisible()
    await expect(tab2.getByRole('heading', { level: 1, name: /Sign in/i })).toBeVisible({ timeout: 10_000 })
  })
})
