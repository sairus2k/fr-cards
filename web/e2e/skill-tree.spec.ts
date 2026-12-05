import { expect, test } from '@playwright/test';

const node = (
  id: string,
  title: string,
  category: string,
  depth: number,
  kind: string,
  prerequisites: string[] = [],
  isolated = false,
) => ({ id, title, category, level: 'A1', state: { kind }, prerequisites, depth, isolated });

const tree = {
  nodes: [
    node('a', 'Présent', 'Temps et modes', 0, 'closed'),
    node('b', 'Futur proche', 'Temps et modes', 1, 'available', ['a']),
    node('c', 'Futur simple', 'Temps et modes', 2, 'locked', ['b']),
    node('d', 'Subjonctif', 'Temps et modes', 3, 'above_goal', ['c']),
    node('e', 'Articles', 'Noms', 0, 'in_progress'),
    node('f', 'Accord', 'Noms', 1, 'locked', ['e']),
    node('g', 'Mots de liaison', 'Lexique', 0, 'available', [], true),
  ],
};

test('the skill tree groups aspects, shows the legend and opens an available aspect', async ({
  page,
}) => {
  await page.route('**/api/skill-tree', (r) => r.fulfill({ json: tree }));
  await page.goto('/skills');

  const legend = page.getByRole('list', { name: 'Легенда' });
  await expect(legend).toContainText('Освоен');
  await expect(legend).toContainText('Доступен');
  await expect(legend).toContainText('Закрыт или выше цели');

  const svg = page.getByRole('img', { name: 'Дерево навыков' });
  await expect(svg.locator('.band-title')).toHaveText([
    'Temps et modes',
    'Noms',
    'Отдельные навыки, без связей',
  ]);
  await expect(svg.locator('path.edge')).toHaveCount(4);
  await expect(svg.locator('rect.skill-mastered')).toHaveCount(1);
  await expect(svg.locator('rect.skill-available')).toHaveCount(3);
  await expect(svg.locator('rect.skill-locked')).toHaveCount(3);

  // Foundations sit left of what they unlock.
  const x = async (title: string) =>
    (await svg.locator('.node-title', { hasText: title }).boundingBox())?.x ?? NaN;
  expect(await x('Présent')).toBeLessThan(await x('Futur proche'));
  expect(await x('Futur proche')).toBeLessThan(await x('Futur simple'));

  await expect(page.getByRole('link', { name: 'Présent' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Futur simple' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Subjonctif' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Futur proche' })).toHaveAttribute(
    'href',
    '/exercise/b',
  );

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

  await page.getByRole('link', { name: 'Futur proche' }).click();
  await expect(page).toHaveURL(/\/exercise\/b$/);
});

test('the tree pans by dragging and zooms with the buttons and the wheel', async ({ page }) => {
  await page.route('**/api/skill-tree', (r) => r.fulfill({ json: tree }));
  await page.goto('/skills');
  const svg = page.getByRole('img', { name: 'Дерево навыков' });
  const first = svg.locator('.node-title', { hasText: 'Présent' });

  const before = (await first.boundingBox()) as { x: number; y: number; width: number };
  await page.mouse.move(100, 400);
  await page.mouse.down();
  await page.mouse.move(150, 430, { steps: 5 });
  await page.mouse.up();
  const panned = (await first.boundingBox()) as { x: number; y: number };
  expect(panned.x - before.x).toBeCloseTo(50, 0);
  expect(panned.y - before.y).toBeCloseTo(30, 0);

  await page.getByRole('button', { name: 'Приблизить' }).click();
  const zoomed = (await first.boundingBox()) as { width: number };
  expect(zoomed.width).toBeGreaterThan(before.width);

  await page.getByRole('button', { name: 'Отдалить' }).click();
  await page.getByRole('button', { name: 'Отдалить' }).click();
  const out = (await first.boundingBox()) as { width: number };
  expect(out.width).toBeLessThan(zoomed.width);

  await page.getByRole('button', { name: 'Сбросить масштаб' }).click();
  await expect(svg).toHaveAttribute('data-zoom', '0.60');
});

test('a two-finger pinch and the wheel zoom the tree', async ({ page }) => {
  await page.route('**/api/skill-tree', (r) => r.fulfill({ json: tree }));
  await page.goto('/skills');
  const svg = page.getByRole('img', { name: 'Дерево навыков' });
  const zoom = async () => Number(await svg.getAttribute('data-zoom'));
  const start = await zoom();

  await page.locator('.tree-viewport').evaluate((el) => {
    const fire = (type: string, id: number, x: number, y: number) =>
      el.dispatchEvent(
        new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true }),
      );
    fire('pointerdown', 1, 150, 300);
    fire('pointerdown', 2, 250, 300);
    fire('pointermove', 2, 350, 300);
    fire('pointerup', 1, 150, 300);
    fire('pointerup', 2, 350, 300);
  });
  const pinched = await zoom();
  expect(pinched).toBeGreaterThan(start);

  await page.locator('.tree-viewport').hover();
  await page.mouse.wheel(0, 200);
  expect(await zoom()).toBeLessThan(pinched);
});
