import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { type AspectState, api, type TopicsOverview, type TopicView } from '../api.ts';
import { plural } from '../plural.ts';

const DAY = 86_400_000;

const SCHEDULE_LABEL = { done: 'Цель достигнута', on_track: 'По графику', behind: 'Отстаёшь' };

function stateLabel(state: AspectState): string {
  switch (state.kind) {
    case 'closed':
      return 'закрыт';
    case 'in_progress':
      return `уровень ${state.level} из 3`;
    case 'available':
      return 'открыт';
    case 'above_goal':
      return 'выше цели';
    case 'locked':
      return 'после предыдущих';
  }
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function ago(closedAt: number): string {
  const days = Math.max(0, Math.floor((Date.now() - closedAt) / DAY));
  if (days < 1) return 'сегодня';
  if (days < 7) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return 'неделю назад';
  return `${weeks} ${plural(weeks, 'неделю', 'недели', 'недель')} назад`;
}

function Goal({ goal }: { goal: NonNullable<TopicsOverview['goal']> }) {
  return (
    <section className="card" aria-label="Цель">
      <strong>
        Цель — {goal.exam} · до {formatDate(goal.target_date)}
      </strong>
      <div>{SCHEDULE_LABEL[goal.schedule]}</div>
      <div className="muted">
        Закрыто {goal.closed} {plural(goal.closed, 'аспект', 'аспекта', 'аспектов')} из {goal.total}
        {goal.neededPerWeek > 0 && ` — нужно ${goal.neededPerWeek} в неделю`}
      </div>
    </section>
  );
}

function ActiveTopic({ topic }: { topic: TopicView }) {
  return (
    <section className="card" aria-label={topic.title}>
      <div className="card-head">
        <strong>{topic.title}</strong>
        <span className="muted">{topic.status_label}</span>
      </div>
      <ul className="list aspects">
        {topic.aspects.map((a) => (
          <li key={a.id}>
            {a.state.kind === 'in_progress' || a.state.kind === 'available' ? (
              <Link to={`/exercise/${a.id}`}>{a.title}</Link>
            ) : (
              a.title
            )}
            <span className="muted">
              {' '}
              {a.level} · {stateLabel(a.state)}
            </span>
          </li>
        ))}
      </ul>
      {topic.sources && <div className="muted">Источники: {topic.sources}</div>}
    </section>
  );
}

function collapsedSummary(t: TopicView): string {
  if (t.status === 'later' && t.opens_in) return `Откроется с ${t.opens_in} · ${t.status_label}`;
  return `${t.closed} из ${t.total} аспектов · ${t.levels} · ${t.status_label}`;
}

export function Topics() {
  const [data, setData] = useState<TopicsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<TopicsOverview>('/topics')
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  const active = data?.topics.filter((t) => t.status === 'in_progress' || t.status === 'open');
  const rest = data?.topics.filter((t) => t.status === 'closed' || t.status === 'later');

  return (
    <>
      <h1>Грамматика</h1>
      <Link to="/book">
        {data?.book ? `${data.book.title} · ${data.book.unit_label}` : 'Книга'}
      </Link>
      {' · '}
      <Link to="/skills">Дерево навыков</Link>
      {error && <p role="alert">{error}</p>}
      {data &&
        (data.goal ? (
          <Goal goal={data.goal} />
        ) : (
          <p className="empty">Цель не задана: fr-cards goal set.</p>
        ))}
      {data?.recheck && (
        <Link to={`/exercise/${data.recheck.aspect_id}`} className="card banner">
          Повторная проверка: {data.recheck.topic} — закрыта {ago(data.recheck.closed_at)} ·{' '}
          {data.recheck.tasks}{' '}
          {plural(data.recheck.tasks, 'новое задание', 'новых задания', 'новых заданий')}
        </Link>
      )}
      {active && active.length > 0 && (
        <>
          <h2>Активные темы</h2>
          {active.map((t) => (
            <ActiveTopic key={t.title} topic={t} />
          ))}
        </>
      )}
      {rest && rest.length > 0 && (
        <ul className="list">
          {rest.map((t) => (
            <li key={t.title}>
              <strong>{t.title}</strong>
              <div className="muted">{collapsedSummary(t)}</div>
            </li>
          ))}
        </ul>
      )}
      {data && data.topics.length === 0 && (
        <>
          <p className="empty">Тем пока нет: загрузи оглавление учебника, и они появятся.</p>
          {!data.book && (
            <Link to="/book/new" className="button">
              Загрузить оглавление
            </Link>
          )}
        </>
      )}
    </>
  );
}
