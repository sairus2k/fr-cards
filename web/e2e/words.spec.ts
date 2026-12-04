import { expect, test } from '@playwright/test';

const card = {
  uid: 'u1',
  lemma_display: 'la boulangerie',
  pos: 'noun',
  gender: 'f',
  sentence: 'J’achète du pain à la boulangerie.',
  page: 2,
  translation: 'булочная',
  deck: 'Français::Édito A1',
  existing: false,
};

const queue = {
  material: { id: 'm1', source: 'Édito A1 · Unité 4' },
  position: 3,
  total: 14,
  current: card,
  upcoming: [
    { uid: 'u2', lemma_display: 'traverser', pos: 'verb', existing: false },
    { uid: 'u3', lemma_display: 'la rue', pos: 'noun', existing: true },
  ],
  remaining: 2,
};

test('shows the current card with the queue and acts on it', async ({ page }) => {
  const calls: string[] = [];
  await page.route('**/api/review', (r) => r.fulfill({ json: queue }));
  await page.route('**/api/review/m1/**', (r) => {
    calls.push(`${r.request().method()} ${new URL(r.request().url()).pathname}`);
    const body = r.request().postDataJSON();
    if (r.request().method() === 'PATCH') {
      return r.fulfill({ json: { ...queue, current: { ...card, ...body } } });
    }
    return r.fulfill({
      json: { ...queue, position: 4, current: { ...card, uid: 'u2', lemma_display: 'traverser' } },
    });
  });

  await page.goto('/words');
  await expect(page.getByText('Édito A1 · Unité 4 · 3 / 14')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'la boulangerie' })).toBeVisible();
  await expect(page.getByText('nom · féminin')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Прослушать' })).toBeVisible();
  await expect(page.getByText('J’achète du pain à la boulangerie.')).toBeVisible();
  await expect(page.getByText('Пример из текста, фото 2')).toBeVisible();
  await expect(page.getByText('булочная')).toBeVisible();
  await expect(page.getByText('сгенерируется после принятия')).toBeVisible();
  await expect(page.getByText('Français · Édito A1')).toBeVisible();
  await expect(page.getByText('traverser — verbe · новое')).toBeVisible();
  await expect(page.getByText('la rue — nom · уже в базе · + источник')).toBeVisible();

  await page.getByRole('button', { name: 'Править' }).click();
  await page.getByLabel('Перевод').fill('пекарня');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('пекарня')).toBeVisible();

  await page.getByRole('button', { name: 'Принять', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'traverser' })).toBeVisible();
  await expect(page.getByText('Édito A1 · Unité 4 · 4 / 14')).toBeVisible();

  await page.getByRole('button', { name: 'Пропустить' }).click();
  await page.getByRole('button', { name: 'Принять все оставшиеся (3)' }).click();
  expect(calls).toEqual([
    'PATCH /api/review/m1/u1',
    'POST /api/review/m1/u1/accept',
    'POST /api/review/m1/u2/skip',
    'POST /api/review/m1/accept-all',
  ]);
});

test('the Слова tab opens the queue and an empty queue says so', async ({ page }) => {
  await page.route('**/api/review', (r) =>
    r.fulfill({
      json: { material: null, position: 0, total: 0, current: null, upcoming: [], remaining: 0 },
    }),
  );
  await page.goto('/topics');
  await page.getByRole('link', { name: 'Слова' }).click();
  await expect(page).toHaveURL(/\/words$/);
  await expect(page.getByText('Новых слов на ревью нет')).toBeVisible();
});
