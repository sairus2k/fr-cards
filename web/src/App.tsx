import { Navigate, NavLink, Route, Routes } from 'react-router';
import { AddBook } from './screens/AddBook.tsx';
import { AddMaterial } from './screens/AddMaterial.tsx';
import { Book } from './screens/Book.tsx';
import { ComprehensionTest } from './screens/ComprehensionTest.tsx';
import { Exercise } from './screens/Exercise.tsx';
import { Material } from './screens/Material.tsx';
import { Materials } from './screens/Materials.tsx';
import { SkillTree } from './screens/SkillTree.tsx';
import { Topics } from './screens/Topics.tsx';
import { TopicsReview } from './screens/TopicsReview.tsx';
import { Word } from './screens/Word.tsx';
import { Words } from './screens/Words.tsx';
import { WordsReview } from './screens/WordsReview.tsx';

const TABS = [
  { to: '/topics', label: 'Темы' },
  { to: '/book', label: 'Книга' },
  { to: '/materials', label: 'Материалы' },
  { to: '/words', label: 'Слова' },
];

export function App() {
  return (
    <div className="app">
      <main className="screen">
        <Routes>
          <Route path="/" element={<Navigate to="/topics" replace />} />
          <Route path="/topics" element={<Topics />} />
          <Route path="/topics/review" element={<TopicsReview />} />
          <Route path="/skills" element={<SkillTree />} />
          <Route path="/exercise/:aspectId" element={<Exercise />} />
          <Route path="/materials" element={<Materials />} />
          <Route path="/materials/new" element={<AddMaterial />} />
          <Route path="/materials/:id" element={<Material />} />
          <Route path="/materials/:id/test" element={<ComprehensionTest />} />
          <Route path="/book" element={<Book />} />
          <Route path="/book/new" element={<AddBook />} />
          <Route path="/words" element={<Words />} />
          <Route path="/words/review" element={<WordsReview />} />
          <Route path="/words/:uid" element={<Word />} />
          <Route path="*" element={<Navigate to="/topics" replace />} />
        </Routes>
      </main>
      <nav className="tabbar" aria-label="Разделы">
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} className="tab">
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
