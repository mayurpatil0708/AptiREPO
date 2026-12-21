import { expect, test } from '@playwright/test'
import { loginAs } from './auth-helper.ts'

test.describe('keyboard shortcuts, NoteEditor focus stability & visual evidence', () => {
  test('fresh account: n/N/Shift+N, p/P/Shift+P, 1-4/a-d, Shift+B, E, Esc, NoteEditor continuous typing + save on Escape, persistence', async ({ page, context }, testInfo) => {
    await context.tracing.start({ screenshots: true, snapshots: true })
    try {
      await page.setViewportSize({ width: 1440, height: 900 })

      await page.goto('/#/')
      await page.getByLabel(/Email address/i).waitFor({ state: 'visible' })
      await page.screenshot({ path: testInfo.outputPath('login_desktop_1440.png'), fullPage: true })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: testInfo.outputPath('login_mobile_390.png'), fullPage: true })
      await page.setViewportSize({ width: 1440, height: 900 })

      // Sign in with fresh account (no saved settings row)
      await loginAs(page, 'mayur')
      await expect(page.getByRole('button', { name: 'Start warm-up' })).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('home_desktop_1440.png'), fullPage: true })

      // Mobile 360x800: primary CTA visible above the fold
      await page.setViewportSize({ width: 360, height: 800 })
      const startBox = await page.getByRole('button', { name: 'Start warm-up' }).boundingBox()
      expect(startBox, 'Start warm-up must exist').not.toBeNull()
      expect((startBox?.y ?? 9999) + (startBox?.height ?? 0)).toBeLessThanOrEqual(800)
      await page.screenshot({ path: testInfo.outputPath('home_mobile_360.png') })
      await page.setViewportSize({ width: 1440, height: 900 })

      // Start Practice directly without touching Settings
      await page.getByRole('button', { name: 'Start warm-up' }).click()
      await expect(page).toHaveURL(/#\/practice\//)
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('practice_desktop_1440.png'), fullPage: true })

      const getStem = () => page.locator('.question-stem').first().textContent()
      const q1Stem = await getStem()

      // Lowercase 'b' selects option B (NOT bookmark)
      await page.keyboard.press('b')
      await expect(page.getByRole('radio').nth(1)).toBeChecked()

      // Shift+B bookmarks without changing option B
      await page.keyboard.press('Shift+b')
      await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible()
      await expect(page.getByRole('radio').nth(1)).toBeChecked()

      // N -> P -> N navigation with answer preserved
      await page.keyboard.press('n')
      await expect(page.getByText('Question 2 of 10 · 0 checked')).toBeVisible()
      const q2Stem = await getStem()
      expect(q2Stem).not.toBe(q1Stem)

      await page.keyboard.press('p')
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
      expect(await getStem()).toBe(q1Stem)
      await expect(page.getByRole('radio').nth(1)).toBeChecked()

      await page.keyboard.press('Shift+N')
      await expect(page.getByText('Question 2 of 10 · 0 checked')).toBeVisible()
      await page.keyboard.press('Shift+P')
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()

      // Select option 3 and reload to confirm persistence
      await page.keyboard.press('3')
      await expect(page.getByRole('radio').nth(2)).toBeChecked()
      await page.reload()
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
      await expect(page.getByRole('radio').nth(2)).toBeChecked()

      // Regression test: NoteEditor autofocus, continuous typing across timer intervals, and immediate Escape flush!
      const noteTrigger = page.getByRole('button', { name: /^Note/i })
      await noteTrigger.click()
      const noteDlg = page.getByRole('dialog')
      await expect(noteDlg).toBeVisible()
      const textarea = noteDlg.locator('textarea')
      await expect(textarea).toBeVisible()
      await expect(textarea).toBeFocused()
      // Type slowly across multiple 500ms timer ticks to prove parent updates NEVER steal focus
      await page.keyboard.type('npNP123', { delay: 90 })
      await expect(textarea).toHaveValue('npNP123')
      await expect(textarea).toBeFocused()
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()

      // Press Escape immediately (within 300ms debounce window) -> pending edit MUST still persist!
      await page.keyboard.press('Escape')
      await expect(noteDlg).toBeHidden()
      await expect(noteTrigger).toBeFocused()

      // Reopen Note dialog and assert 'npNP123' was flushed and saved!
      await noteTrigger.click()
      await expect(noteDlg.locator('textarea')).toHaveValue('npNP123')
      await page.keyboard.press('Escape')
      await expect(noteDlg).toBeHidden()

      // Shortcuts still active after closing dialog
      await page.keyboard.press('n')
      await expect(page.getByText('Question 2 of 10 · 0 checked')).toBeVisible()

      // Check answer on Q2 and verify 'e' / 'E' toggles explanation
      await page.keyboard.press('1')
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.getByText(/Step 1:/i)).toBeVisible()
      await page.keyboard.press('e')
      await expect(page.getByText(/Step 1:/i)).toBeHidden()
      await page.keyboard.press('E')
      await expect(page.getByText(/Step 1:/i)).toBeVisible()

      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: testInfo.outputPath('practice_mobile_390.png') })
      await page.setViewportSize({ width: 1440, height: 900 })

      // Navigate to Q10 with 'n'; extra 'n' must NOT submit
      for (let q = 3; q <= 10; q++) {
        await page.keyboard.press('n')
        await expect(page.getByRole('heading', { name: `Question ${q} of 10` })).toBeVisible()
      }
      await page.keyboard.press('n')
      await expect(page).toHaveURL(/#\/practice\//)
      await expect(page.getByRole('dialog')).toHaveCount(0)

      // Finish session & verify Review shortcuts
      await page.getByRole('button', { name: 'Finish session' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /Finish & view results/i }).click()
      await expect(page).toHaveURL(/#\/results\//)
      await expect(page.getByText(/accuracy/i).first()).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('results_desktop_1440.png'), fullPage: true })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: testInfo.outputPath('results_mobile_390.png'), fullPage: true })
      await page.setViewportSize({ width: 1440, height: 900 })

      await page.getByRole('link', { name: /^Review all/i }).first().click()
      await expect(page).toHaveURL(/#\/review\//)
      await expect(page.getByText(/1 of 10 \(Q1\)/i)).toBeVisible()
      await page.keyboard.press('n')
      await expect(page.getByText(/2 of 10 \(Q2\)/i)).toBeVisible()
      await page.keyboard.press('p')
      await expect(page.getByText(/1 of 10 \(Q1\)/i)).toBeVisible()

      // Verify turning shortcuts OFF disables N/P & hides keycaps
      await page.goto('/#/settings')
      const scToggle = page.getByLabel(/Enable keyboard shortcuts/i)
      await expect(scToggle).toBeChecked()
      await scToggle.click()
      await expect(scToggle).not.toBeChecked()

      await page.goto('/#/topics')
      await page.getByRole('link', { name: /Percentage/i }).first().click()
      await page.getByRole('button', { name: /Start/i }).last().click()
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
      await expect(page.locator('kbd.kbd-pill')).toHaveCount(0)
      await page.keyboard.press('n')
      await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()

      // Dark theme screenshot of returning Home
      await page.getByRole('button', { name: 'Exit' }).click()
      await expect(page).toHaveURL(/#\/$/)
      await page.goto('/#/settings')
      await page.getByRole('button', { name: 'Dark', exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await page.goto('/#/')
      await expect(page.getByRole('link', { name: /Resume practice/i })).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('home_dark_1440.png'), fullPage: true })
    } finally {
      await context.tracing.stop({ path: testInfo.outputPath('shortcuts_npn_trace.zip') })
    }
  })

  test('Exam: N uses Save and next, P goes back, N at last question does NOT open SubmitDialog', async ({ page }) => {
    await loginAs(page, 'sakshi')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/mock')
    await page.getByLabel('Quantitative questions').fill('2')
    await page.getByLabel('Reasoning questions').fill('1')
    await page.getByLabel(/Duration \(minutes\)/i).fill('5')
    await page.getByRole('button', { name: /Review setup & preload questions/i }).click()
    await page.getByRole('dialog').getByRole('button', { name: /Start timer & begin/i }).click()
    await expect(page).toHaveURL(/#\/exam\//)
    await expect(page.getByText(/Question 1 \/ 3/)).toBeVisible()

    await page.keyboard.press('2')
    await expect(page.getByRole('radio').nth(1)).toBeChecked()
    await page.keyboard.press('n')
    await expect(page.getByText(/Question 2 \/ 3/)).toBeVisible()
    await page.keyboard.press('p')
    await expect(page.getByText(/Question 1 \/ 3/)).toBeVisible()
    await expect(page.getByRole('radio').nth(1)).toBeChecked()

    await page.keyboard.press('n')
    await expect(page.getByText(/Question 2 \/ 3/)).toBeVisible()
    await page.keyboard.press('n')
    await expect(page.getByText(/Question 3 \/ 3/)).toBeVisible()
    await page.keyboard.press('n')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/#\/exam\//)
  })
})
