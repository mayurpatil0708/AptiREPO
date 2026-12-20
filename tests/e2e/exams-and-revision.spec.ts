import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { loginAs } from './auth-helper.ts'

const SHOTS_DIR = '/home/sakshi/.gemini/antigravity/brain/8d12157c-2849-47a1-812b-4322bc890c37/scratch/e2e_screenshots'
fs.mkdirSync(SHOTS_DIR, { recursive: true })

test.describe('timed exams, builder, revision batches, analytics, and backup', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'mayur')
  })

  test('timed mock exam: no solution leakage, refresh timer continuity, mobile palette dialog, submit, review, similar test prefill', async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', err => consoleErrors.push(err.message))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/mock')
    await expect(page.getByRole('heading', { name: /Mock Test/i })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_mock_desktop_1440.png'), fullPage: true })

    // Use smaller counts for fast reliable mock exam test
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

    // Answer Q1 by clicking its accessible label and Mark for review
    await page.locator('label').filter({ has: page.getByRole('radio') }).first().click()
    await page.getByRole('button', { name: /Mark for review/i }).click()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_exam_desktop_1440.png') })

    // Capture timer text, wait 1.5s, reload, verify timer did NOT reset to 10:00
    const parseClock = (t: string) => {
      const m = t.match(/(\d+):(\d+)/)
      if (!m) return 0
      return Number(m[1]) * 60 + Number(m[2])
    }
    const clockBefore = await page.getByText(/left$/).first().textContent()
    const secBefore = parseClock(clockBefore ?? '10:00')
    await page.waitForTimeout(1500)
    await page.reload()
    await expect(page.getByText(/Question 1 \/ 6/i)).toBeVisible()
    const clockAfter = await page.getByText(/left$/).first().textContent()
    const secAfter = parseClock(clockAfter ?? '10:00')
    expect(secAfter).toBeLessThanOrEqual(secBefore)
    expect(secAfter).toBeLessThan(600)

    // Mobile accessible question palette dialog + Escape close + focus return
    await page.setViewportSize({ width: 390, height: 844 })
    const paletteTrigger = page.getByRole('button', { name: /Palette/i })
    await paletteTrigger.click()
    const mobileDlg = page.getByRole('dialog')
    await expect(mobileDlg).toBeVisible()
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_exam_mobile_palette_390.png') })
    await page.keyboard.press('Escape')
    await expect(mobileDlg).toBeHidden()
    await page.setViewportSize({ width: 1440, height: 900 })

    // Submit exam
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    const submitDialog = page.getByRole('dialog')
    await expect(submitDialog).toBeVisible()
    await submitDialog.getByRole('button', { name: /Submit|Confirm/i }).last().click()
    await expect(page).toHaveURL(/#\/results\//)

    // Verify Results & Review
    await expect(page.getByRole('link', { name: /Create similar test/i })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_exam_results_desktop_1440.png'), fullPage: true })

    // Create similar test carries forward ?from=<sessionId> and prefills 3+3, 10m
    await page.getByRole('link', { name: /Create similar test/i }).click()
    await expect(page).toHaveURL(/#\/builder\?from=/)
    await expect(page.getByLabel('Quantitative questions')).toHaveValue('3')
    await expect(page.getByLabel('Reasoning questions')).toHaveValue('3')
    await expect(page.getByLabel(/Duration \(minutes\)/i)).toHaveValue('10')
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_builder_prefill_desktop_1440.png'), fullPage: true })

    // Save custom preset and verify it appears after reload
    await page.getByRole('button', { name: /Save as preset/i }).click()
    const presetDlg = page.getByRole('dialog', { name: /Save custom test preset/i })
    await presetDlg.getByLabel(/Preset name/i).fill('My Quick Mock')
    await presetDlg.getByRole('button', { name: /^Save preset$/i }).click()
    await expect(presetDlg).toBeHidden()
    await page.reload()
    await expect(page.getByText('My Quick Mock')).toBeVisible()

    // Check Answer Review screen
    await page.goBack()
    await page.getByRole('link', { name: /^Review /i }).first().click()
    await expect(page).toHaveURL(/#\/review\//)
    await expect(page.getByText(/Step 1:/i)).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_review_desktop_1440.png'), fullPage: true })

    // Check Revision screen
    await page.goto('/#/revision')
    await expect(page.getByRole('heading', { name: 'Revision' })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_revision_desktop_1440.png'), fullPage: true })

    // Check Analytics & Report screens
    await page.goto('/#/analytics')
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()
    await expect(page.getByText(/Personal bests/i)).toBeVisible()
    await expect(page.getByPlaceholder(/Search session history/i)).toBeVisible()
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_analytics_desktop_1440.png'), fullPage: true })

    // Analytics filter check
    await page.getByLabel('Time window').selectOption('7')
    await expect(page.getByLabel('Time window')).toHaveValue('7')

    await page.goto('/#/analytics/report')
    await expect(page.getByRole('heading', { name: /Personal Study Report/i })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_report_desktop_1440.png'), fullPage: true })

    // Backup export & validate round-trip
    await page.goto('/#/settings')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Export backup JSON/i }).click(),
    ])
    const dlPath = path.join(SHOTS_DIR, 'e2e_backup_v4.json')
    await download.saveAs(dlPath)
    const raw = JSON.parse(fs.readFileSync(dlPath, 'utf8'))
    expect(raw.schema).toBe(4)
    expect(Array.isArray(raw.customPresets)).toBe(true)

    const fileInput = page.locator('input[type="file"]')
    await fileInput.setInputFiles(dlPath)
    await expect(page.getByText(/Backup validation passed/i)).toBeVisible()
    await page.getByRole('button', { name: /Replace current progress with backup/i }).click()
    await expect(page.getByText(/Backup restored successfully/i)).toBeVisible()

    expect(consoleErrors).toEqual([])
  })
})
