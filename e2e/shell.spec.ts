import { expect, test, type Page } from '@playwright/test'

async function waitForStableUI(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    )
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

async function captureStableScreenshot(page: Page, path: string) {
  await waitForStableUI(page)
  await page.screenshot({ path, fullPage: true, animations: 'disabled' })
}

test.describe('Shell, routing, theme switching, and screenshots [T0.4]', () => {
  test('switches routes and themes and captures dark/light screenshots', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/#/')

    // Default theme is dark
    await expect(page.locator('html')).toHaveClass(/dark/)
    await expect(page.getByRole('heading', { name: 'Draw what you know as one map' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Map', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible()
    await captureStableScreenshot(page, 'e2e/screenshots/map-dark.png')

    // Navigate to Settings page (dark)
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/#\/settings$/)
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await captureStableScreenshot(page, 'e2e/screenshots/settings-dark.png')

    // Switch to light theme
    await page.getByRole('radio', { name: 'Light' }).check()
    await expect(page.locator('html')).toHaveClass(/light/)
    await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible()
    await captureStableScreenshot(page, 'e2e/screenshots/settings-light.png')

    // Navigate back to Map (light)
    await page.getByRole('link', { name: 'Map', exact: true }).click()
    await expect(page).toHaveURL(/#\/$/)
    await expect(page.getByRole('heading', { name: 'Draw what you know as one map' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Map', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await captureStableScreenshot(page, 'e2e/screenshots/map-light.png')

    expect(errors).toEqual([])
  })
})
