import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  api,
  type Material,
  type Page,
  type ProcessStage,
  postJson,
  processMaterial,
  upload,
} from '../api.ts';

type Mode = 'text' | 'photo' | 'audio' | 'link';

const MODE_LABEL: Record<Mode, string> = {
  text: 'Текст',
  photo: 'Фото',
  audio: 'Аудио',
  link: 'Ссылка',
};

const PAGE_LABEL: Record<Page['status'], string> = {
  recognized: 'распознана',
  failed: 'не распознана',
};

// In the order the server runs them.
const STEP_LABEL: Record<ProcessStage, string> = {
  grammar: 'Грамматика',
  words: 'Слова',
};

type Progress =
  | { kind: 'upload'; file: number; of: number; sent: number }
  | { kind: 'process'; steps: ProcessStage[]; current: ProcessStage | null };

function stepState(steps: ProcessStage[], current: ProcessStage | null, step: ProcessStage) {
  const at = current === null ? -1 : steps.indexOf(current);
  const i = steps.indexOf(step);
  return i < at ? 'готово' : i === at ? 'идёт…' : 'ждёт';
}

function pageWord(count: number): string {
  const last = count % 10;
  if (count % 100 >= 11 && count % 100 <= 14) return 'страниц';
  if (last === 1) return 'страницу';
  if (last >= 2 && last <= 4) return 'страницы';
  return 'страниц';
}

export function AddMaterial() {
  const [mode, setMode] = useState<Mode>('text');
  const [source, setSource] = useState('');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [article, setArticle] = useState<{ title: string; text: string } | null>(null);
  const [options, setOptions] = useState({ cards: true, test: true, grammar: false });
  const [material, setMaterial] = useState<Material | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Material | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const draftId = useSearchParams()[0].get('draft');

  useEffect(() => {
    if (draftId) return;
    api<{ source: string }>('/materials/defaults')
      .then((d) => setSource((current) => current || d.source))
      .catch(() => {});
  }, [draftId]);

  // A draft left before processing comes back with everything it already has on the server.
  useEffect(() => {
    if (!draftId) return;
    api<Material>(`/materials/${draftId}`)
      .then((m) => {
        setMaterial(m);
        setPages(m.pages);
        setSource(m.source);
        setOptions(m.options);
        setMode(m.kind);
        setText(m.text ?? '');
      })
      .catch((err: Error) => setError(err.message));
  }, [draftId]);

  // The material is created with the first page; its source and options are saved again
  // before processing, so they stay editable. An empty source falls back to the first file's
  // name, as audio does with its title.
  async function ensureMaterial(fallback = ''): Promise<Material> {
    if (material) return material;
    const created = await postJson<Material>('/materials', {
      kind: 'photo',
      source: source.trim() || fallback,
      options,
    });
    setMaterial(created);
    setSource(created.source);
    return created;
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  // An array: the input's FileList is emptied when the input is reset after the pick.
  const addFiles = (files: File[]) =>
    run(async () => {
      const m = await ensureMaterial((files[0]?.name ?? '').replace(/\.[^.]+$/, ''));
      for (const [i, file] of files.entries()) {
        const form = new FormData();
        form.set('file', file);
        const report = (sent: number) =>
          setProgress({ kind: 'upload', file: i + 1, of: files.length, sent });
        report(0);
        const page = await upload<Page>(`/materials/${m.id}/pages`, form, report);
        setPages((prev) => [...prev, page]);
      }
    });

  const retry = (n: number) =>
    run(async () => {
      const page = await postJson<Page>(`/materials/${material?.id}/pages/${n}/retry`);
      setPages((prev) => prev.map((p) => (p.n === n ? page : p)));
    });

  // The page title becomes the source; the learner can still edit it before processing.
  const loadLink = () =>
    run(async () => {
      const loaded = await postJson<{ title: string; text: string }>('/materials/link', { url });
      setArticle(loaded);
      setSource(loaded.title);
    });

  // The transcript is shown for review and then goes through as a text material.
  const transcribe = (file: File) =>
    run(async () => {
      const form = new FormData();
      form.set('file', file);
      const loaded = await api<{ title: string; text: string }>('/materials/audio', {
        method: 'POST',
        body: form,
      });
      setArticle(loaded);
      setSource((current) => current || loaded.title);
    });

  // An existing material (photo pages, a continued draft, a failed attempt) is updated and
  // processed again, so a retry never leaves a second material behind.
  const submit = () =>
    run(async () => {
      const draftText = mode === 'photo' ? undefined : mode === 'text' ? text : article?.text;
      let m = mode === 'photo' ? await ensureMaterial() : material;
      if (m) {
        m = await api<Material>(`/materials/${m.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ source, options, text: draftText }),
        });
      } else {
        m = await postJson<Material>('/materials', {
          kind: 'text',
          source,
          text: draftText,
          options,
        });
        setMaterial(m);
      }
      const steps = (['grammar', 'words'] as const).filter((s) =>
        s === 'grammar' ? options.grammar : options.cards,
      );
      setProgress({ kind: 'process', steps, current: null });
      setDone(
        await processMaterial(m.id, (current) => setProgress({ kind: 'process', steps, current })),
      );
    });

  if (done) {
    return (
      <>
        <h1>Материал обработан</h1>
        <p>{done.source}</p>
        {done.new_words !== null && (
          <p>
            {done.new_words} новых слов · {done.existing_words} уже в базе, дублей нет
          </p>
        )}
        <Link to={`/materials/${done.id}`} className="button">
          Открыть материал
        </Link>
      </>
    );
  }

  const ready =
    mode === 'text'
      ? text.trim() !== ''
      : mode === 'link' || mode === 'audio'
        ? !!article?.text.trim()
        : pages.length > 0;
  const allRecognized = pages.every((p) => p.status === 'recognized');
  const canSubmit = !busy && source.trim() !== '' && ready && allRecognized;

  return (
    <>
      <h1>Новый материал</h1>
      <div className="toggle">
        {(['text', 'photo', 'audio', 'link'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            // A material has one kind, so switching is locked once it exists.
            disabled={material !== null && m !== mode}
            onClick={() => {
              setMode(m);
              setArticle(null);
            }}
          >
            {MODE_LABEL[m]}
          </button>
        ))}
      </div>

      {mode === 'text' ? (
        <label className="field">
          Текст
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      ) : mode === 'audio' ? (
        <>
          <input
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.aiff"
            hidden
            ref={fileInput}
            aria-label="Аудиофайл"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) transcribe(file);
              e.target.value = '';
            }}
          />
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? 'Расшифровываю…' : article ? 'Другой файл' : 'Выбрать аудио'}
          </button>
          <p className="muted">
            Аудио сначала расшифруется в текст. Файл до 15 МБ: MP3, M4A, WAV, OGG, FLAC.
          </p>
          {article && (
            <label className="field">
              Расшифровка
              <textarea
                rows={8}
                value={article.text}
                onChange={(e) => setArticle({ ...article, text: e.target.value })}
              />
            </label>
          )}
        </>
      ) : mode === 'link' ? (
        <>
          <label className="field">
            Адрес статьи
            <input
              type="url"
              value={url}
              placeholder="https://"
              onChange={(e) => {
                setUrl(e.target.value);
                setArticle(null);
              }}
            />
          </label>
          <button type="button" disabled={busy || url.trim() === ''} onClick={loadLink}>
            Загрузить
          </button>
          {article && (
            <p className="muted">Текст загружен: {article.text.split(/\s+/).length} слов.</p>
          )}
        </>
      ) : (
        <>
          <ul className="list">
            {pages.map((p) => (
              <li key={p.n}>
                <span>
                  стр. {p.n} {PAGE_LABEL[p.status]}
                </span>
                {p.status === 'failed' && (
                  <>
                    <div role="alert">{p.error}</div>
                    <button type="button" disabled={busy} onClick={() => retry(p.n)}>
                      Повторить
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            multiple
            hidden
            aria-label="Файл страницы"
            onChange={(e) => {
              if (e.target.files?.length) addFiles([...e.target.files]);
              e.target.value = '';
            }}
          />
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
            {pages.length === 0 ? 'Добавить страницу' : 'Ещё страница'}
          </button>
          {progress?.kind === 'upload' && (
            <div role="status" className="progress">
              Файл {progress.file} из {progress.of} ·{' '}
              {progress.sent < 1
                ? `загрузка ${Math.round(progress.sent * 100)} %`
                : 'распознаю текст…'}
              {/* Without a value the bar is indeterminate while the server recognizes the page. */}
              <progress value={progress.sent < 1 ? progress.sent : undefined} />
            </div>
          )}
          <p className="muted">Снимок с камеры или файл: JPG, PDF.</p>
        </>
      )}

      <label className="field">
        Источник
        <input
          value={source}
          placeholder="Édito A1 · Unité 4, p. 58–59"
          onChange={(e) => setSource(e.target.value)}
        />
        <span className="muted">Попадёт в карточки и определит колоду в Anki.</span>
      </label>

      <fieldset className="field">
        <legend>Что сделать</legend>
        {(
          [
            ['cards', 'Карточки для новых слов'],
            ['test', 'Тест на понимание'],
            ['grammar', 'Грамматика из материала'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="check">
            <input
              type="checkbox"
              checked={options[key]}
              onChange={(e) => setOptions({ ...options, [key]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      </fieldset>

      {progress?.kind === 'process' && (
        <div role="status" className="progress">
          <ul className="list">
            {progress.steps.map((step) => (
              <li key={step}>
                {STEP_LABEL[step]}
                <span className="muted">
                  {' · '}
                  {stepState(progress.steps, progress.current, step)}
                </span>
              </li>
            ))}
          </ul>
          <progress />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="primary" disabled={!canSubmit} onClick={submit}>
        {progress?.kind === 'process'
          ? 'Обрабатываю…'
          : mode === 'photo' && pages.length > 0
            ? `Обработать ${pages.length} ${pageWord(pages.length)}`
            : 'Обработать'}
      </button>
      <p className="muted">Слова, которые уже есть в базе, повторно не создаются.</p>
    </>
  );
}
