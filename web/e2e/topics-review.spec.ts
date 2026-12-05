import { expect, test } from '@playwright/test';

const aspect = (topic: string, title: string, level: string, closed = false) => ({
  id: `${topic}.${title}`,
  topic,
  title,
  level,
  closed,
});

const review = {
  material: { id: 'm1', source: 'Édito A1 · Unité 4' },
  items: [
    {
      id: 1,
      group: 'new_topic',
      aspect: aspect('Négation', 'Ne… pas / jamais', 'A1'),
      phrase: null,
      quote: 'Je ne mange pas de viande.',
      page: 59,
    },
    {
      id: 2,
      group: 'new_aspect',
      aspect: aspect('Articles', 'Partitifs', 'A1'),
      phrase: null,
      quote: 'Du pain, s’il vous plaît.',
      page: 58,
    },
    {
      id: 3,
      group: 'known',
      aspect: aspect('Présent', 'Verbes réguliers', 'A1', true),
      phrase: null,
      quote: 'Nous habitons ici.',
      page: null,
    },
    {
      id: 4,
      group: 'above_goal',
      aspect: aspect('Passé composé', 'Accord avec COD', 'B1'),
      phrase: null,
      quote: 'Les photos que j’ai prises.',
      page: 60,
    },
    {
      id: 5,
      group: 'not_in_catalog',
      aspect: null,
      phrase: 'Nombres ordinaux (premier, deuxième…)',
      quote: 'La deuxième rue.',
      page: 59,
    },
  ],
};

test('shows the five groups, applies only the checked items and counts them', async ({ page }) => {
  let applied: unknown = null;
  await page.route('**/api/grammar-review?*', (r) => r.fulfill({ json: review }));
  await page.route('**/api/grammar-review/m1/apply', (r) => {
    applied = r.request().postDataJSON();
    return r.fulfill({ json: { material: review.material, items: [] } });
  });
  await page.route('**/api/topics', (r) =>
    r.fulfill({ json: { book: null, goal: null, recheck: null, topics: [] } }),
  );

  await page.goto('/topics/review?material=m1');
  await expect(page.getByText('Новая тема · A1 — Négation · Ne… pas / jamais')).toBeVisible();
  await expect(page.getByText('стр. 59: „Je ne mange pas de viande.“')).toBeVisible();
  await expect(page.getByText('Новый аспект · A1 — Articles · Partitifs')).toBeVisible();
  await expect(page.getByText('Тема уже открыта, добавится аспект')).toBeVisible();
  await expect(page.getByText('Уже есть · + источник — Présent · Verbes réguliers')).toBeVisible();
  await expect(page.getByText('Аспект закрыт, статус не меняется')).toBeVisible();
  await expect(page.getByText('Выше цели · B1 — Passé composé · Accord avec COD')).toBeVisible();
  await expect(page.getByText('Отложен: откроется, если поднять цель')).toBeVisible();
  await expect(page.getByText('Нет в каталоге — Nombres ordinaux')).toBeVisible();

  const boxes = page.getByRole('checkbox');
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(boxes.nth(2)).toBeChecked();
  await expect(boxes.nth(3)).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Применить 3 изменения' })).toBeVisible();

  await boxes.nth(3).check();
  await expect(page.getByRole('button', { name: 'Применить 4 изменения' })).toBeVisible();
  await boxes.nth(3).uncheck();
  await boxes.nth(1).uncheck();
  await page.getByRole('button', { name: 'Новая тема', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Применить 3 изменения' })).toBeVisible();

  await page.getByRole('button', { name: 'Применить 3 изменения' }).click();
  await expect(page).toHaveURL(/\/topics$/);
  expect(applied).toEqual({
    items: [{ id: 1 }, { id: 3 }, { id: 5, action: 'topic' }],
  });
});

test('says so when nothing waits for review', async ({ page }) => {
  await page.route('**/api/grammar-review', (r) =>
    r.fulfill({ json: { material: null, items: [] } }),
  );
  await page.goto('/topics/review');
  await expect(page.getByText('Новых тем на ревью нет')).toBeVisible();
});
