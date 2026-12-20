import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { loginAs } from './auth-helper.ts'

const SHOTS_DIR = '/home/sakshi/.gemini/antigravity/brain/8d12157c-2849-47a1-812b-4322bc890c37/scratch/after_v2'
fs.mkdirSync(SHOTS_DIR, { recursive: true })

test.describe('keyboard shortcuts regression & visual evidence', () => {
  test('fresh account with untouched Settings: n/N/Shift+N, p/P/Shift+P, 1-4/a-d, Shift+B, E, Esc, typing guard, N->P->N persistence', async ({ page, context }) => {
    await context.tracing.start({ screenshots: true, snapshots: true })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Login screenshots (after redesign)
    await page.goto('/#/')
    await page.getByLabel(/Email address/i).waitFor({ state: 'visible' })
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_login_desktop_1440.png'), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_login_mobile_390.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Sign in with brand-new account (NO settings row ever saved!)
    await loginAs(page, 'mayur')
    await expect(page.getByRole('button', { name: 'Start warm-up' })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_home_desktop_1440.png'), fullPage: true })

    // Check 360x800 mobile first-time Home — primary CTA visible without scrolling!
    await page.setViewportSize({ width: 360, height: 800 })
    const startBox = await page.getByRole('button', { name: 'Start warm-up' }).boundingBox()
    expect(startBox, 'Start warm-up must exist').not.toBeNull()
    expect((startBox?.y ?? 9999) + (startBox?.height ?? 0)).toBeLessThanOrEqual(800)
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_home_mobile_360.png') })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Start Practice directly without touching Settings
    await page.getByRole('button', { name: 'Start warm-up' }).click()
    await expect(page).toHaveURL(/#\/practice\//)
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_practice_desktop_1440.png'), fullPage: true })

    const getStem = () => page.locator('.question-stem').first().textContent()
    const q1Stem = await getStem()

    // Select option B via lowercase 'b' (NOT bookmark!)
    await page.keyboard.press('b')
    await expect(page.getByRole('radio').nth(1)).toBeChecked()

    // Shift+B bookmarks without changing option B
    await page.keyboard.press('Shift+b')
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible()
    await expect(page.getByRole('radio').nth(1)).toBeChecked()

    // N -> P -> N navigation check with selected answer preserved!
    await page.keyboard.press('n')
    await expect(page.getByText('Question 2 of 10 · 0 checked')).toBeVisible()
    const q2Stem = await getStem()
    expect(q2Stem).not.toBe(q1Stem)

    await page.keyboard.press('p')
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
    expect(await getStem()).toBe(q1Stem)
    await expect(page.getByRole('radio').nth(1)).toBeChecked()

    // Uppercase & Shift variants
    await page.keyboard.press('Shift+N')
    await expect(page.getByText('Question 2 of 10 · 0 checked')).toBeVisible()
    await page.keyboard.press('Shift+P')
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()

    // Select option 3 via '3' and reload to confirm persistence
    await page.keyboard.press('3')
    await expect(page.getByRole('radio').nth(2)).toBeChecked()
    await page.reload()
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
    await expect(page.getByRole('radio').nth(2)).toBeChecked()

    // Typing n/p inside Note dialog must NOT navigate
    await page.getByRole('button', { name: 'Note' }).click()
    const noteDlg = page.getByRole('dialog')
    await expect(noteDlg).toBeVisible()
    await noteDlg.locator('textarea').click()
    await page.keyboard.type('npNP123')
    await expect(noteDlg.locator('textarea')).toHaveValue('npNP123')
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()

    // Escape closes dialog and restores shortcuts
    await page.keyboard.press('Escape')
    await expect(noteDlg).toBeHidden()
    await page.keyboard.press('n')
    await expect(page.getByText('Question 2 of 10 · 0 checked')).toBeVisible()

    // Check answer on Q2 and verify 'e' toggles explanation
    await page.keyboard.press('1')
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.getByText(/Step 1:/i)).toBeVisible()
    await page.keyboard.press('e')
    await expect(page.getByText(/Step 1:/i)).toBeHidden()
    await page.keyboard.press('E')
    await expect(page.getByText(/Step 1:/i)).toBeVisible()

    // Save mobile practice screenshot
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_practice_mobile_390.png') })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Navigate all the way to Q10 using 'n', verify 'n' at last question does NOT submit
    for (let q = 3; q <= 10; q++) {
      await page.keyboard.press('n')
      await expect(page.getByRole('heading', { name: `Question ${q} of 10` })).toBeVisible()
    }
    await page.keyboard.press('n')
    await expect(page).toHaveURL(/#\/practice\//)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // Finish session & verify filtered Review shortcuts
    await page.getByRole('button', { name: 'Finish session' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /Finish & view results/i }).click()
    await expect(page).toHaveURL(/#\/results\//)
    await expect(page.getByText(/accuracy/i).first()).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_results_desktop_1440.png'), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_results_mobile_390.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('link', { name: /^Review all/i }).first().click()
    await expect(page).toHaveURL(/#\/review\//)
    await expect(page.getByText(/1 of 10 \(Q1\)/i)).toBeVisible()
    await page.keyboard.press('n')
    await expect(page.getByText(/2 of 10 \(Q2\)/i)).toBeVisible()
    await page.keyboard.press('p')
    await expect(page.getByText(/1 of 10 \(Q1\)/i)).toBeVisible()

    // Stop trace containing N -> P -> N demonstration!
    await context.tracing.stop({ path: path.join(SHOTS_DIR, 'shortcuts_npn_trace.zip') })

    // Verify turning shortcuts OFF in Settings disables N/P & hides keycaps
    await page.goto('/#/settings')
    const scToggle = page.getByLabel(/Enable keyboard shortcuts/i)
    await expect(scToggle).toBeChecked()
    await scToggle.click()
    await expect(scToggle).not.toBeChecked()

    await page.goto('/#/topics')
    await page.getByRole('link', { name: /Percentage/i }).first().click()
    await page.getByRole('button', { name: /Start/i }).last().click()
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
    // Keycap 'N' should be hidden when disabled
    await expect(page.locator('kbd.kbd-pill')).toHaveCount(0)
    await page.keyboard.press('n')
    await page.waitForTimeout(250)
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()

    // Re-enable dark theme screenshot of returning Home
    await page.getByRole('button', { name: 'Exit' }).click()
    await expect(page).toHaveURL(/#\/$/)
    await page.goto('/#/settings')
    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.goto('/#/')
    await expect(page.getByRole('link', { name: /Resume practice/i })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_v2_home_dark_1440.png'), fullPage: true })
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
    // Pressing N on the last question must NOT open SubmitDialog or submit
    await page.keyboard.press('n')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/#\/exam\//)
  })
})
