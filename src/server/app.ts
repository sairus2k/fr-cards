import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { httpArticleFetcher } from '../adapters/article/http.ts';
import type { ArticleFetcher } from '../adapters/article/types.ts';
import { claudeCodeComprehension } from '../adapters/comprehension/claude-code.ts';
import type { ComprehensionGenerator } from '../adapters/comprehension/types.ts';
import { claudeCodeExercises } from '../adapters/exercises/claude-code.ts';
import { claudeCodeExplainer } from '../adapters/exercises/explain.ts';
import type { ExerciseGenerator, MistakeExplainer } from '../adapters/exercises/types.ts';
import { claudeCodeGrammar } from '../adapters/grammar/claude-code.ts';
import type { GrammarExtractor } from '../adapters/grammar/types.ts';
import { claudeCodeOcr } from '../adapters/ocr/claude-code.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import { unavailableTranscriber } from '../adapters/transcribe/openrouter.ts';
import type { Transcriber } from '../adapters/transcribe/types.ts';
import { ensureWordAudio } from '../cli/enrich.ts';
import { getDb } from '../core/db.ts';
import { latestHardWord } from '../core/hard-word.ts';
import { booksRoutes } from './books.ts';
import { comprehensionRoutes } from './comprehension.ts';
import { exercisesRoutes } from './exercises.ts';
import { enrichAndPush } from './finalize.ts';
import { goalRoutes } from './goal.ts';
import { grammarReviewRoutes } from './grammar-review.ts';
import { materialsRoutes } from './materials.ts';
import { type ReviewDeps, reviewRoutes } from './review.ts';
import { skillTreeRoutes } from './skill-tree.ts';
import { textbooksRoutes } from './textbooks.ts';
import { topicsRoutes } from './topics.ts';
import { wordsRoutes } from './words.ts';

export interface AppOptions {
  /** Directory with the built PWA; omitted in development, where Vite serves it. */
  webRoot?: string;
  /** Recognizes photos and extracts words; replaced in tests. */
  ocr?: OcrProvider;
  /** Writes the exercises; replaced in tests. */
  exercises?: ExerciseGenerator;
  /** Groups an exercise session's mistakes by cause; replaced in tests. */
  explainer?: MistakeExplainer;
  /** Writes comprehension tests for materials; replaced in tests. */
  comprehension?: ComprehensionGenerator;
  /** Finds grammar in materials; replaced in tests. */
  grammar?: GrammarExtractor;
  /** Downloads pages for link materials; replaced in tests. */
  articles?: ArticleFetcher;
  /** Transcribes audio materials; replaced in tests. */
  transcriber?: Transcriber;
  /** Enriches and pushes accepted cards, and fetches word audio; replaced in tests. */
  review?: ReviewDeps;
}

// No authentication in the app: access is restricted in front of it, at the proxy and network.
export function createApp({
  webRoot,
  ocr = claudeCodeOcr,
  exercises = claudeCodeExercises,
  explainer = claudeCodeExplainer,
  comprehension = claudeCodeComprehension,
  grammar = claudeCodeGrammar,
  articles = httpArticleFetcher,
  transcriber = unavailableTranscriber,
  review = { finalize: enrichAndPush, wordAudio: ensureWordAudio },
}: AppOptions = {}): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => {
    try {
      const { n } = getDb().prepare('SELECT count(*) AS n FROM _migrations').get() as {
        n: number;
      };
      return c.json({ status: 'ok', migrations: n });
    } catch {
      return c.json({ status: 'error' }, 503);
    }
  });

  app.get('/api/hard-word', (c) => c.json(latestHardWord()));
  app.route('/api/books', booksRoutes(ocr));
  app.route('/api/comprehension', comprehensionRoutes(comprehension));
  app.route('/api/exercises', exercisesRoutes(exercises, explainer));
  app.route('/api/grammar-review', grammarReviewRoutes());
  app.route('/api/materials', materialsRoutes(ocr, grammar, articles, transcriber));
  app.route('/api/goal', goalRoutes());
  app.route('/api/review', reviewRoutes(review));
  app.route('/api/skill-tree', skillTreeRoutes());
  app.route('/api/textbooks', textbooksRoutes());
  app.route('/api/topics', topicsRoutes());
  app.route('/api/words', wordsRoutes());

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

  if (webRoot) {
    app.use('*', serveStatic({ root: webRoot }));
    // Client-side routes (/topics, /words…) all load the app shell.
    app.get('*', serveStatic({ path: join(webRoot, 'index.html') }));
  }

  return app;
}
