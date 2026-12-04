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
