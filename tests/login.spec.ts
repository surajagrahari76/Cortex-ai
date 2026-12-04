import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
    await page.goto('/');
    // Free-tier cold start: wait until servers are up and the button is ready
    await expect(page.getByRole('button', { name: 'Login with Email' }))
        .toBeVisible({ timeout: 90000 });
});

test('login page loads with all controls', async ({ page }) => {
    await expect(page.getByText('Welcome to Cortex AI')).toBeVisible();
    await expect(page.getByPlaceholder('Email')).toBeVisible();
    await expect(page.getByPlaceholder('Password')).toBeVisible();
    await expect(page.getByRole('button', { name: /Continue with Google/ })).toBeVisible();
});

test('empty form does not log in', async ({ page }) => {
    await page.getByRole('button', { name: 'Login with Email' }).click();
    await expect(page.getByText('Welcome to Cortex AI')).toBeVisible();
});

test('invalid credentials do not log in', async ({ page }) => {
    await page.getByPlaceholder('Email').fill('wrong@test.com');
    await page.getByPlaceholder('Password').fill('wrongpass123');
    await page.getByRole('button', { name: 'Login with Email' }).click();
    await expect(page.getByText('Welcome to Cortex AI')).toBeVisible();
});

test('Continue with Google opens the Google sign-in popup', async ({ page }) => {
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /Continue with Google/ }).click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(/accounts\.google\.com/, { timeout: 30000 });
});