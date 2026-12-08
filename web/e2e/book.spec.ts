import { expect, test } from '@playwright/test';

const unit = (n: number, over: object = {}) => ({
  n,
  label: `Unité ${n}`,
  title: null,
  state: 'future',
  aspects: [],
  unmatched: [],
  ...over,
});

const book = {
  id: 'b1',
  title: 'Édito A1',
  current_unit: 4,
  later: [{ aspect_id: 'futur.simple', unit_n: 5, unit_label: 'Unité 5' }],
  units: [
    unit(1, { title: 'Bonjour !', state: 'past', unclosed: 0 }),
    unit(2, { state: 'past', unclosed: 0 }),
    unit(3, { title: 'Mon quotidien', state: 'past', unclosed: 2 }),
    unit(4, {
      title: 'Ma ville',
      state: 'current',
      pending: {
        words: 14,
        grammar_topics: 5,
        grammar_material: 'm7',
        tests: 2,
        test_material: 'm8',
      },
    }),
    unit(5, {
      title: 'Mes goûts',
      aspects: [{ id: 'futur.simple', title: 'Futur simple' }],
      unmatched: ['quantité'],
    }),
  ],
};

test('the book screen shows past, current and future units and moves the cursor', async ({
  page,
}) => {
  let advanced = false;
  await page.route('**/api/books/current', (r) => r.fulfill({ json: book }));
  await page.route('**/api/books/b1/advance', (r) => {
    advanced = true;
    return r.fulfill({ json: { ...book, current_unit: 5 } });
  });

  await page.goto('/book');
  await expect(page.getByText('4 / 5')).toBeVisible();
  await expect(page.getByText('Unité 1 · Bonjour !')).toBeVisible();
  await expect(page.getByText('— пройден').first()).toBeVisible();
  await expect(page.getByText('— 2 аспекта не закрыты')).toBeVisible();
  await expect(page.getByText('Unité 4 · Ma ville')).toBeVisible();
  await expect(page.getByText('— Я здесь')).toBeVisible();
  await expect(page.getByRole('link', { name: '14 ждут ревью' })).toHaveAttribute(
    'href',
    '/words/review',
  );
  await expect(page.getByRole('link', { name: '5 находок грамматики ждут ревью' })).toHaveAttribute(
    'href',
    '/topics/review?material=m7',
  );
  await expect(page.getByRole('link', { name: '2 теста на понимание' })).toHaveAttribute(
    'href',
    '/materials/m8/test',
  );
  await expect(page.getByText('План: Futur simple · откроется здесь')).toBeVisible();
  await expect(page.getByText('Нет в каталоге: quantité')).toBeVisible();

  await page.getByRole('button', { name: 'Перейти к Unité 5' }).click();
  await expect(page.getByText('5 / 5')).toBeVisible();
  expect(advanced).toBe(true);
  await expect(page.getByRole('button', { name: /Перейти к/ })).toHaveCount(0);
});

test('without a book the screen offers to import one, and unmatched grammar is reported', async ({
  page,
}) => {
  await page.route('**/api/books/current', (r) =>
    r.fulfill({ status: 404, json: { error: 'No book yet' } }),
  );
  let posted = '';
  await page.route('**/api/books', (r) => {
    posted = r.request().postData() ?? '';
    return r.fulfill({
      status: 201,
      json: { ...book, units: [unit(1, { state: 'current', unmatched: ['les onomatopées'] })] },
    });
  });

  await page.goto('/book');
  await page.getByRole('link', { name: 'Загрузить оглавление' }).click();
  await expect(page).toHaveURL('/book/new');
  await page.getByLabel('Название').fill('Édito A1');
  await page.getByLabel('Оглавление').fill('1 Bonjour');
  await page.getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByRole('list', { name: 'Нет в каталоге' })).toContainText(
    'Unité 1: les onomatopées',
  );
  expect(JSON.parse(posted)).toEqual({ title: 'Édito A1', text: '1 Bonjour' });
});

test('the import says what is missing, and that the contents are being read', async ({ page }) => {
  let release = () => {};
  let posts = 0;
  await page.route(
    '**/api/books',
    (r) =>
      new Promise<void>((done) => {
        posts++;
        release = () => {
          void r.fulfill({ status: 201, json: { ...book, units: [unit(1)] } });
          done();
        };
      }),
  );

  await page.goto('/book/new');
  const submit = page.getByRole('button', { name: 'Загрузить' });
  await page
    .getByLabel('Файл оглавления')
    .setInputFiles({ name: 'toc.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1]) });
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Укажи название учебника.');
  await expect(page.getByLabel('Название')).toBeFocused();
  expect(posts).toBe(0);

  await page.getByLabel('Название').fill('Édito A1');
  await submit.click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Читаю оглавление, это может занять минуту…');
  await expect(page.getByRole('button', { name: 'Читаю оглавление…' })).toBeDisabled();
  release();
  await expect(page.getByRole('heading', { name: 'Учебник загружен' })).toBeVisible();
  expect(posts).toBe(1);
});

test('the import asks for the contents when there is neither text nor a photo', async ({
  page,
}) => {
  await page.goto('/book/new');
  await page.getByLabel('Название').fill('Édito A1');
  await page.getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByRole('alert')).toHaveText('Добавь фото оглавления или вставь его текст.');
});

test('the cursor goes back to an earlier unit, or ahead to any later one', async ({ page }) => {
  const moves: unknown[] = [];
  await page.route('**/api/books/current', (r) => r.fulfill({ json: book }));
  await page.route('**/api/books/b1/cursor', (r) => {
    const { unit: n } = r.request().postDataJSON();
    moves.push(n);
    const units = book.units.map((u) => ({
      ...u,
      state: u.n < n ? 'past' : u.n === n ? 'current' : 'future',
    }));
    return r.fulfill({ json: { ...book, current_unit: n, units } });
  });

  await page.goto('/book');
  // The current unit has no button of its own.
  await expect(page.getByRole('button', { name: 'Unité 4: я здесь' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Unité 2: я здесь' }).click();
  await expect(page.getByText('2 / 5')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Unité 2' })).toContainText(
    '— Я здесь',
  );
  await page.getByRole('button', { name: 'Unité 5: я здесь' }).click();
  await expect(page.getByText('5 / 5')).toBeVisible();
  expect(moves).toEqual([2, 5]);
});
