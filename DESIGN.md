# French Anki Cards — Design

## 1. Цель

Полуавтоматический инструмент для создания карточек Anki по французскому языку (уровень А1 → выше) из сканов учебников и книг. Карточки обогащаются произношением и иллюстрациями, дедуплицируются, и заливаются напрямую в Anki через AnkiConnect.

Поверх этого — AI-тренер в виде PWA для телефона (TASK-17, экраны в doc-1): грамматические темы с целью по CEFR, упражнения и разбор ошибок от LLM, добавление материалов с телефона, ревью карточек.
Не цель: универсальный инструмент для произвольных языков, шеринг колод с другими пользователями.

## 2. Контекст пользователя

- Родной язык: русский
- Изучаемый: французский, А1
- Платформа: macOS, fish shell
- Стек: TypeScript / Node.js
- Anki: десктопный клиент + AnkiWeb синк на телефон

## 3. Архитектура

### Высокоуровневый поток

```
Скан / фото с телефона → OCR → Извлечение лексики (LLM) → Ревью (CLI или PWA) →
  → SQLite (источник истины) →
  → Обогащение (TTS, картинки) → AnkiConnect (headless Anki) → AnkiWeb → Anki на телефоне и Mac
```

SQLite — источник истины. Anki — output target. Если Anki «потеряется», колоду можно перегенерировать из БД. Если БД потеряется, можно частично восстановить из Anki через `findNotes` + `notesInfo`.

### Развёртывание: PWA + API в контейнере

Всё работает в одном Docker-образе `fr-cards` (`ghcr.io/sairus2k/fr-cards`), который собирает CI. Где и как он развёрнут (хост, прокси, доступ), описано в приватной конфигурации хостинга, не здесь.

```
Телефон (PWA) → HTTPS → reverse proxy → fr-cards:3000 (Hono: /api + статика PWA)
                                          ├─ SQLite + media: /app/data (том)
                                          ├─ OpenRouter (LLM: упражнения, разбор ошибок, грамматика, OCR фото)
                                          └─ anki:8765 (headless Anki + AnkiConnect) → AnkiWeb
```

- **API** — Hono в `src/server/`, собирается тем же `tsc` в `dist/server/`, использует `src/core` (db, schema) так же, как CLI.
- **PWA** — React + Vite + `vite-plugin-pwa` в `web/`, собирается в `dist/web/`, раздаётся Hono. Нижняя навигация: Темы / Материалы / Слова. В разработке `pnpm dev:app` поднимает Hono и Vite (прокси `/api`).
- **Доступ** — один пользователь, своего логина в приложении нет: доступ ограничивается перед ним, на уровне прокси и сети. Секреты передаются контейнеру через переменные окружения и в браузер не попадают.
- **LLM** — OpenRouter за адаптером `LlmClient` (`src/adapters/llm/openrouter.ts`): тонкий клиент на `fetch` к OpenAI-совместимому API (без `openai` SDK), structured outputs по zod-схемам, фото и PDF как image/file input. Модели задаются через `LLM_MODEL` и `LLM_VISION_MODEL` (по умолчанию `anthropic/claude-sonnet-5.5`: принимает изображения и PDF, поддерживает structured outputs) и `LLM_AUDIO_MODEL` (расшифровка аудио материалов, по умолчанию `google/gemini-3.1-flash-lite`: принимает аудио; с `claude -p` аудио недоступно). OpenRouter выбирается, если задан `OPENROUTER_API_KEY`; `LLM_PROVIDER=claude_code` оставляет локальный `claude -p`. Длинные генерации идут фоновыми задачами.
- **Anki** — headless Anki в соседнем контейнере, залогинен в AnkiWeb. Карточки пушатся и синкаются без десктопа; если AnkiConnect недоступен, карточки ждут в БД в статусе `enriched`, и сервер повторяет push. Отсюда же читаются lapses для «трудного слова недели».
- **CLI** в продакшене запускается в том же контейнере: `docker exec fr-cards node dist/cli/index.js <команда>`. Локально `pnpm dev` работает со своей копией данных для разработки.

### Компоненты

**PWA + API (`fr-cards` server)** — основной интерфейс с телефона, см. выше.

**CLI (`fr-cards`)** — entry point для пакетной работы и обслуживания. Команды:

- `ingest <image-path>` — обработать скан, извлечь кандидатов в `pending/`
- `review [batch-id]` — интерактивный ревью кандидатов перед записью в БД
- `enrich [--missing-only]` — догенерировать недостающее аудио и картинки
- `push` — отправить новые/обновлённые карточки в Anki через AnkiConnect
- `status` — сколько карточек в БД, сколько в Anki, что pending
- `setup` — однократная настройка модели и колоды в Anki

**SQLite (`data/cards.db`)** — схема в разделе 5.

**Media кеш (`data/media/`)** — `audio/words/{hash}.mp3`, `audio/sentences/{hash}.mp3`, `images/{hash}.jpg`. Хеш = sha1 от исходного запроса (lemma для слова, текст для предложения, промпт для картинки). Это даёт автоматический дедуп медиа.

**Adapters** — отдельные модули за интерфейсами, чтобы можно было подменить провайдера:

- `OcrProvider` — извлечение текста из изображения
- `LemmaExtractor` — превращение текста в кандидатов карточек
- `WordAudioProvider` — произношение слова (Forvo и т.п.)
- `TtsProvider` — озвучка предложения
- `ImageProvider` — иллюстрация
- `AnkiClient` — обёртка над AnkiConnect HTTP API

## 4. Модель карточки в Anki

### Note type: `FR-Vocab-v1`

Поля (порядок важен — первое поле используется Anki для встроенной проверки дубликатов):

| #   | Поле              | Назначение                                                      |
| --- | ----------------- | --------------------------------------------------------------- |
| 1   | `UID`             | `sha1(lemma + ":" + pos).slice(0, 12)` — детерминированный ключ |
| 2   | `Lemma`           | Нормализованная форма (инфинитив, m.sg)                         |
| 3   | `LemmaDisplay`    | Форма для показа (с артиклем для существительных: «le chat»)    |
| 4   | `LemmaAudio`      | `[sound:uid_word.mp3]`                                          |
| 5   | `Sentence`        | Пример с пропуском или подсветкой леммы                         |
| 6   | `SentenceAudio`   | `[sound:uid_sent.mp3]`                                          |
| 7   | `Image`           | `<img src="uid.jpg">`                                           |
| 8   | `TranslationHint` | RU перевод, мелким шрифтом, только для абстрактных              |
| 9   | `PartOfSpeech`    | noun / verb / adj / adv / phrase                                |
| 10  | `Gender`          | m / f / —                                                       |
| 11  | `Source`          | «Alter Ego A1, p. 42»                                           |
| 12  | `Notes`           | Свободные заметки (исключения, идиомы)                          |

### Шаблоны карточек

Из одного note генерируется несколько card templates:

**Card 1: Recognition (FR → meaning)** — основная

- Front: `{{Image}} {{LemmaAudio}}` (без текста)
- Back: `{{LemmaDisplay}}` + `{{Sentence}}` + `{{SentenceAudio}}` + `{{TranslationHint}}` (если есть)
- Цель: связь «концепт ↔ французское слово» без посредничества русского

**Card 2: Listening (audio → meaning)** — опционально, для слов с тонкими звуками

- Front: только `{{LemmaAudio}}`, скрыт текст
- Back: всё видимо

**Card 3: Cloze в предложении** — для грамматики и устойчивых выражений

- Отдельный note type `FR-Cloze-v1`, не совмещаем с vocab

Production (RU→FR) карточки **не делаем** на А1 — они тяжелее и преждевременны для пассивного словаря такого размера.

## 5. Схема SQLite

```sql
CREATE TABLE cards (
  uid           TEXT PRIMARY KEY,         -- sha1(lemma + ":" + pos)[:12]
  lemma         TEXT NOT NULL,
  lemma_display TEXT NOT NULL,
  pos           TEXT NOT NULL,            -- noun/verb/adj/adv/phrase
  gender        TEXT,                     -- m/f/null
  sentence      TEXT,
  translation   TEXT,
  notes         TEXT,
  status        TEXT NOT NULL,            -- pending/reviewed/enriched/pushed
  anki_note_id  INTEGER,                  -- заполняется после push
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE(lemma, pos)
);

CREATE TABLE sources (
  card_uid    TEXT NOT NULL,
  source      TEXT NOT NULL,              -- "Alter Ego A1, p.42"
  added_at    INTEGER NOT NULL,
  on_card     INTEGER NOT NULL DEFAULT 1, -- 0: источник из другой книги, в поле Source не идёт
  PRIMARY KEY (card_uid, source),
  FOREIGN KEY (card_uid) REFERENCES cards(uid) ON DELETE CASCADE
);

CREATE TABLE media (
  card_uid    TEXT NOT NULL,
  kind        TEXT NOT NULL,              -- word_audio/sentence_audio/image
  hash        TEXT NOT NULL,              -- sha1 контента запроса
  path        TEXT NOT NULL,              -- путь в data/media/
  provider    TEXT NOT NULL,              -- forvo/google_tts/dalle/pexels
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (card_uid, kind)
);

CREATE TABLE batches (
  id          TEXT PRIMARY KEY,           -- ulid
  source      TEXT NOT NULL,              -- путь к скану
  ingested_at INTEGER NOT NULL,
  status      TEXT NOT NULL               -- pending/reviewed/discarded
);

CREATE TABLE batch_candidates (
  batch_id    TEXT NOT NULL,
  card_uid    TEXT NOT NULL,
  decision    TEXT,                       -- accept/reject/edit/null=undecided
  PRIMARY KEY (batch_id, card_uid)
);
```

`UNIQUE(lemma, pos)` — главная защита от дублей в локальной БД.

## 6. Pipeline по этапам

### 6.1 Setup (однократно)

1. Установка AnkiConnect плагина (код `2055492159`).
2. `fr-cards setup` создаёт через AnkiConnect:
   - модель `FR-Vocab-v1` (`createModel`)
   - модель `FR-Cloze-v1`
   - колоду `Français::Vocabulaire`
3. Применяет миграцию SQLite.
4. Проверяет наличие API-ключей в `.env` (Forvo, Google TTS, DALL-E или Flux).

### 6.2 Ingest

`fr-cards ingest scans/page-42.jpg`

1. Создаётся batch с ulid.
2. **OCR через Claude Code headless.** Вызов из TS:

   ```ts
   const result = await execa('claude', [
     '-p', PROMPT,
     '--output-format', 'json',
     '--allowedTools', 'Read',  // только чтение, без записи
   ], { input: imagePath });
   ```

   Промпт даёт изображение и просит вернуть JSON-массив кандидатов: `lemma`, `lemma_display`, `pos`, `gender`, `sentence` (из текста или сгенерированный), `translation`, `confidence`, `notes`.

   Альтернатива: прямой Anthropic SDK с image input. Используем claude-code, потому что (а) уже установлен и аутентифицирован, (б) удобно для прототипа. Если упрёмся в ограничения — переключим на SDK через адаптер.

3. Каждый кандидат проверяется на дубль по `(lemma, pos)` против `cards`. Дубли помечаются — пользователь решит, мерджить ли источник.
4. Кандидаты пишутся в `pending/{batch-id}.json` для ревью.

### 6.3 Review

`fr-cards review {batch-id}`

Открывает TUI или просто JSON-файл в `$EDITOR`. Пользователь для каждого кандидата ставит:

- `accept` — записать в БД как `reviewed`
- `reject` — пропустить
- `edit` — отредактировать поля (sentence, translation), потом accept
- `merge` — для дублей: добавить новый source к существующей карточке, не создавать новую. Источник из другой книги сохраняется в БД, но не попадает в поле `Source` карточки: предложение на ней из первой книги

После выхода из ревью — applied к БД.

### 6.4 Enrich

`fr-cards enrich`

Идёт по карточкам в статусе `reviewed` без полного набора медиа. Для каждой:

**Word audio** — Forvo API по lemma. Если не нашлось — TTS как fallback. Кеш по `sha1(lemma + lang)`.

**Sentence audio** — Google Cloud TTS, голос `fr-FR-Neural2-D` (или конфиг). Кеш по `sha1(sentence)`.

**Image** — каскад:

1. Если `pos == 'noun'` И существительное конкретное (классификатор: список ~2000 базовых существительных с флагом concrete/abstract, или LLM-проверка) → попытка Pexels с запросом на французском
2. Если Pexels вернул < N релевантных результатов или картинка отсутствует → DALL-E 3 / Flux Schnell с промптом `simple flat illustration of [концепт], white background, clear, no text, no labels`
3. Кеш по `sha1(prompt)`

Все провайдеры за интерфейсами — можно отключить, заменить, добавить fallback.

После успешного обогащения статус → `enriched`.

### 6.5 Push

`fr-cards push`

1. Берёт все карточки в статусе `enriched`.
2. Готовит payload для `addNotes` AnkiConnect — поле UID идёт первым, медиа прикладываются через `audio` и `picture` массивы с `path` локального кеша.
3. Перед отправкой вызывает `canAddNotes` — если что-то отвергнуто на стороне Anki, логирует и не падает на остальном.
4. После успешной записи получает note IDs, сохраняет в `cards.anki_note_id`, ставит статус `pushed`.
5. Триггерит `sync` через AnkiConnect — карточки уезжают на AnkiWeb и потом на телефон.

Updates (например, исправил перевод): отдельная команда `fr-cards update {uid}` через `updateNoteFields` AnkiConnect.

## 7. Варианты решений, требующие выбора при имплементации

### 7.1 Источник картинок

Все три варианта сохраняются как возможные стратегии за интерфейсом `ImageProvider`:

**(а) Pexels / Unsplash + fallback DALL-E**

- Плюсы: реальные фото для конкретики (chat, voiture, café), бесплатно для большинства запросов, Pexels API стабильный
- Минусы: для абстракций бесполезен, для глаголов даёт нерелевантные стоки, для специфичных понятий («pétanque») может не найти ничего
- Затраты: бесплатно (Pexels) + ~$0.04 за DALL-E картинку для fallback

**(б) Только DALL-E / Flux**

- Плюсы: единообразный визуальный стиль колоды (особенно если зафиксировать стиль в промпте), всегда найдётся «картинка», работает для глаголов и абстракций
- Минусы: дороже, иногда странные генерации требуют ручной проверки, с сложными концептами модель ошибается
- Затраты: DALL-E 3 ~$0.04/шт, Flux Schnell через Replicate ~$0.003/шт (значительно дешевле)

**(в) Google Images по методу Fluent Forever**

- Идея Wyner: ищешь на изучаемом языке, выбираешь руками — картинка отражает культурный контекст носителей
- Плюсы: высокое попадание в смысл, бесплатно, picks up cultural connotations
- Минусы: ручной шаг (нельзя полностью автоматизировать), технически серая зона по копирайту (для личного использования обычно ок, но это не юридический совет), Google закрыл публичный Image Search API — нужны workaround'ы (SerpAPI ~$50/мес или скрейпинг)
- Реалистичный вариант: интегрировать в этап review — для accepted карточек открывается браузер с Google Images поиском на FR, ты выбираешь, скрипт скачивает

**Рекомендация для старта:** комбинация. Base — DALL-E/Flux (универсально, автоматизируемо), флаг `--manual-images` опционально открывает Google Images для конкретных слов в ревью. Pexels не приоритет — выгода маргинальная при наличии Flux Schnell за копейки.

### 7.2 TTS провайдер для предложений

- **Google Cloud TTS** (Neural2/WaveNet, fr-FR) — естественно, ~$16/1M символов, free tier 1M символов/мес для standard voices
- **Azure Neural TTS** — сопоставимо
- **ElevenLabs** — топ натуральность, дороже, избыточно для А1
- **macOS `say -v Thomas` / `Amelie`** — бесплатно локально, качество приемлемое, но интонация искусственная

Старт с Google Cloud TTS. Под интерфейсом — позже можно добавить варианты.

### 7.3 Произношение слов: Forvo vs TTS

- Forvo: реальные носители, разные голоса. Free tier ~500 запросов/день (надо подтвердить актуальные лимиты на момент имплементации)
- TTS для слов: фонетически корректно, но нет вариативности и интонации естественной речи
- Решение: Forvo как основной, TTS как fallback при отсутствии или превышении лимита

### 7.4 OCR / извлечение лексики

Решено: Claude Code headless (`claude -p`). Один шаг делает и OCR, и структурирование — Claude видит изображение и сразу возвращает JSON-кандидатов. Это объединяет два этапа в один и убирает потерю информации на стыке.

Альтернативный путь (если Claude Code не справится): Apple Vision OCR → текст → отдельный вызов Claude API для структурирования. Этот fallback — план Б.

## 8. Открытые вопросы

- **Mobile sync объём.** AnkiWeb имеет лимит на размер media в бесплатном аккаунте. Если коллекция вырастет до тысяч карточек с картинками — нужно проверить, не упрёмся ли. Может потребоваться сжатие изображений (target ~50 KB/штука, 400×400 webp).
- **Распознавание уровня слова.** Для А1 хочется отсекать лишнее (редкие слова, имена собственные). Можно ли надёжно определить «это слово стоит учить на А1»? Возможный подход: фильтр по частотному словарю (французский lexique.org, открытый). Решить во время первой реальной обработки.
- **Backup стратегия.** SQLite + media cache — это git-friendly? Media в git нежелательно. Вариант: git для БД и кода, отдельный rsync media в облако.
- **Конфликт-резолюшн.** Если правил карточку в Anki руками (например, на телефоне), а потом запустил `push` или `update` — что происходит? Нужна стратегия (last-write-wins, merge, prompt). Решить при первой проблеме.
- **Запуск Anki.** AnkiConnect требует запущенного Anki. Для CLI workflow это значит: проверять при старте, что приложение открыто; если нет — поднимать через `open -a Anki` и ждать готовности эндпоинта.

## 9. Tech stack

- **Runtime:** Node.js 22+, TypeScript 5+
- **Package manager:** pnpm (или bun, если хочется быстрее — но pnpm безопаснее по compat)
- **CLI framework:** `commander` или `clipanion`
- **TUI для ревью:** `@inquirer/prompts` для простого UX, `ink` если захочется красоту
- **HTTP:** `undici` (нативный fetch тоже ок)
- **SQLite:** `better-sqlite3` (синхронный, быстрый, хорошо подходит для CLI)
- **Schema migrations:** простые SQL-файлы, исполняемые в порядке
- **Subprocess:** `execa` (для вызова `claude -p`)
- **Image processing:** `sharp` (resize, webp-конверсия media перед отправкой в Anki)
- **Validation:** `zod` (валидация JSON от Claude и API ответов)
- **Logging:** `pino` или просто `console` для начала
- **Testing:** `vitest`
- **Lint/format:** `biome` (быстрый, ESLint+Prettier в одном)

## 10. Структура проекта

```
fr-cards/
├── src/
│   ├── cli/
│   │   ├── index.ts           # entry, регистрация команд
│   │   ├── ingest.ts
│   │   ├── review.ts
│   │   ├── enrich.ts
│   │   ├── push.ts
│   │   └── setup.ts
│   ├── core/
│   │   ├── card.ts            # типы и фабрика UID
│   │   ├── db.ts              # better-sqlite3 + миграции
│   │   └── schema.ts          # zod схемы
│   ├── adapters/
│   │   ├── ocr/
│   │   │   └── claude-code.ts
│   │   ├── audio/
│   │   │   ├── forvo.ts
│   │   │   └── google-tts.ts
│   │   ├── images/
│   │   │   ├── flux.ts
│   │   │   ├── dalle.ts
│   │   │   └── pexels.ts
│   │   └── anki/
│   │       └── connect.ts
│   └── lib/
│       ├── hash.ts
│       ├── cache.ts
│       └── config.ts
├── data/                      # gitignored
│   ├── cards.db
│   ├── media/
│   └── pending/
├── migrations/
│   └── 001_init.sql
├── scans/                     # gitignored, входные сканы
├── .env                       # API-ключи, gitignored
├── design.md                  # этот файл
├── package.json
└── tsconfig.json
```

## 11. Roadmap имплементации

Порядок, чтобы как можно раньше иметь работающий end-to-end и потом наращивать качество:

1. **MVP-skeleton** — пакет, CLI с пустыми командами, миграция БД, AnkiConnect клиент, `setup` команда. Создаёт модель и колоду в Anki.
2. **Ручной ingest** — `fr-cards add` принимает аргументы из CLI (lemma, sentence, translation), пишет в БД. Без OCR. Сразу проверяем, что весь pipeline до Anki работает.
3. **Push без медиа** — `push` отправляет текстовые карточки в Anki. Получаем первую живую карточку.
4. **TTS для предложений** — добавляем Google TTS, push с аудио предложения.
5. **Word audio** — Forvo + TTS fallback.
6. **Картинки** — Flux Schnell за интерфейсом `ImageProvider`.
7. **OCR ingest** — `claude -p` интеграция, кандидаты в pending.
8. **Review TUI** — интерактивный шаг.
9. **Качество** — частотный фильтр, лучшие промпты для картинок, fine-tune модели карточки на основе реального опыта learning.

Не делаем заранее: поддержку других языков, шеринг. Web UI и работа с телефона — отдельная инициатива TASK-17 (PWA), см. раздел 3.
