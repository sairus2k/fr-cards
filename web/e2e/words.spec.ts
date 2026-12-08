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

  await page.goto('/words/review');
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

const emptyQueue = {
  material: null,
  position: 0,
  total: 0,
  current: null,
  upcoming: [],
  remaining: 0,
};

const words = [
  {
    uid: 'w1',
    lemma: 'âge',
    lemma_display: "l'âge",
    pos: 'noun',
    gender: 'm',
    translation: 'возраст',
    status: 'pushed',
  },
  {
    uid: 'w2',
    lemma: 'café',
    lemma_display: 'le café',
    pos: 'noun',
    gender: 'm',
    translation: 'кофе; кафе',
    status: 'enriched',
  },
  {
    uid: 'w3',
    lemma: 'manger',
    lemma_display: 'manger',
    pos: 'verb',
    gender: null,
    translation: 'есть, кушать',
    status: 'pushed',
  },
  {
    uid: 'w4',
    lemma: 'voiture',
    lemma_display: 'la voiture',
    pos: 'noun',
    gender: 'f',
    translation: 'машина, автомобиль',
    status: 'pushed',
  },
];

// Without this the preview server would forward the request to whatever runs on :3000.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/hard-word', (r) => r.fulfill({ json: null }));
});

test('the Слова tab lists every word with a banner for the review queue', async ({ page }) => {
  await page.route('**/api/review', (r) => r.fulfill({ json: queue }));
  await page.route('**/api/words', (r) => r.fulfill({ json: words }));
  await page.goto('/topics');
  await page.getByRole('link', { name: 'Слова' }).click();
  await expect(page).toHaveURL(/\/words$/);

  await expect(page.getByText('4 слова · по алфавиту')).toBeVisible();
  const a = page.getByRole('region', { name: 'A' });
  await expect(a.getByRole('link')).toHaveText(["l'âgenom · m · в Ankiвозраст"]);
  const cafe = page.getByRole('link', { name: /le café/ });
  await expect(cafe).toContainText('nom · m');
  await expect(cafe).toContainText('кофе; кафе');
  await expect(cafe.getByText('ждёт отправки')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'M' })).toBeVisible();

  await page.getByRole('link', { name: /3 слова ждут ревью/ }).click();
  await expect(page).toHaveURL(/\/words\/review$/);
  await expect(page.getByRole('heading', { name: 'la boulangerie' })).toBeVisible();
  await page.getByRole('link', { name: '‹ Все слова' }).click();
  await expect(page).toHaveURL(/\/words$/);
});

test('the search ignores case and accents and matches the translation', async ({ page }) => {
  await page.route('**/api/review', (r) => r.fulfill({ json: emptyQueue }));
  await page.route('**/api/words', (r) => r.fulfill({ json: words }));
  await page.goto('/words');
  await expect(page.getByRole('link', { name: /ждут ревью/ })).toHaveCount(0);

  const search = page.getByRole('searchbox', { name: 'Поиск' });
  await search.fill('AGE');
  await expect(page.getByText('1 из 4')).toBeVisible();
  await expect(page.locator('mark')).toHaveText(['âge']);

  await search.fill('ма');
  await expect(page.getByText('1 из 4')).toBeVisible();
  await expect(page.locator('.word-row strong')).toHaveText(['la voiture']);
  await expect(page.locator('mark')).toHaveText(['ма']);

  await search.fill('ca');
  await expect(page.getByText('1 из 4')).toBeVisible();
  await expect(page.locator('.word-row strong')).toHaveText(['le café']);
  await expect(page.locator('mark')).toHaveText(['ca']);

  await page.getByRole('button', { name: 'Очистить' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByText('4 слова · по алфавиту')).toBeVisible();
});

test('a word shows its image, example, book and sources', async ({ page }) => {
  await page.route('**/api/review', (r) => r.fulfill({ json: emptyQueue }));
  await page.route('**/api/words', (r) => r.fulfill({ json: words }));
  await page.route('**/api/words/w4', (r) =>
    r.fulfill({
      json: {
        ...words[3],
        sentence: 'Son père gare la voiture derrière l’église.',
        book: 'Rémi et le mystère de Saint-Péray',
        sources: ['Rémi, ch. 1', 'Rémi, ch. 2'],
        media: ['word_audio', 'sentence_audio', 'image'],
      },
    }),
  );
  await page.route('**/api/words/w4/media/image', (r) =>
    r.fulfill({ status: 404, json: { error: 'Media not found' } }),
  );
  await page.goto('/words');
  await page.getByRole('link', { name: /la voiture/ }).click();

  await expect(page).toHaveURL(/\/words\/w4$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('la voiture');
  await expect(page.getByText('nom · féminin')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Прослушать слово' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Картинка карточки' })).toHaveAttribute(
    'src',
    '/api/words/w4/media/image',
  );
  const example = page.getByRole('region', { name: 'Пример' });
  await expect(example).toContainText('Son père gare la voiture');
  await expect(example.getByRole('button', { name: 'Прослушать пример' })).toBeVisible();
  await expect(page.getByText('машина, автомобиль')).toBeVisible();
  await expect(page.getByText('в Anki')).toBeVisible();
  await expect(page.getByText('Rémi et le mystère de Saint-Péray')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText(['Rémi, ch. 1', 'Rémi, ch. 2']);
  await expect(page.getByRole('link', { name: 'Слова', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.getByRole('link', { name: '‹ Все слова' }).click();
  await expect(page).toHaveURL(/\/words$/);
});

test('a word without sources shows only its book', async ({ page }) => {
  await page.route('**/api/words/w1', (r) =>
    r.fulfill({
      json: { ...words[0], sentence: null, book: 'Albert et Folio', sources: [], media: [] },
    }),
  );
  await page.goto('/words/w1');
  await expect(page.getByText('Albert et Folio')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Источники' })).toHaveCount(0);
  await expect(page.getByRole('img')).toHaveCount(0);
});

test('an empty review queue says so', async ({ page }) => {
  await page.route('**/api/review', (r) => r.fulfill({ json: emptyQueue }));
  await page.goto('/words/review');
  await expect(page.getByText('Новых слов на ревью нет')).toBeVisible();
});

test('the Слова tab shows the hard word of the week, and works without one', async ({ page }) => {
  await page.route('**/api/review', (r) => r.fulfill({ json: emptyQueue }));
  await page.route('**/api/words', (r) => r.fulfill({ json: words }));
  await page.route('**/api/hard-word', (r) =>
    r.fulfill({
      json: {
        uid: 'w4',
        lemma_display: 'la voiture',
        lapses: 6,
        hint: 'От лат. vectura. Не путать с le véhicule.',
        pushed: true,
      },
    }),
  );
  await page.goto('/words');
  const card = page.getByRole('region', { name: 'Трудное слово недели' });
  await expect(card).toContainText('la voiture — 6 ошибок в Anki');
  await expect(card).toContainText('Не путать с le véhicule.');
  await expect(card).toContainText('Подсказка добавлена на оборот карточки.');
  await expect(card.getByRole('link', { name: 'la voiture' })).toHaveAttribute('href', '/words/w4');

  await page.unroute('**/api/hard-word');
  await page.route('**/api/hard-word', (r) => r.fulfill({ json: null }));
  await page.reload();
  await expect(page.getByText('4 слова · по алфавиту')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Трудное слово недели' })).toHaveCount(0);
});
