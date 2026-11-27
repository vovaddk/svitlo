import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = ['', 'calculator/', 'packages/', 'contact/'];
const ALL = [...PAGES, ...PAGES.map((p) => `en/${p}`)];

test.describe('every page', () => {
  for (const path of ALL) {
    test(`/${path} has one h1, hreflang links and no axe violations`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('link[rel=alternate][hreflang=uk]')).toHaveCount(1);
      await expect(page.locator('link[rel=alternate][hreflang=en]')).toHaveCount(1);
      await expect(page.locator('html')).toHaveAttribute(
        'lang',
        path.startsWith('en/') ? 'en' : 'uk',
      );

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    });

    test(`/${path} does not scroll sideways on a 375 px phone`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test('404 page is noindex', async ({ page }) => {
    const res = await page.goto('does-not-exist/');
    expect(res?.status()).toBe(404);
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
  });
});

test('language switch keeps the current page', async ({ page }) => {
  await page.goto('packages/');
  await page.getByRole('link', { name: 'English version' }).click();
  await expect(page).toHaveURL(/\/svitlo\/en\/packages\/$/);
  await expect(page.locator('h1')).toContainText('Three kits');
});

test('energy diagram switches to battery when the grid is cut', async ({ page }) => {
  await page.goto('en/');
  const toggle = page.getByRole('button', { name: 'Cut the grid' });
  await toggle.click();
  await expect(page.locator('.flow')).toHaveAttribute('data-grid', 'off');
  await expect(page.getByRole('button', { name: 'Restore the grid' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('status').first()).toContainText('switched to battery');
});

test('quick estimate links to the calculator with its configuration', async ({ page }) => {
  await page.goto('en/');
  await page.getByRole('radio', { name: 'House' }).check({ force: true });
  await expect(page.locator('[data-tier]')).toHaveText('Home');
  const link = page.getByRole('link', { name: 'Open detailed sizing' });
  await expect(link).toHaveAttribute('href', /calculator\/\?l=.*wellPump\.1/);
});

test.describe('calculator', () => {
  test('restores a shared configuration and recalculates on change', async ({ page }) => {
    await page.goto('en/calculator/?l=router.1-fridge.1&h=4&n=2');
    await expect(page.locator('#q-fridge')).toHaveValue('1');
    await expect(page.locator('[data-r="inverter"]')).toHaveText('3 kW');

    // Three kettles at once need a bigger inverter and trigger a warning.
    const plus = page.getByRole('button', { name: 'Increase: Electric kettle' });
    await plus.click();
    await plus.click();
    await plus.click();
    await expect(page.locator('[data-r="inverter"]')).toHaveText('8 kW');
    await expect(page.locator('[data-warnings] li')).not.toHaveCount(0);
    await expect(page).toHaveURL(/kettle\.3/);
  });

  test('presets fill the list and mark themselves as pressed', async ({ page }) => {
    await page.goto('en/calculator/');
    await page.getByRole('button', { name: 'Café' }).click();
    await expect(page.getByRole('button', { name: 'Café' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#q-coffee')).toHaveValue('1');
  });

  test('impossible schedules are disabled', async ({ page }) => {
    await page.goto('en/calculator/');
    await page.locator('#hours').fill('10');
    await expect(page.getByRole('radio', { name: '3' })).toBeDisabled();
    await expect(page.getByRole('radio', { name: '2' })).toBeEnabled();
  });

  test('remembers the chosen outage count when the slider comes back', async ({ page }) => {
    await page.goto('en/calculator/');
    await page.getByRole('radio', { name: '4' }).check({ force: true });
    await page.locator('#hours').fill('12');
    await expect(page.getByRole('radio', { name: '2' })).toBeChecked();
    await page.locator('#hours').fill('4');
    await expect(page.getByRole('radio', { name: '4' })).toBeChecked();
  });

  test('keeps a 24-hour outage from a shared link', async ({ page }) => {
    await page.goto('en/calculator/?l=router.1&h=24&n=1');
    await expect(page.locator('#hours')).toHaveValue('24');
    await expect(page).toHaveURL(/h=24/);
  });

  test('clearing everything shows the empty state', async ({ page }) => {
    await page.goto('en/calculator/');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText('Add at least one appliance')).toBeVisible();
  });

  test('sends the sizing to the contact form', async ({ page }) => {
    await page.goto('en/calculator/?l=router.1-fridge.1&h=4&n=2');
    await page.getByRole('link', { name: 'Send this sizing to an engineer' }).click();
    await expect(page).toHaveURL(/contact\/\?config=/);
    await expect(page.getByText('Your calculator sizing is attached')).toBeVisible();
    await expect(page.locator('[data-attached-specs]')).toContainText('Inverter 3 kW');
  });
});

test.describe('contact form', () => {
  test('lists errors and focuses the error summary on submit', async ({ page }) => {
    await page.goto('en/contact/');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByRole('heading', { name: 'Please check the form' })).toBeVisible();
    await expect(page.locator('[data-summary]')).toBeFocused();
    await expect(page.locator('#name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#name')).toHaveAttribute('aria-describedby', /name-error/);
  });

  test('does not flag a field while the person is still typing', async ({ page }) => {
    await page.goto('en/contact/');
    await page.locator('#phone').fill('12');
    await expect(page.locator('#phone')).toHaveAttribute('aria-invalid', 'false');
    await page.locator('#phone').blur();
    await expect(page.locator('#phone')).toHaveAttribute('aria-invalid', 'true');
    await page.locator('#phone').fill('+380 67 123 45 67');
    await expect(page.locator('#phone')).toHaveAttribute('aria-invalid', 'false');
  });

  test('error summary drops problems once they are fixed', async ({ page }) => {
    await page.goto('en/contact/');
    await page.getByRole('button', { name: 'Send request' }).click();
    const items = page.locator('[data-summary-list] li');
    const before = await items.count();
    await page.getByLabel('Name').fill('Olena');
    await expect(items).toHaveCount(before - 1);
  });

  test('ignores unknown package names in the URL', async ({ page }) => {
    await page.goto('en/contact/?package=constructor');
    await expect(page.locator('[data-attached]')).toBeHidden();
    await page.goto('en/contact/?package=home');
    await expect(page.locator('[data-attached-specs]')).toHaveText('Home');
  });

  test('submits a valid request', async ({ page }) => {
    await page.goto('en/contact/');
    await page.getByLabel('Name').fill('Olena');
    await page.getByLabel('Phone').fill('+380 67 123 45 67');
    await page.getByRole('radio', { name: 'House' }).check({ force: true });
    await page.getByLabel('City').selectOption('Lviv');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you! Request received.' })).toBeVisible();
    await expect(page.locator('[data-success-text]')).toContainText('+380 67 123 45 67');
  });
});
