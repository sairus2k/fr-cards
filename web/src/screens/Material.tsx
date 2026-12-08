import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, type HardWord, type Material as MaterialView } from '../api.ts';
import { plural } from '../plural.ts';

const KIND = { text: 'Текст', photo: 'Фото' };
const PAGE_STATUS = { recognized: 'распознана', failed: 'не распознана' };

export function Material() {
  const { id } = useParams();
  const [material, setMaterial] = useState<MaterialView | null>(null);
  const [hardWord, setHardWord] = useState<HardWord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<MaterialView>(`/materials/${id}`)
      .then(setMaterial)
      .catch((err: Error) => setError(err.message));
  }, [id]);

  // A missing word is not an error: the block just stays out of the screen.
  useEffect(() => {
    api<HardWord | null>('/hard-word')
      .then(setHardWord)
      .catch(() => setHardWord(null));
  }, []);

  const processed = material?.status === 'processed';
  const navigate = useNavigate();

  async function deleteDraft() {
    if (!material) return;
    if (!window.confirm(`Удалить черновик «${material.source}» вместе со страницами?`)) return;
    try {
      await api(`/materials/${material.id}`, { method: 'DELETE' });
      navigate('/materials');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <Link to="/materials">← Материалы</Link>
      {error && <p role="alert">{error}</p>}
      {material && (
        <>
          <h1>{material.source}</h1>
          <p className="muted">
            {KIND[material.kind]} · {new Date(material.created_at).toLocaleDateString('ru-RU')}
          </p>
          {material.pages.length > 0 && (
            <ul className="list">
              {material.pages.map((p) => (
                <li key={p.n}>
                  стр. {p.n} {PAGE_STATUS[p.status]}
                </li>
              ))}
            </ul>
          )}
          {material.kind === 'text' && material.text && (
            <details>
              <summary>Текст материала</summary>
              <p style={{ whiteSpace: 'pre-wrap' }}>{material.text}</p>
            </details>
          )}
          <Link to="/materials/new" className="button">
            Добавить
          </Link>

          {!processed && (
            <>
              <p className="muted">Не обработан</p>
              <Link to={`/materials/new?draft=${material.id}`} className="button">
                Продолжить
              </Link>
              <button type="button" onClick={() => void deleteDraft()}>
                Удалить черновик
              </button>
            </>
          )}
          {material.new_words !== null && (
            <p>
              {material.new_words} новых слов · {material.existing_words} уже в базе, дублей нет
            </p>
          )}

          {processed && (
            <>
              <h2>Что сделать с материалом</h2>
              <ul className="list">
                {material.options.cards && (
                  <li>
                    <Link to="/words/review">Карточки Anki</Link>
                    <div className="muted">
                      {material.pending_cards}{' '}
                      {plural(material.pending_cards, 'слово ждёт', 'слова ждут', 'слов ждут')}{' '}
                      ревью
                    </div>
                  </li>
                )}
                {material.options.test && (
                  <li>
                    <Link to={`/materials/${material.id}/test`}>Тест на понимание</Link>
                    <div className="muted">
                      {material.test?.status === 'done'
                        ? `${material.test.correct} из ${material.test.size} верно`
                        : material.test
                          ? 'тест начат, не завершён'
                          : '6 вопросов по тексту'}
                    </div>
                  </li>
                )}
                {material.options.grammar && (
                  <li>
                    <Link to={`/topics/review?material=${material.id}`}>Грамматика</Link>
                    <div className="muted">
                      {material.pending_grammar}{' '}
                      {plural(material.pending_grammar, 'тема ждёт', 'темы ждут', 'тем ждут')} ревью
                    </div>
                  </li>
                )}
              </ul>
            </>
          )}

          {hardWord && (
            <>
              <h2>Трудное слово недели</h2>
              <p>
                <strong>{hardWord.lemma_display}</strong> — {hardWord.lapses}{' '}
                {plural(hardWord.lapses, 'ошибка', 'ошибки', 'ошибок')} в Anki
              </p>
              <p style={{ whiteSpace: 'pre-wrap' }}>{hardWord.hint}</p>
              {hardWord.pushed && <p className="muted">Подсказка добавлена на оборот карточки.</p>}
            </>
          )}
        </>
      )}
    </>
  );
}
