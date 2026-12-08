import { expect, type Page, test } from '@playwright/test';

const TABS = [
  { label: 'Темы', path: '/topics', heading: 'Грамматика' },
  { label: 'Книга', path: '/book', heading: 'Книга' },
  { label: 'Материалы', path: '/materials', heading: 'Материалы' },
  { label: 'Слова', path: '/words', heading: 'Слова' },
];

async function expectFitsViewport(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  const nav = await page.getByRole('navigation', { name: 'Разделы' }).boundingBox();
  expect(nav).not.toBeNull();
  expect(nav!.x).toBe(0);
  expect(nav!.width).toBe(innerWidth);
  expect(nav!.y + nav!.height).toBeLessThanOrEqual(844);
}

test('the root opens the topics tab', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/topics');
  await expect(page.getByRole('link', { name: 'Темы' })).toHaveAttribute('aria-current', 'page');
});

test('the bottom navigation switches between the four routes and fits 390×844', async ({
  page,
}) => {
  // Scoped to the bar: the topics screen has its own «Книга» link.
  const nav = page.getByRole('navigation', { name: 'Разделы' });
  await page.goto('/topics');
  for (const tab of [...TABS.slice(1), TABS[0]!]) {
    await nav.getByRole('link', { name: tab.label }).click();
    await expect(page).toHaveURL(tab.path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(tab.heading);
    await expect(nav.getByRole('link', { name: tab.label })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expectFitsViewport(page);
  }
});

test('a deep link loads its route', async ({ page }) => {
  await page.goto('/words');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Слова');
});

test('the app is installable: manifest, icons and an active service worker', async ({
  page,
  request,
}) => {
  await page.goto('/topics');

  const link = page.locator('link[rel="manifest"]');
  await expect(link).toHaveAttribute('crossorigin', 'use-credentials');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/icons/apple-touch-icon.png',
  );

  const manifestRes = await request.get((await link.getAttribute('href'))!);
  expect(manifestRes.ok()).toBe(true);
  const manifest = await manifestRes.json();
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/', scope: '/' });
  const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const src of [
    ...manifest.icons.map((icon: { src: string }) => icon.src),
    '/icons/apple-touch-icon.png',
  ]) {
    const res = await request.get(src);
    expect(res.headers()['content-type']).toBe('image/png');
  }

  const active = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active?.scriptURL;
  });
  expect(active).toMatch(/\/sw\.js$/);
});

// Without it a phone browser waits about 300 ms after each tap for a possible double-tap zoom.
test('taps are not delayed by double-tap zoom', async ({ page }) => {
  await page.goto('/topics');
  const touchAction = await page.evaluate(
    () => getComputedStyle(document.documentElement).touchAction,
  );
  expect(touchAction).toBe('manipulation');
});
