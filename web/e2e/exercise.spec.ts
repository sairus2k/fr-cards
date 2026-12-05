import { expect, test } from '@playwright/test';

const item = (n: number) => ({
  n,
  sentence: 'Nous ___ deux enfants et un chat.',
  translation: 'У нас двое детей и кот.',
  hint: 'Глагол выбираешь сам: être или avoir.',
  words: ['enfant', 'chat'],
});

const base = {
  id: 's1',
  aspect_id: 'present.base',
  aspect_title: 'Verbes réguliers',
  level: 2,
  size: 6,
};

test('shows progress, checks an answer, accepts «Не знаю» and ends with the result', async ({
  page,
}) => {
  const sent: unknown[] = [];
  let answered = 0;
  await page.route('**/api/exercises/sessions', (r) =>
    r.fulfill({
      status: 201,
      json: { ...base, status: 'active', answered: 0, current: item(1), result: null },
    }),
  );
  await page.route('**/api/exercises/sessions/s1/answer', (r) => {
    sent.push(r.request().postDataJSON());
    answered++;
    const over = answered === 2;
    return r.fulfill({
      json: {
        correct: answered === 1,
        expected: 'avons',
        session: {
          ...base,
          status: over ? 'failed' : 'active',
          answered,
          current: over ? null : item(answered + 1),
          result: over ? { correct: 1, passed: false, aspect_level: 2 } : null,
        },
      },
    });
  });

  await page.goto('/exercise/present.base');
  await expect(page.getByText('1 / 6')).toBeVisible();
  await expect(page.getByText('Nous ___ deux enfants et un chat.')).toBeVisible();
  await expect(page.getByText('У нас двое детей и кот.')).toBeVisible();
  await expect(page.getByText('Глагол выбираешь сам')).toBeVisible();
  await expect(page.getByText('слов твоей колоды: enfant, chat')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Проверить' })).toBeDisabled();

  await page.getByLabel('Ответ').fill(' Avons ');
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByRole('status')).toHaveText(/Верно/);
  await page.getByRole('button', { name: 'Дальше' }).click();
  await expect(page.getByText('2 / 6')).toBeVisible();

  await page.getByRole('button', { name: 'Не знаю' }).click();
  await expect(page.getByRole('status')).toHaveText(/Неверно. Верно: avons/);
  await page.getByRole('button', { name: 'Результат' }).click();
  await expect(page.getByText('1 из 6 верно')).toBeVisible();
  await expect(page.getByText('Уровень остаётся 2.')).toBeVisible();
  expect(sent).toEqual([{ answer: ' Avons ' }, { answer: null }]);
});

test('a generation failure shows the error, not an empty session', async ({ page }) => {
  await page.route('**/api/exercises/sessions', (r) =>
    r.fulfill({ status: 502, json: { error: 'Не удалось составить задания: boom' } }),
  );
  await page.goto('/exercise/present.base');
  await expect(page.getByRole('alert')).toHaveText('Не удалось составить задания: boom');
  await expect(page.getByRole('button', { name: 'Проверить' })).toHaveCount(0);
});

const over = (correct: number, passed: boolean) => ({
  ...base,
  status: passed ? 'passed' : 'failed',
  answered: 6,
  current: null,
  result: { correct, passed, aspect_level: 2 },
});

test('explains the mistakes grouped by cause and starts a new test', async ({ page }) => {
  let starts = 0;
  await page.route('**/api/exercises/sessions', (r) => {
    starts++;
    return r.fulfill({
      status: 201,
      json:
        starts === 1
          ? over(3, false)
          : { ...base, status: 'active', answered: 0, current: item(1), result: null },
    });
  });
  await page.route('**/api/exercises/sessions/s1/explanation', (r) =>
    r.fulfill({
      json: {
        causes: [
          {
            title: 'Avoir там, где по-русски «быть»',
            explanation: 'Возраст и голод берут avoir.',
            examples: ["J'ai faim. — Я голоден."],
            mistakes: [
              { n: 1, sentence: 'Nous ___ deux enfants.', given: 'sommes', expected: 'avons' },
              { n: 3, sentence: "J'___ faim.", given: null, expected: 'ai' },
            ],
          },
          {
            title: 'Форма для vous',
            explanation: 'С vous глагол на -ez.',
            examples: ['Vous avez une maison.'],
            mistakes: [{ n: 2, sentence: 'Vous ___ une maison.', given: 'ont', expected: 'avez' }],
          },
        ],
      },
    }),
  );

  await page.goto('/exercise/present.base');
  await expect(page.getByText('3 из 6 верно')).toBeVisible();
  await expect(page.getByText('Три ошибки сводятся к двум причинам.')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Avoir там, где по-русски «быть» — 2 ошибки' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Форма для vous — 1 ошибка' })).toBeVisible();
  await expect(page.getByText('Твой ответ: sommes · Верно: avons')).toBeVisible();
  await expect(page.getByText('Возраст и голод берут avoir.')).toBeVisible();
  await expect(page.getByText("J'ai faim. — Я голоден.")).toBeVisible();
  await expect(
    page.getByText('Уровень остаётся 2. Правила те же, предложения новые.'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Новый тест' }).click();
  await expect(page.getByText('1 / 6')).toBeVisible();
  expect(starts).toBe(2);
});

test('a session without mistakes skips the causes', async ({ page }) => {
  await page.route('**/api/exercises/sessions', (r) =>
    r.fulfill({ status: 201, json: over(6, true) }),
  );
  await page.route('**/api/exercises/sessions/s1/explanation', (r) =>
    r.fulfill({ json: { causes: [] } }),
  );
  await page.goto('/exercise/present.base');
  await expect(page.getByText('6 из 6 верно')).toBeVisible();
  await expect(page.getByText('Уровень пройден, теперь уровень 2.')).toBeVisible();
  await expect(page.getByText('сводятся')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
  await page.getByRole('link', { name: 'Позже' }).click();
  await expect(page).toHaveURL(/\/topics$/);
});
