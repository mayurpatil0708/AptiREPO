import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { loginAs } from './auth-helper.ts'

const SHOTS_DIR = '/home/sakshi/.gemini/antigravity/brain/8d12157c-2849-47a1-812b-4322bc890c37/scratch/e2e_screenshots'
fs.mkdirSync(SHOTS_DIR, { recursive: true })

test.describe('core student flows', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'mayur')
  })

  test('first-time visitor, onboarding, balanced warm-up, command palette, and daily goal flow', async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', err => consoleErrors.push(err.message))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/')

    // First-time dashboard
    await expect(page.getByRole('heading', { name: 'Start with 10 questions.' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start warm-up' })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_home_new_desktop_1440.png'), fullPage: true })

    // Mobile first-time dashboard check
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_home_new_mobile_390.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Optional onboarding
    await page.getByRole('button', { name: /Personalize your goal/i }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByLabel(/Your name/i).fill('Aarav')
    await page.getByLabel(/Daily question target/i).fill('5')
    await page.getByLabel(/Target exam date/i).fill('2027-01-25')
    await page.getByRole('button', { name: /Save & get started/i }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    // Quick command search via Ctrl+K
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: 'Quick command search' })
    await expect(palette).toBeVisible()
    await palette.getByRole('combobox').fill('Percentage')
    await expect(palette.getByRole('button', { name: /Percentage/i }).first()).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_command_palette_desktop_1440.png') })
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()

    // Start balanced warm-up (5 Quant + 5 Reasoning)
    await page.getByRole('button', { name: 'Start warm-up' }).click()
    await expect(page).toHaveURL(/#\/practice\//)
    await expect(page.getByText('Question 1 of 10 · 0 checked')).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_practice_question_desktop_1440.png') })

    // Select option via its clickable label, check answer, verify 4-step explanation, bookmark, note
    await page.locator('label').filter({ has: page.getByRole('radio') }).first().click()
    const checkBtn = page.getByRole('button', { name: /Check answer/i })
    await checkBtn.click()
    await expect(page.getByText(/Step 1:/i)).toBeVisible()
    await expect(page.getByText(/Step 4:/i)).toBeVisible()

    // Bookmark & Note
    await page.getByRole('button', { name: /Bookmark/i }).click()
    await expect(page.getByRole('button', { name: /Saved/i })).toBeVisible()
    await page.getByRole('button', { name: /Note/i }).click()
    const noteDialog = page.getByRole('dialog')
    await expect(noteDialog).toBeVisible()
    await noteDialog.locator('textarea').fill('Double check units before dividing.')
    await noteDialog.getByRole('button', { name: /Save note/i }).click()
    await page.keyboard.press('Escape')
    await expect(noteDialog).toBeHidden()

    // Answer screenshot (checked + explanation visible)
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_practice_explanation_desktop_1440.png'), fullPage: true })

    // Refresh and verify session recovery keeps checked state on Question 1
    await page.reload()
    await expect(page.getByText('Question 1 of 10 · 1 checked')).toBeVisible()

    // Answer 4 more questions so we hit the daily goal of 5 unique questions
    for (let q = 2; q <= 5; q++) {
      await page.getByRole('button', { name: /^Next/i }).click()
      await expect(page.getByText(new RegExp(`Question ${q} of 10 ·`))).toBeVisible()
      await page.locator('label').filter({ has: page.getByRole('radio') }).first().click()
      await page.getByRole('button', { name: /Check answer/i }).click()
      await expect(page.getByText(new RegExp(`${q} checked`, 'i'))).toBeVisible()
    }

    // Pause via Exit, verify returning Home shows Resume practice (no orphan leading middot!), and resume cleanly
    await page.getByRole('button', { name: 'Exit' }).click()
    await expect(page).toHaveURL(/#\/$/)
    await expect(page.getByRole('link', { name: /Resume practice/i })).toBeVisible()
    await expect(page.getByText(/Daily goal met/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /Study roadmap/i })).toBeVisible()
    await expect(page.getByText(/Practice by available time/i)).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_home_returning_desktop_1440.png'), fullPage: true })

    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_home_returning_mobile_390.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Resume practice and finish remaining questions to reach Results
    await page.getByRole('link', { name: /Resume practice/i }).click()
    await expect(page).toHaveURL(/#\/practice\//)
    for (let q = 6; q <= 10; q++) {
      await page.getByRole('button', { name: /^Next/i }).click()
      await expect(page.getByText(new RegExp(`Question ${q} of 10 ·`))).toBeVisible()
      await page.locator('label').filter({ has: page.getByRole('radio') }).first().click()
      await page.getByRole('button', { name: /Check answer/i }).click()
      await expect(page.getByText(new RegExp(`${q} checked`, 'i'))).toBeVisible()
    }

    // Finish session via Finish session button & confirmation dialog
    await page.getByRole('button', { name: /Finish session/i }).click()
    const endDialog = page.getByRole('dialog')
    await expect(endDialog).toBeVisible()
    await endDialog.getByRole('button', { name: /Finish & view results/i }).click()
    await expect(page).toHaveURL(/#\/results\//)
    await expect(page.getByRole('heading', { name: /10/ })).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_results_desktop_1440.png'), fullPage: true })

    expect(consoleErrors).toEqual([])
  })

  test('Hard filter preservation, Hard-only subtopic auto-selection, and exact-count unattempted session', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/topics')

    // Select Hard difficulty filter on Topics Explorer
    await page.getByLabel('Filter difficulty').selectOption('hard')
    await expect(page).toHaveURL(/level=hard/)
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_topics_hard_desktop_1440.png'), fullPage: true })

    // Search for Hard-only subtopic
    const search = page.getByRole('searchbox')
    await search.fill('Age at Marriage')
    await expect(page.getByText(/Age at Marriage & Family Ratio/i).first()).toBeVisible()

    // Verify clicking subtopic link preserves level=hard and shows 4 questions available
    const subLink = page.getByRole('link', { name: /Age at Marriage & Family Ratio/i }).first()
    await subLink.click()
    await expect(page).toHaveURL(/level=hard/)
    await expect(page.getByRole('button', { name: /^Hard\b/i })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText(/Available:\s*4\b/i)).toBeVisible()
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_topic_hard_desktop_1440.png'), fullPage: true })

    // Switch to Unattempted mode and verify exact 4 available
    const unattemptedBtn = page.getByRole('button', { name: /Unattempted/i })
    await unattemptedBtn.click()
    await expect(page.getByText(/Available:\s*4\b/i)).toBeVisible()

    // Start session and verify exact 4 questions delivered
    await page.getByRole('button', { name: /Start/i }).last().click()
    await expect(page).toHaveURL(/#\/practice\//)
    await expect(page.getByText('Question 1 of 4 · 0 checked')).toBeVisible()
  })

  test('Direct subtopic navigation without ?level= auto-selects non-empty Hard difficulty', async ({ page }) => {
    await page.goto('/#/topics/q-0f331a078138f568?subtopic=' + encodeURIComponent('Age at Marriage & Family Ratio'))
    await expect(page.getByRole('button', { name: /^Hard\b/i })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText(/Available:\s*4\b/i)).toBeVisible()
  })

  test('Settings draft-editable numeric inputs validate cleanly on blur and persist', async ({ page }) => {
    await page.goto('/#/settings')
    const dailyInput = page.getByLabel(/Daily goal/i)
    await expect(dailyInput).toBeVisible()
    // Should allow clearing without snapping back mid-edit
    await dailyInput.fill('')
    await expect(dailyInput).toHaveValue('')
    await dailyInput.fill('15')
    await dailyInput.blur()
    await page.reload()
    await expect(page.getByLabel(/Daily goal/i)).toHaveValue('15')
    await page.screenshot({ path: path.join(SHOTS_DIR, 'after_settings_desktop_1440.png'), fullPage: true })
  })
})
