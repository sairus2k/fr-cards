import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type Book, postJson } from '../api.ts';

export function AddBook() {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (files.length > 0) {
        const form = new FormData();
        form.set('title', title);
        for (const f of files) form.append('file', f);
        setBook(await api<Book>('/books', { method: 'POST', body: form }));
      } else {
        setBook(await postJson<Book>('/books', { title, text }));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (book) {
    const unmatched = book.units.flatMap((u) => u.unmatched.map((g) => `${u.label}: ${g}`));
    return (
      <>
        <h1>Учебник загружен</h1>
        <p>
          {book.title}: {book.units.length} юнитов
        </p>
        {unmatched.length > 0 && (
          <>
            <p>Грамматика из плана, которой нет в каталоге:</p>
            <ul className="list" aria-label="Нет в каталоге">
              {unmatched.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          </>
        )}
        <Link to="/book" className="button">
          К книге
        </Link>
      </>
    );
  }

  const ready = title.trim() !== '' && (text.trim() !== '' || files.length > 0);
  return (
    <>
      <h1>Оглавление учебника</h1>
      <label className="field">
        Название
        <input value={title} placeholder="Édito A1" onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        Оглавление
        <textarea
          rows={8}
          value={text}
          disabled={files.length > 0}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        multiple
        hidden
        aria-label="Файл оглавления"
        onChange={(e) => {
          if (e.target.files?.length) setFiles((prev) => [...prev, ...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <button type="button" onClick={() => fileInput.current?.click()}>
        {files.length === 0 ? 'Добавить фото' : `Фото: ${files.length} · ещё`}
      </button>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="primary" disabled={busy || !ready} onClick={submit}>
        Загрузить
      </button>
    </>
  );
}
