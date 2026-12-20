import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

// Synthetic test-only credentials (real credentials live strictly in Vercel env vars / .env.local).
export const E2E_ACCOUNTS = {
  mayur: {
    email: 'mayur.e2e@example.test',
    password: 'e2e-only-mayur-password',
    name: 'Mayur',
  },
  sakshi: {
    email: 'sakshi.e2e@example.test',
    password: 'e2e-only-sakshi-password',
    name: 'Sakshi',
  },
} as const

export async function loginAs(page: Page, who: keyof typeof E2E_ACCOUNTS): Promise<void> {
  const acct = E2E_ACCOUNTS[who]
  await page.goto('/#/')
  const emailInput = page.getByLabel(/Email address/i)
  await emailInput.waitFor({ state: 'visible', timeout: 10_000 })
  await emailInput.fill(acct.email)
  await page.getByLabel(/^Password$/i).fill(acct.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(emailInput).toBeHidden()
}
