import { expect, test } from '@playwright/test';

const material = {
  id: 'm1',
  kind: 'photo',
  source: 'Édito A1 · Unité 4, p. 58–59',
  status: 'draft',
  new_words: null,
  existing_words: null,
  options: { cards: true, test: true, grammar: false },
  pages: [],
};

// The process endpoint streams one JSON event per line when the client asks for ndjson.
const ndjson = (...events: object[]) => ({
  contentType: 'application/x-ndjson',
  body: events.map((e) => `${JSON.stringify(e)}\n`).join(''),
});

test('photo pages show their status, a failed page is retried alone, then the material is processed', async ({
  page,
}) => {
  const calls: string[] = [];
  let attempts = 0;
  await page.route('**/api/materials/defaults', (r) =>
    r.fulfill({ json: { source: 'Édito A1 · Unité 4, p. 58–59' } }),
  );
  await page.route('**/api/materials', (r) => {
    calls.push(`${r.request().method()} /materials ${r.request().postData()}`);
    return r.fulfill({ status: 201, json: material });
  });
  await page.route('**/api/materials/m1/pages', (r) => {
    attempts++;
    calls.push('upload');
    return r.fulfill({
      status: 201,
      json:
        attempts === 2
          ? {
              n: 2,
              status: 'failed',
              text: null,
              error: 'recognition failed',
              file: 'image',
              pages: 1,
            }
          : { n: attempts, status: 'recognized', text: 'x', error: null, file: 'image', pages: 1 },
    });
  });
  await page.route('**/api/materials/m1/pages/2/retry', (r) => {
    calls.push('retry 2');
    return r.fulfill({
      json: { n: 2, status: 'recognized', text: 'x', error: null, file: 'image', pages: 1 },
    });
  });
  await page.route('**/api/materials/m1', (r) => r.fulfill({ json: material }));
  await page.route('**/api/materials/m1/process', (r) =>
    r.fulfill(
      ndjson({ done: { ...material, status: 'processed', new_words: 14, existing_words: 9 } }),
    ),
  );

  await page.goto('/materials/new');
  await expect(page.getByLabel('Источник')).toHaveValue('Édito A1 · Unité 4, p. 58–59');
  await expect(page.getByLabel('Карточки для новых слов')).toBeChecked();
  await expect(page.getByLabel('Тест на понимание')).toBeChecked();
  await expect(page.getByLabel('Грамматика из материала')).not.toBeChecked();

  await page.getByRole('button', { name: 'Фото' }).click();
  const file = { name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) };
  await page.getByLabel('Файл страницы').setInputFiles(file);
  await expect(page.getByText('Файл 1 · фото · распознан')).toBeVisible();
  await page.getByLabel('Файл страницы').setInputFiles(file);
  await expect(page.getByText('Файл 2 · фото · не распознан')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('recognition failed');
  await expect(page.getByRole('button', { name: 'Обработать 2 страницы' })).toBeDisabled();

  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByText('Файл 2 · фото · распознан')).toBeVisible();
  expect(calls.filter((c) => c === 'upload')).toHaveLength(2);

  await page.getByRole('button', { name: 'Обработать 2 страницы' }).click();
  await expect(page.getByText('14 новых слов · 9 уже в базе, дублей нет')).toBeVisible();
  expect(calls[0]).toContain('"kind":"photo"');
});

test('without a source the first page file name becomes the source', async ({ page }) => {
  let created = '';
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: '' } }));
  await page.route('**/api/materials', (r) => {
    created = r.request().postData() ?? '';
    const { source } = JSON.parse(created);
    return r.fulfill({ status: 201, json: { ...material, source } });
  });
  await page.route('**/api/materials/m1/pages', (r) =>
    r.fulfill({
      status: 201,
      json: { n: 1, status: 'recognized', text: 'x', error: null, file: 'image', pages: 1 },
    }),
  );

  await page.goto('/materials/new');
  await page.getByRole('button', { name: 'Фото' }).click();
  await expect(page.getByRole('button', { name: 'Добавить страницу' })).toBeEnabled();

  await page.getByLabel('Файл страницы').setInputFiles({
    name: 'unite-4.p58.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from([1, 2, 3]),
  });
  await expect(page.getByText('Файл 1 · фото · распознан')).toBeVisible();
  expect(JSON.parse(created).source).toBe('unite-4.p58');
  await expect(page.getByLabel('Источник')).toHaveValue('unite-4.p58');
  await expect(page.getByRole('button', { name: 'Обработать 1 страницу' })).toBeEnabled();
});

test('after the first page the source and options stay editable and are saved before processing', async ({
  page,
}) => {
  const calls: string[] = [];
  let patched: unknown = null;
  await page.route('**/api/materials/defaults', (r) =>
    r.fulfill({ json: { source: 'Édito A1 · Unité 1' } }),
  );
  await page.route('**/api/materials', (r) => r.fulfill({ status: 201, json: material }));
  await page.route('**/api/materials/m1/pages', (r) =>
    r.fulfill({
      status: 201,
      json: { n: 1, status: 'recognized', text: 'x', error: null, file: 'image', pages: 1 },
    }),
  );
  await page.route('**/api/materials/m1', (r) => {
    calls.push(r.request().method());
    patched = r.request().postDataJSON();
    return r.fulfill({ json: material });
  });
  await page.route('**/api/materials/m1/process', (r) => {
    calls.push('process');
    return r.fulfill(
      ndjson({ done: { ...material, status: 'processed', new_words: 5, existing_words: 0 } }),
    );
  });

  await page.goto('/materials/new');
  await page.getByRole('button', { name: 'Фото' }).click();
  await page
    .getByLabel('Файл страницы')
    .setInputFiles({ name: 'p17.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1]) });
  await expect(page.getByText('Файл 1 · фото · распознан')).toBeVisible();

  await expect(page.getByLabel('Источник')).toBeEditable();
  await expect(page.getByLabel('Грамматика из материала')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Текст' })).toBeDisabled();
  await page.getByLabel('Источник').fill('Édito A1 · Unité 1, p. 17');
  await page.getByLabel('Тест на понимание').uncheck();
  await page.getByLabel('Грамматика из материала').check();
  await page.getByRole('button', { name: 'Обработать 1 страницу' }).click();

  await expect(page.getByText('5 новых слов')).toBeVisible();
  expect(calls).toEqual(['PATCH', 'process']);
  expect(patched).toEqual({
    source: 'Édito A1 · Unité 1, p. 17',
    options: { cards: true, test: false, grammar: true },
  });
});

test('page uploads say which file of how many is being sent', async ({ page }) => {
  const held: (() => void)[] = [];
  // The status line appears as soon as the upload starts, which can be before the route
  // catches the request: wait for it, or the release lands on nothing.
  const release = async () => {
    await expect.poll(() => held.length).toBeGreaterThan(0);
    held.shift()!();
  };
  let n = 0;
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: 'Blog' } }));
  await page.route('**/api/materials', (r) => r.fulfill({ status: 201, json: material }));
  await page.route(
    '**/api/materials/m1/pages',
    (r) =>
      new Promise<void>((done) => {
        const page = {
          n: ++n,
          status: 'recognized',
          text: 'x',
          error: null,
          file: 'image',
          pages: 1,
        };
        held.push(() => {
          void r.fulfill({ status: 201, json: page });
          done();
        });
      }),
  );

  await page.goto('/materials/new');
  await page.getByRole('button', { name: 'Фото' }).click();
  const file = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from([1, 2]) });
  await page.getByLabel('Файл страницы').setInputFiles([file('a.jpg'), file('b.jpg')]);

  const status = page.getByRole('status');
  // A routed request never reports its body as sent, so the switch to «распознаю текст…»
  // is checked against a real server instead.
  await expect(status).toHaveText(/^Файл 1 из 2 · загрузка \d+ %$/);
  await release();
  await expect(status).toHaveText(/^Файл 2 из 2 · /);
  await release();
  await expect(page.getByText('Файл 2 · фото · распознан')).toBeVisible();
  await expect(status).toBeHidden();
});

test('processing lists the checked steps and marks each one as the server reports it', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: 'Blog' } }));
  await page.route('**/api/materials', (r) => {
    calls.push('create');
    return r.fulfill({ status: 201, json: { ...material, id: 't1', kind: 'text' } });
  });
  await page.route('**/api/materials/t1', (r) => {
    calls.push(`update ${r.request().postDataJSON().text}`);
    return r.fulfill({ json: { ...material, id: 't1', kind: 'text' } });
  });
  // A fulfilled route sends its whole body at once, so the stream is stubbed in the page
  // and the test releases its lines one by one.
  await page.addInitScript(() => {
    const w = window as unknown as { push: (line: string | null) => void; calls: number };
    const realFetch = window.fetch;
    w.calls = 0;
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/process')) return realFetch(input, init);
      w.calls++;
      const body = new ReadableStream({
        start(c) {
          w.push = (line) =>
            line === null ? c.close() : c.enqueue(new TextEncoder().encode(line));
        },
      });
      return Promise.resolve(
        new Response(body, { headers: { 'content-type': 'application/x-ndjson' } }),
      );
    };
  });
  const push = (event: object) =>
    page.evaluate(
      (line) => (window as unknown as { push: (l: string) => void }).push(line),
      `${JSON.stringify(event)}\n`,
    );

  await page.goto('/materials/new');
  await page.getByLabel('Текст', { exact: true }).fill('Je vais à la boulangerie.');
  await page.getByLabel('Грамматика из материала').check();
  await page.getByRole('button', { name: 'Обработать' }).click();
  await page.waitForFunction(() => (window as unknown as { calls: number }).calls === 1);

  const steps = page.getByRole('status').getByRole('listitem');
  await expect(steps).toHaveText(['Грамматика · ждёт', 'Слова · ждёт']);
  await push({ stage: 'grammar' });
  await expect(steps).toHaveText(['Грамматика · идёт…', 'Слова · ждёт']);
  await push({ stage: 'words' });
  await expect(steps).toHaveText(['Грамматика · готово', 'Слова · идёт…']);
  await push({ error: 'Word extraction failed: quota' });
  await expect(page.getByRole('alert')).toHaveText('Word extraction failed: quota');
  await expect(page.getByRole('status')).toBeHidden();

  await page.getByRole('button', { name: 'Обработать' }).click();
  await page.waitForFunction(() => (window as unknown as { calls: number }).calls === 2);
  await push({ stage: 'grammar' });
  await push({ stage: 'words' });
  await push({
    done: { ...material, id: 't1', status: 'processed', new_words: 4, existing_words: 1 },
  });
  await expect(page.getByText('4 новых слов · 1 уже в базе, дублей нет')).toBeVisible();
  // The retry reuses the material the first attempt created.
  expect(calls).toEqual(['create', 'update Je vais à la boulangerie.']);
});

test('pasted text is submitted with the checked options only', async ({ page }) => {
  let created = '';
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: '' } }));
  await page.route('**/api/materials', (r) => {
    created = r.request().postData() ?? '';
    return r.fulfill({ status: 201, json: { ...material, id: 't1', kind: 'text' } });
  });
  await page.route('**/api/materials/t1/process', (r) =>
    r.fulfill(
      ndjson({
        done: { ...material, id: 't1', status: 'processed', new_words: 1, existing_words: 0 },
      }),
    ),
  );

  await page.goto('/materials/new');
  await page.getByLabel('Текст', { exact: true }).fill('Je vais à la boulangerie.');
  await page.getByLabel('Источник').fill('Blog');
  await page.getByLabel('Тест на понимание').uncheck();
  await page.getByLabel('Грамматика из материала').check();
  await page.getByRole('button', { name: 'Обработать' }).click();

  await expect(page.getByText('1 новых слов')).toBeVisible();
  expect(JSON.parse(created)).toEqual({
    kind: 'text',
    source: 'Blog',
    text: 'Je vais à la boulangerie.',
    options: { cards: true, test: false, grammar: true },
  });
});

const processed = {
  ...material,
  id: 'm2',
  status: 'processed',
  new_words: 14,
  existing_words: 9,
  pending_cards: 12,
  pending_grammar: 0,
  test: null,
  created_at: Date.now(),
  pages: [
    { n: 1, status: 'recognized', text: 'x', error: null, file: 'image', pages: 1 },
    { n: 2, status: 'recognized', text: 'y', error: null, file: 'image', pages: 1 },
  ],
};

test('the materials list opens a material with its pending work', async ({ page }) => {
  await page.route('**/api/materials', (r) => r.fulfill({ json: [processed] }));
  await page.route('**/api/materials/m2', (r) => r.fulfill({ json: processed }));

  await page.goto('/materials');
  await page.getByRole('link', { name: /Édito A1 · Unité 4/ }).click();

  await expect(page.getByRole('heading', { name: 'Édito A1 · Unité 4, p. 58–59' })).toBeVisible();
  await expect(page.getByText(/^Фото · /)).toBeVisible();
  await expect(page.getByText('Файл 2 · фото · распознан')).toBeVisible();
  await expect(page.getByText('14 новых слов · 9 уже в базе, дублей нет')).toBeVisible();
  await expect(page.getByText('12 слов ждут ревью')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Карточки Anki' })).toHaveAttribute(
    'href',
    '/words/review',
  );
  await expect(page.getByRole('link', { name: 'Тест на понимание' })).toHaveAttribute(
    'href',
    '/materials/m2/test',
  );
  await expect(page.getByText('6 вопросов по тексту')).toBeVisible();
  // The grammar option was not chosen, so its action is not offered.
  await expect(page.getByRole('link', { name: 'Грамматика' })).toHaveCount(0);

  // The hub is about this material; adding another one starts from the list.
  await expect(page.getByRole('link', { name: 'Добавить' })).toHaveCount(0);
});

test('the material hub shows the score of a finished comprehension test', async ({ page }) => {
  const finished = { ...processed, test: { id: 't1', status: 'done', size: 6, correct: 4 } };
  await page.route('**/api/materials/m2', (r) => r.fulfill({ json: finished }));
  await page.goto('/materials/m2');
  await expect(page.getByText('4 из 6 верно')).toBeVisible();
});

test('the material hub counts its grammar topics and opens their review', async ({ page }) => {
  const withGrammar = {
    ...processed,
    options: { cards: true, test: false, grammar: true },
    pending_grammar: 4,
  };
  await page.route('**/api/materials/m2', (r) => r.fulfill({ json: withGrammar }));
  await page.goto('/materials/m2');
  await expect(page.getByText('4 находки грамматики ждут ревью')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Грамматика' })).toHaveAttribute(
    'href',
    '/topics/review?material=m2',
  );
});

test('a link fills the source with the page title, and a page without text shows the error', async ({
  page,
}) => {
  let created = '';
  let loads = 0;
  await page.route('**/api/materials/defaults', (r) =>
    r.fulfill({ json: { source: 'Édito A1 · Unité 4' } }),
  );
  await page.route('**/api/materials/link', (r) => {
    loads++;
    return loads === 1
      ? r.fulfill({ status: 422, json: { error: 'No article text found on this page' } })
      : r.fulfill({ json: { title: 'Le pain — Le Monde', text: 'Chaque matin, Marie va.' } });
  });
  await page.route('**/api/materials', (r) => {
    created = r.request().postData() ?? '';
    return r.fulfill({ status: 201, json: { ...material, id: 'l1', kind: 'text' } });
  });
  await page.route('**/api/materials/l1/process', (r) =>
    r.fulfill(
      ndjson({
        done: { ...material, id: 'l1', status: 'processed', new_words: 3, existing_words: 1 },
      }),
    ),
  );

  await page.goto('/materials/new');
  await page.getByRole('button', { name: 'Ссылка' }).click();
  await page.getByLabel('Адрес статьи').fill('https://example.fr/pain');
  await page.getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByRole('alert')).toHaveText('No article text found on this page');
  await expect(page.getByRole('button', { name: 'Обработать' })).toBeDisabled();

  await page.getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByText('Текст загружен')).toBeVisible();
  await expect(page.getByLabel('Источник')).toHaveValue('Le pain — Le Monde');
  await page.getByLabel('Источник').fill('Le Monde · pain');
  await page.getByRole('button', { name: 'Обработать' }).click();
  await expect(page.getByText('3 новых слов · 1 уже в базе, дублей нет')).toBeVisible();
  expect(JSON.parse(created)).toMatchObject({
    kind: 'text',
    source: 'Le Monde · pain',
    text: 'Chaque matin, Marie va.',
  });
});

test('an audio file is transcribed, the transcript is shown and processed as text, and a failure shows its error', async ({
  page,
}) => {
  let created = '';
  let uploads = 0;
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: '' } }));
  await page.route('**/api/materials/audio', (r) => {
    uploads++;
    return uploads === 1
      ? r.fulfill({ status: 502, json: { error: 'Transcription failed: No speech recognized' } })
      : r.fulfill({ json: { title: 'podcast-12', text: 'Bonjour, une baguette.' } });
  });
  await page.route('**/api/materials', (r) => {
    created = r.request().postData() ?? '';
    return r.fulfill({ status: 201, json: { ...material, id: 'a1', kind: 'text' } });
  });
  await page.route('**/api/materials/a1/process', (r) =>
    r.fulfill(
      ndjson({
        done: { ...material, id: 'a1', status: 'processed', new_words: 2, existing_words: 0 },
      }),
    ),
  );

  await page.goto('/materials/new');
  await page.getByRole('button', { name: 'Аудио' }).click();
  const file = { name: 'podcast-12.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('x') };
  await page.getByLabel('Аудиофайл').setInputFiles(file);
  await expect(page.getByRole('alert')).toHaveText('Transcription failed: No speech recognized');
  await expect(page.getByRole('button', { name: 'Обработать' })).toBeDisabled();

  await page.getByLabel('Аудиофайл').setInputFiles(file);
  await expect(page.getByLabel('Расшифровка')).toHaveValue('Bonjour, une baguette.');
  await expect(page.getByLabel('Источник')).toHaveValue('podcast-12');
  await page.getByRole('button', { name: 'Обработать' }).click();
  await expect(page.getByText('2 новых слов · 0 уже в базе, дублей нет')).toBeVisible();
  expect(JSON.parse(created)).toMatchObject({
    kind: 'text',
    source: 'podcast-12',
    text: 'Bonjour, une baguette.',
  });
});

test('a text material shows its stored text, so a transcript stays readable', async ({ page }) => {
  await page.route('**/api/materials/a1', (r) =>
    r.fulfill({
      json: { ...processed, id: 'a1', kind: 'text', text: 'Bonjour, une baguette.', pages: [] },
    }),
  );
  await page.goto('/materials/a1');
  await page.getByText('Текст материала').click();
  await expect(page.getByText('Bonjour, une baguette.')).toBeVisible();
});

test('the material hub does not show the hard word of the week', async ({ page }) => {
  await page.route('**/api/materials/m2', (r) => r.fulfill({ json: processed }));
  await page.route('**/api/hard-word', (r) =>
    r.fulfill({
      json: { uid: 'a', lemma_display: 'la bibliothèque', lapses: 6, hint: 'x', pushed: true },
    }),
  );
  await page.goto('/materials/m2');
  await expect(page.getByText('14 новых слов · 9 уже в базе, дублей нет')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Трудное слово недели' })).toHaveCount(0);
});

const draft = {
  ...material,
  id: 'd1',
  source: 'Édito A1 · Unité 2',
  options: { cards: true, test: false, grammar: true },
  created_at: Date.now(),
  pending_cards: 0,
  pending_grammar: 0,
  test: null,
  pages: [
    { n: 1, status: 'recognized', text: 'x', error: null, file: 'image', pages: 1 },
    { n: 2, status: 'failed', text: null, error: 'recognition failed', file: 'image', pages: 1 },
  ],
};

test('a draft is continued from its screen with its pages, source and options', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: 'Autre' } }));
  await page.route('**/api/materials', (r) => {
    calls.push('create');
    return r.fulfill({ status: 201, json: material });
  });
  await page.route('**/api/materials/d1', (r) => {
    if (r.request().method() === 'PATCH') calls.push(`PATCH ${r.request().postData()}`);
    return r.fulfill({ json: draft });
  });
  await page.route('**/api/materials/d1/pages/2/retry', (r) =>
    r.fulfill({
      json: { n: 2, status: 'recognized', text: 'y', error: null, file: 'image', pages: 1 },
    }),
  );
  await page.route('**/api/materials/d1/process', (r) => {
    calls.push('process');
    return r.fulfill(
      ndjson({ done: { ...draft, status: 'processed', new_words: 7, existing_words: 2 } }),
    );
  });

  await page.goto('/materials/d1');
  await expect(page.getByRole('button', { name: 'Удалить черновик' })).toBeVisible();
  await page.getByRole('link', { name: 'Продолжить' }).click();
  await expect(page).toHaveURL('/materials/new?draft=d1');

  await expect(page.getByRole('button', { name: 'Фото' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Текст' })).toBeDisabled();
  await expect(page.getByText('Файл 1 · фото · распознан')).toBeVisible();
  await expect(page.getByText('Файл 2 · фото · не распознан')).toBeVisible();
  await expect(page.getByLabel('Источник')).toHaveValue('Édito A1 · Unité 2');
  await expect(page.getByLabel('Тест на понимание')).not.toBeChecked();
  await expect(page.getByLabel('Грамматика из материала')).toBeChecked();

  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByText('Файл 2 · фото · распознан')).toBeVisible();
  await page.getByRole('button', { name: 'Обработать 2 страницы' }).click();
  await expect(page.getByText('7 новых слов · 2 уже в базе, дублей нет')).toBeVisible();
  expect(calls).toEqual([
    `PATCH ${JSON.stringify({ source: 'Édito A1 · Unité 2', options: draft.options })}`,
    'process',
  ]);
});

test('a draft is deleted from its screen after a confirmation', async ({ page }) => {
  let deleted = 0;
  await page.route('**/api/materials/d1', (r) => {
    if (r.request().method() === 'DELETE') {
      deleted++;
      return r.fulfill({ status: 204 });
    }
    return r.fulfill({ json: draft });
  });
  await page.route('**/api/materials', (r) => r.fulfill({ json: [] }));

  await page.goto('/materials/d1');
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: 'Удалить черновик' }).click();
  await expect(page).toHaveURL('/materials/d1');
  expect(deleted).toBe(0);

  page.once('dialog', (d) => {
    expect(d.message()).toBe('Удалить черновик «Édito A1 · Unité 2» вместе со страницами?');
    void d.accept();
  });
  await page.getByRole('button', { name: 'Удалить черновик' }).click();
  await expect(page).toHaveURL('/materials');
  expect(deleted).toBe(1);
});

test('a processed material offers neither continuing nor deleting', async ({ page }) => {
  await page.route('**/api/materials/m2', (r) => r.fulfill({ json: processed }));
  await page.goto('/materials/m2');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Продолжить' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Удалить черновик' })).toHaveCount(0);
});

test('a PDF is listed as one file with its page count, and the pages add up', async ({ page }) => {
  let n = 0;
  await page.route('**/api/materials/defaults', (r) => r.fulfill({ json: { source: 'Unité 0' } }));
  await page.route('**/api/materials', (r) => r.fulfill({ status: 201, json: material }));
  await page.route('**/api/materials/m1/pages', (r) => {
    n++;
    const file = n === 2 ? { file: 'image', pages: 1 } : { file: 'pdf', pages: n === 1 ? 6 : null };
    return r.fulfill({
      status: 201,
      json: { n, status: 'recognized', text: 'x', error: null, ...file },
    });
  });

  await page.goto('/materials/new');
  await page.getByRole('button', { name: 'Фото' }).click();
  const pick = (name: string, mimeType: string) =>
    page.getByLabel('Файл страницы').setInputFiles({ name, mimeType, buffer: Buffer.from([1]) });
  await pick('unite-0.pdf', 'application/pdf');
  await expect(page.getByText('Файл 1 · PDF, 6 стр. · распознан')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Обработать 6 страниц' })).toBeEnabled();
  await pick('extra.jpg', 'image/jpeg');
  await expect(page.getByText('Файл 2 · фото · распознан')).toBeVisible();
  await pick('broken.pdf', 'application/pdf');
  await expect(page.getByText('Файл 3 · PDF · распознан')).toBeVisible();
  // A PDF whose pages could not be counted counts as one.
  await expect(page.getByRole('button', { name: 'Обработать 8 страниц' })).toBeEnabled();
});

test('the material screen names its type from its files', async ({ page }) => {
  const file = (n: number, kind: 'pdf' | 'image', pages: number) => ({
    n,
    status: 'recognized',
    text: 'x',
    error: null,
    file: kind,
    pages,
  });
  let pages = [file(1, 'pdf', 6)];
  await page.route('**/api/materials/m2', (r) => r.fulfill({ json: { ...processed, pages } }));

  await page.goto('/materials/m2');
  await expect(page.getByText(/^PDF · /)).toBeVisible();
  await expect(page.getByText('Файл 1 · PDF, 6 стр. · распознан')).toBeVisible();

  pages = [file(1, 'pdf', 6), file(2, 'image', 1)];
  await page.reload();
  await expect(page.getByText(/^Фото и PDF · /)).toBeVisible();
  await expect(page.getByText('Файл 2 · фото · распознан')).toBeVisible();
});
