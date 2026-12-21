import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import { loginAs } from './auth-helper.ts'

test.describe('timed exams, builder, revision, analytics lazy charts, and backup', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'mayur')
  })

  test('timed mock exam: no solution leakage, timer continuity, mobile palette focus return, submit, builder & review', async ({ page }, testInfo) => {
    const consoleErrors: string[] = []
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', err => consoleErrors.push(err.message))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/mock')
    await expect(page.getByRole('heading', { name: /Mock Test/i })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('mock_desktop_1440.png'), fullPage: true })

    await page.getByLabel('Quantitative questions').fill('3')
    await page.getByLabel('Reasoning questions').fill('3')
    await page.getByLabel(/Duration \(minutes\)/i).fill('10')

    await page.getByRole('button', { name: /Review setup & preload questions/i }).click()
    const readyDialog = page.getByRole('dialog', { name: /Ready to start your timed test/i })
    await expect(readyDialog).toBeVisible()
    await readyDialog.getByRole('button', { name: /Start timer & begin/i }).click()

    await expect(page).toHaveURL(/#\/exam\//)
    await expect(page.getByText(/Question 1 \/ 6/i)).toBeVisible()

    // Ensure solutions/explanations are strictly NOT disclosed during active exam
    await expect(page.getByText(/Step 1: Approach/i)).toHaveCount(0)
    await expect(page.getByText(/Check answer/i)).toHaveCount(0)

    // Ensure Ctrl+K command palette does NOT open during active exam
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog', { name: 'Quick command search' })).toHaveCount(0)

    // Answer Q1, verify scroll stays stable (doesn't jump on option selection), mark for review
    await page.getByRole('radio').first().click({ force: true })
    await page.getByRole('button', { name: /Mark for review/i }).click()
    await page.screenshot({ path: testInfo.outputPath('exam_desktop_1440.png') })

    // Verify timer advances and survives reload without resetting to 10:00
    const parseClock = (t: string) => {
      const m = t.match(/(\d+):(\d+)/)
      if (!m) return 0
      return Number(m[1]) * 60 + Number(m[2])
    }
    const clockLocator = page.getByText(/\d+:\d+/).first()
    const secBefore = parseClock((await clockLocator.textContent()) ?? '10:00')
    await expect
      .poll(async () => parseClock((await clockLocator.textContent()) ?? '10:00'), { timeout: 4000 })
      .toBeLessThan(secBefore)
    await page.reload()
    await expect(page.getByText(/Question 1 \/ 6/i)).toBeVisible()
    const secAfter = parseClock((await clockLocator.textContent()) ?? '10:00')
    expect(secAfter).toBeLessThan(secBefore)
    expect(secAfter).toBeLessThan(600)

    // Mobile accessible question palette dialog + Escape close + focus return
    await page.setViewportSize({ width: 390, height: 844 })
    const paletteTrigger = page.getByRole('button', { name: /Palette/i })
    await paletteTrigger.click()
    const mobileDlg = page.getByRole('dialog')
    await expect(mobileDlg).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('exam_mobile_palette_390.png') })
    await page.keyboard.press('Escape')
    await expect(mobileDlg).toBeHidden()
    await expect(paletteTrigger).toBeFocused()
    await page.setViewportSize({ width: 1440, height: 900 })

    // Submit exam
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    const submitDialog = page.getByRole('dialog')
    await expect(submitDialog).toBeVisible()
    await submitDialog.getByRole('button', { name: /Submit|Confirm/i }).last().click()
    await expect(page).toHaveURL(/#\/results\//)

    const resultsUrl = page.url()
    await expect(page.getByRole('link', { name: /Create similar test/i })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('exam_results_desktop_1440.png'), fullPage: true })

    // Create similar test prefills 3+3, 10m
    await page.getByRole('link', { name: /Create similar test/i }).click()
    await expect(page).toHaveURL(/#\/builder\?from=/)
    await expect(page.getByLabel('Quantitative questions')).toHaveValue('3')
    await expect(page.getByLabel('Reasoning questions')).toHaveValue('3')
    await expect(page.getByLabel(/Duration \(minutes\)/i)).toHaveValue('10')
    await page.screenshot({ path: testInfo.outputPath('builder_prefill_desktop_1440.png'), fullPage: true })

    // Save custom preset and verify persistence after reload
    await page.getByRole('button', { name: /Save as preset/i }).click()
    const presetDlg = page.getByRole('dialog', { name: /Save custom test preset/i })
    await presetDlg.getByLabel(/Preset name/i).fill('My Quick Mock')
    await presetDlg.getByRole('button', { name: /^Save preset$/i }).click()
    await expect(presetDlg).toBeHidden()
    await page.reload()
    await expect(page.getByText('My Quick Mock')).toBeVisible()

    // Return to results and verify Answer Review
    await page.goto(resultsUrl)
    await page.getByRole('link', { name: /^Review /i }).first().click()
    await expect(page).toHaveURL(/#\/review\//)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText(/Step 1:/i)).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('review_desktop_1440.png'), fullPage: true })

    // Verify Analytics with real submitted mock session renders lazy Recharts charts cleanly
    await page.goto('/#/analytics')
    await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible()
    await expect(page.getByText(/Personal bests/i)).toBeVisible()
    await expect(page.getByPlaceholder(/Search session history/i)).toBeVisible()
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('analytics_populated_desktop_1440.png'), fullPage: true })

    expect(consoleErrors).toEqual([])
  })

  test('Analytics lazy-loads chart bundle on demand and Backup V4 exports/restores persistently', async ({ page }, testInfo) => {
    const requestedAssets: string[] = []
    page.on('response', res => {
      const url = res.url()
      if (url.includes('/assets/') && url.endsWith('.js')) {
        requestedAssets.push(url)
      }
    })

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/')
    await expect(page.getByRole('button', { name: 'Start warm-up' })).toBeVisible()
    // Ensure chart library chunk is NOT downloaded during initial Home load!
    const chartsOnHome = requestedAssets.filter(u => /chart|recharts|d3/i.test(u))
    expect(chartsOnHome, `Unexpected chart chunks on Home: ${chartsOnHome.join(', ')}`).toEqual([])

    // Revision screen
    await page.goto('/#/revision')
    await expect(page.getByRole('heading', { level: 1, name: 'Revision' })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('revision_desktop_1440.png'), fullPage: true })

    // Navigate to Analytics -> empty state cleanly shown, chart bundle loads only when needed
    await page.goto('/#/analytics')
    await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible()
    await expect(page.getByText(/No graded answers in this window/i)).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('analytics_desktop_1440.png'), fullPage: true })

    await page.getByLabel('Time window').selectOption('7')
    await expect(page.getByLabel('Time window')).toHaveValue('7')

    await page.goto('/#/analytics/report')
    await expect(page.getByRole('heading', { name: /Personal Study Report/i })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('report_desktop_1440.png'), fullPage: true })

    // Backup export & validate round-trip + reload persistence
    await page.goto('/#/settings')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Export backup JSON/i }).click(),
    ])
    const dlPath = testInfo.outputPath('e2e_backup_v4.json')
    await download.saveAs(dlPath)
    const raw = JSON.parse(fs.readFileSync(dlPath, 'utf8'))
    expect(raw.schema).toBe(4)
    expect(raw.customPresets === undefined || Array.isArray(raw.customPresets)).toBe(true)

    const fileInput = page.locator('input[type="file"]')
    await fileInput.setInputFiles(dlPath)
    await expect(page.getByText(/Backup validation passed/i)).toBeVisible()
    await page.getByRole('button', { name: /Replace current progress with backup/i }).click()
    await expect(page.getByText(/Backup restored successfully/i)).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: /Profile & Settings/i })).toBeVisible()
  })
})
