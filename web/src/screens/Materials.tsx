import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, type Material } from '../api.ts';

export function Materials() {
  const [materials, setMaterials] = useState<Material[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Material[]>('/materials')
      .then(setMaterials)
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <>
      <h1>Материалы</h1>
      <Link to="/materials/new" className="button">
        Добавить
      </Link>
      {error && <p role="alert">{error}</p>}
      {materials?.length === 0 && (
        <p className="empty">Здесь появятся главы учебника, тексты и фото, которые ты добавишь.</p>
      )}
      <ul className="list">
        {materials?.map((m) => (
          <li key={m.id}>
            <Link to={`/materials/${m.id}`}>
              <strong>{m.source}</strong>
            </Link>
            <div className="muted">
              {m.status === 'draft'
                ? 'Не обработан'
                : m.new_words === null
                  ? 'Обработан'
                  : `${m.new_words} новых слов · ${m.existing_words} уже в базе, дублей нет`}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
