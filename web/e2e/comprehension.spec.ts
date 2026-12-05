import { expect, test } from '@playwright/test';

const options = ['À Paris', 'À Lyon', 'À Nice'];
const question = (n: number, answered: boolean) => ({
  n,
  question: `Où habite Marie (${n}) ?`,
  options,
  given: answered ? 0 : null,
  answer: answered ? 1 : null,
  correct: answered ? false : null,
  quote: answered ? 'Marie habite à Lyon.' : null,
  page: answered ? 2 : null,
});

const base = { id: 't1', material_id: 'm1', size: 2 };

test('asks the questions, shows the right answer with its quote and ends with the result', async ({
  page,
}) => {
  const sent: unknown[] = [];
  await page.route('**/api/comprehension/tests', (r) =>
    r.fulfill({
      json: {
        ...base,
        status: 'active',
        answered: 0,
        correct: null,
        questions: [question(1, false), question(2, false)],
      },
    }),
  );
  await page.route('**/api/comprehension/tests/t1/answer', (r) => {
    sent.push(r.request().postDataJSON());
    const first = sent.length === 1;
    return r.fulfill({
      json: {
        correct: false,
        test: {
          ...base,
          status: first ? 'active' : 'done',
          answered: sent.length,
          correct: first ? null : 0,
          questions: first
            ? [question(1, true), question(2, false)]
            : [question(1, true), question(2, true)],
        },
      },
    });
  });

  await page.goto('/materials/m1/test');
  await expect(page.getByText('1 / 2')).toBeVisible();
  await page.getByRole('button', { name: 'À Paris' }).click();
  await expect(page.getByText('Неверно. Верно: À Lyon')).toBeVisible();
  await expect(page.getByText('Стр. 2: «Marie habite à Lyon.»')).toBeVisible();

  await page.getByRole('button', { name: 'Дальше' }).click();
  await expect(page.getByText('2 / 2')).toBeVisible();
  await page.getByRole('button', { name: 'À Paris' }).click();
  await page.getByRole('button', { name: 'Результат' }).click();

  await expect(page.getByText('0 из 2 верно')).toBeVisible();
  await expect(page.getByText('верно: À Lyon').first()).toBeVisible();
  expect(sent).toEqual([{ choice: 0 }, { choice: 0 }]);
});

test('a generation failure shows the error instead of an empty test', async ({ page }) => {
  await page.route('**/api/comprehension/tests', (r) =>
    r.fulfill({ status: 502, json: { error: 'Test generation failed: boom' } }),
  );
  await page.goto('/materials/m1/test');
  await expect(page.getByRole('alert')).toHaveText('Test generation failed: boom');
});
