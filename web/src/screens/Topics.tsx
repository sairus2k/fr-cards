import { Link } from 'react-router';

export function Topics() {
  return (
    <>
      <h1>Грамматика</h1>
      <Link to="/book">Книга</Link>
      <p className="empty">Здесь появятся темы грамматики и прогресс к цели.</p>
    </>
  );
}
