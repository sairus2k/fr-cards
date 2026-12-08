import { expect, test } from '@playwright/test';

const aspect = (id: string, title: string, level: string, state: object) => ({
  id,
  title,
  level,
  state,
});

const overview = {
  book: { title: 'Édito A1', unit_label: 'Unité 4' },
  goal: {
    exam: 'DELF A2',
    level: 'A2',
    target_date: '2027-06-30',
    closed: 23,
    total: 60,
    neededPerWeek: 2,
    schedule: 'on_track',
  },
  recheck: {
    aspect_id: 'articles',
    topic: 'Articles',
    closed_at: Date.now() - 7 * 86_400_000,
    tasks: 5,
  },
  topics: [
    {
      title: 'Être et avoir',
      status: 'in_progress',
      status_label: 'В работе',
      closed: 1,
      total: 4,
      levels: 'A1–B1',
      sources: 'Édito A1 · Unité 3, Unité 4',
      opens_in: null,
      aspects: [
        aspect('ea.1', 'Présent', 'A1', { kind: 'closed' }),
        aspect('ea.2', 'Accords', 'A2', { kind: 'in_progress', level: 2 }),
        aspect('ea.3', 'Emplois', 'A2', { kind: 'available' }),
        aspect('ea.4', 'Rares', 'B1', { kind: 'above_goal' }),
      ],
    },
    {
      title: 'Articles',
      status: 'closed',
      status_label: 'Закрыта',
      closed: 2,
      total: 2,
      levels: 'A1',
      sources: null,
      opens_in: null,
      aspects: [],
    },
    {
      title: 'Imparfait',
      status: 'later',
      status_label: 'Позже',
      closed: 0,
      total: 1,
      levels: 'A2',
      sources: null,
      opens_in: 'Unité 6',
      aspects: [],
    },
  ],
};

test('the topics screen shows the goal, the recheck banner and topics at 390×844', async ({
  page,
}) => {
  await page.route('**/api/topics', (r) => r.fulfill({ json: overview }));
  await page.goto('/topics');

  await expect(page.getByRole('link', { name: 'Édito A1 · Unité 4' })).toHaveAttribute(
    'href',
    '/book',
  );
  await expect(page.getByText('Цель — DELF A2 · до 30 июня 2027 г.')).toBeVisible();
  await expect(page.getByText('По графику')).toBeVisible();
  await expect(page.getByText('Закрыто 23 аспекта из 60 — нужно 2 в неделю')).toBeVisible();

  const banner = page.getByRole('link', { name: /Повторная проверка/ });
  await expect(banner).toHaveText(
    'Повторная проверка: Articles — закрыта неделю назад · 5 новых заданий',
  );
  await expect(banner).toHaveAttribute('href', '/exercise/articles');

  const topic = page.getByRole('region', { name: 'Être et avoir' });
  await expect(topic).toContainText('Présent A1 · закрыт');
  await expect(topic).toContainText('Accords A2 · уровень 2 из 3');
  await expect(topic).toContainText('Emplois A2 · открыт');
  await expect(topic).toContainText('Rares B1 · выше цели');
  await expect(topic).toContainText('Источники: Édito A1 · Unité 3, Unité 4');
  await expect(topic.getByRole('link', { name: 'Accords' })).toHaveAttribute(
    'href',
    '/exercise/ea.2',
  );
  await expect(topic.getByRole('link', { name: 'Emplois' })).toHaveAttribute(
    'href',
    '/exercise/ea.3',
  );
  await expect(topic.getByRole('link', { name: 'Présent' })).toHaveCount(0);
  await expect(topic.getByRole('link', { name: 'Rares' })).toHaveCount(0);

  await expect(page.getByText('2 из 2 аспектов · A1 · Закрыта')).toBeVisible();
  await expect(page.getByText('Откроется с Unité 6 · Позже')).toBeVisible();

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});

test('without a recheck there is no banner, and without a goal the screen says so', async ({
  page,
}) => {
  await page.route('**/api/topics', (r) =>
    r.fulfill({ json: { ...overview, recheck: null, goal: null, book: null, topics: [] } }),
  );
  await page.goto('/topics');
  await expect(page.getByText('Цель не задана')).toBeVisible();
  await expect(page.getByText('Повторная проверка')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link', { name: 'Книга' })).toHaveAttribute(
    'href',
    '/book',
  );
});

test('without topics the screen links to the table of contents upload', async ({ page }) => {
  await page.route('**/api/topics', (r) =>
    r.fulfill({ json: { book: null, goal: null, recheck: null, topics: [] } }),
  );
  await page.goto('/topics');
  await expect(page.getByRole('link', { name: 'Загрузить оглавление' })).toHaveAttribute(
    'href',
    '/book/new',
  );
});

test('a goal is set from the topics screen, then changed, and a rejected one shows why', async ({
  page,
}) => {
  let goal: typeof overview.goal | null = null;
  const puts: unknown[] = [];
  await page.route('**/api/topics', (r) => r.fulfill({ json: { ...overview, goal } }));
  await page.route('**/api/goal', (r) => {
    const body = r.request().postDataJSON();
    puts.push(body);
    if (body.exam === 'nope') return r.fulfill({ status: 422, json: { error: 'Invalid goal' } });
    const exam = body.exam.trim() || `DELF ${body.level}`;
    goal = { ...overview.goal, level: body.level, exam, target_date: body.target_date };
    return r.fulfill({ json: { level: body.level, exam, target_date: body.target_date } });
  });

  await page.goto('/topics');
  const form = page.getByRole('form', { name: 'Цель' });
  await expect(form).toContainText('Цель не задана');
  await form.getByLabel('Уровень').selectOption('A2');
  await form.getByLabel('Дата').fill('2027-06-30');
  await form.getByRole('button', { name: 'Сохранить цель' }).click();
  await expect(page.getByRole('region', { name: 'Цель' })).toContainText(
    'Цель — DELF A2 · до 30 июня 2027',
  );
  expect(puts[0]).toEqual({ level: 'A2', target_date: '2027-06-30', exam: '' });

  await page.getByRole('button', { name: 'Изменить цель' }).click();
  await expect(form.getByLabel('Уровень')).toHaveValue('A2');
  await expect(form.getByLabel('Дата')).toHaveValue('2027-06-30');
  await expect(form.getByLabel('Экзамен')).toHaveValue('DELF A2');
  await form.getByLabel('Экзамен').fill('nope');
  await form.getByRole('button', { name: 'Сохранить цель' }).click();
  await expect(form.getByRole('alert')).toHaveText('Invalid goal');

  await form.getByLabel('Уровень').selectOption('B1');
  await form.getByLabel('Дата').fill('2028-01-15');
  await form.getByLabel('Экзамен').fill('TCF');
  await form.getByRole('button', { name: 'Сохранить цель' }).click();
  await expect(page.getByRole('region', { name: 'Цель' })).toContainText('Цель — TCF · до');
  await expect(form).toBeHidden();
  expect(puts.at(-1)).toEqual({ level: 'B1', target_date: '2028-01-15', exam: 'TCF' });

  await page.getByRole('button', { name: 'Изменить цель' }).click();
  await page.getByRole('button', { name: 'Отмена' }).click();
  await expect(form).toBeHidden();
});
