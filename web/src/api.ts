/** One uploaded file of a photo material: a photo or a PDF of several pages. */
export interface Page {
  n: number;
  status: 'recognized' | 'failed';
  text: string | null;
  error: string | null;
  file: 'pdf' | 'image';
  /** Pages in the file; null for a PDF the server could not count. */
  pages: number | null;
}

export interface Material {
  id: string;
  kind: 'text' | 'photo';
  text: string | null;
  source: string;
  status: 'draft' | 'processed';
  new_words: number | null;
  existing_words: number | null;
  pending_cards: number;
  pending_grammar: number;
  test: { id: string; status: 'active' | 'done'; size: number; correct: number | null } | null;
  created_at: number;
  options: { cards: boolean; test: boolean; grammar: boolean };
  pages: Page[];
}

export interface HardWord {
  uid: string;
  lemma_display: string;
  lapses: number;
  hint: string;
  pushed: boolean;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Ошибка ${res.status}`);
  return body as T;
}

export function postJson<T>(path: string, body: unknown = {}): Promise<T> {
  return api<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Sends a body through XMLHttpRequest, since fetch cannot report how much of the body is sent. */
export function upload<T>(
  path: string,
  body: FormData | Blob,
  onSent: (fraction: number) => void,
  method: 'POST' | 'PUT' = 'POST',
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `/api${path}`);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onSent(e.loaded / e.total);
    };
    xhr.upload.onload = () => onSent(1);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as T);
      else reject(new Error(xhr.response?.error ?? `Ошибка ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Нет связи с сервером'));
    xhr.send(body);
  });
}

/** A textbook PDF kept on the server with the text of its pages. */
export interface Textbook {
  id: string;
  name: string;
  size: number;
  received: number;
  status: 'uploading' | 'ready';
  page_count: number | null;
  pages_without_text: number[];
}

// The server's PART_BYTES: Cloudflare refuses request bodies over 100 MB.
const TEXTBOOK_PART_BYTES = 16 * 1024 * 1024;
const PART_ATTEMPTS = 3;

/**
 * Uploads a textbook PDF part by part. After a failed part the server is asked how much it
 * holds, so a dropped connection resumes from there instead of starting over.
 */
export async function uploadTextbook(
  file: File,
  onSent: (fraction: number) => void,
): Promise<Textbook> {
  const { id } = await postJson<Textbook>('/textbooks', { name: file.name, size: file.size });
  let received = 0;
  let failures = 0;
  while (received < file.size) {
    const part = file.slice(received, received + TEXTBOOK_PART_BYTES);
    const from = received;
    try {
      const sent = await upload<Textbook>(
        `/textbooks/${id}/parts?offset=${from}`,
        part,
        (f) => onSent((from + f * part.size) / file.size),
        'PUT',
      );
      received = sent.received;
      failures = 0;
    } catch (err) {
      if (++failures >= PART_ATTEMPTS) throw err;
      received = (await api<Textbook>(`/textbooks/${id}`)).received;
    }
  }
  return postJson<Textbook>(`/textbooks/${id}/finish`);
}

export type ProcessStage = 'grammar' | 'words';

type ProcessEvent = { stage: ProcessStage } | { done: Material } | { error: string };

/** Processes a material and reports each server stage as it starts. */
export async function processMaterial(
  id: string,
  onStage: (stage: ProcessStage) => void,
): Promise<Material> {
  const res = await fetch(`/api/materials/${id}/process`, {
    method: 'POST',
    headers: { accept: 'application/x-ndjson' },
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Ошибка ${res.status}`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const event = JSON.parse(line) as ProcessEvent;
      if ('error' in event) throw new Error(event.error);
      if ('done' in event) return event.done;
      onStage(event.stage);
    }
  }
  throw new Error('Обработка прервалась');
}

export interface BookUnit {
  n: number;
  label: string;
  title: string | null;
  state: 'past' | 'current' | 'future';
  aspects: { id: string; title: string }[];
  unmatched: string[];
  unclosed?: number;
  pending?: {
    words: number;
    grammar_topics: number;
    grammar_material: string | null;
    tests: number;
    test_material: string | null;
  };
}

export interface Book {
  id: string;
  title: string;
  current_unit: number;
  units: BookUnit[];
  later: { aspect_id: string; unit_n: number; unit_label: string }[];
}

export interface ExerciseSession {
  id: string;
  aspect_id: string;
  aspect_title: string;
  level: number;
  size: number;
  status: 'active' | 'passed' | 'failed';
  answered: number;
  current: {
    n: number;
    sentence: string;
    translation: string;
    hint: string | null;
    words: string[];
  } | null;
  result: { correct: number; passed: boolean; aspect_level: number | 'closed' } | null;
}

export interface ExerciseAnswer {
  correct: boolean;
  expected: string;
  session: ExerciseSession;
}

export interface ExerciseExplanation {
  causes: {
    title: string;
    explanation: string;
    examples: string[];
    mistakes: { n: number; sentence: string; given: string | null; expected: string }[];
  }[];
}

export type AspectState =
  | { kind: 'locked' }
  | { kind: 'available' }
  | { kind: 'in_progress'; level: number }
  | { kind: 'closed' }
  | { kind: 'above_goal' };

export interface TopicView {
  title: string;
  status: 'open' | 'in_progress' | 'closed' | 'later';
  status_label: string;
  aspects: { id: string; title: string; level: string; state: AspectState }[];
  closed: number;
  total: number;
  levels: string;
  sources: string | null;
  opens_in: string | null;
}

export interface TopicsOverview {
  book: { title: string; unit_label: string } | null;
  goal: {
    exam: string;
    level: string;
    target_date: string;
    closed: number;
    total: number;
    neededPerWeek: number;
    schedule: 'done' | 'on_track' | 'behind';
  } | null;
  recheck: { aspect_id: string; topic: string; closed_at: number; tasks: number } | null;
  topics: TopicView[];
}

export interface ReviewCard {
  uid: string;
  lemma_display: string;
  pos: string;
  gender: 'm' | 'f' | null;
  sentence: string | null;
  page: number | null;
  translation: string | null;
  deck: string;
  existing: boolean;
}

export interface ReviewQueue {
  material: { id: string; source: string } | null;
  position: number;
  total: number;
  current: ReviewCard | null;
  upcoming: { uid: string; lemma_display: string; pos: string; existing: boolean }[];
  remaining: number;
}

export type FindingGroup = 'new_topic' | 'new_aspect' | 'known' | 'above_goal' | 'not_in_catalog';

export interface Finding {
  id: number;
  group: FindingGroup;
  aspect: { id: string; title: string; topic: string; level: string; closed: boolean } | null;
  phrase: string | null;
  quote: string;
  page: number | null;
}

export interface GrammarReview {
  material: { id: string; source: string } | null;
  items: Finding[];
}

export interface ComprehensionQuestion {
  n: number;
  question: string;
  options: string[];
  given: number | null;
  answer: number | null;
  correct: boolean | null;
  quote: string | null;
  page: number | null;
}

export interface ComprehensionTest {
  id: string;
  material_id: string;
  size: number;
  status: 'active' | 'done';
  answered: number;
  correct: number | null;
  questions: ComprehensionQuestion[];
}

export interface ComprehensionAnswer {
  correct: boolean;
  test: ComprehensionTest;
}

export interface SkillNode {
  id: string;
  title: string;
  category: string;
  level: string;
  state: AspectState;
  prerequisites: string[];
  depth: number;
  isolated: boolean;
}

export interface SkillTree {
  nodes: SkillNode[];
}

export interface WordListItem {
  uid: string;
  lemma: string;
  lemma_display: string;
  pos: string;
  gender: 'm' | 'f' | null;
  translation: string | null;
  status: 'pending' | 'reviewed' | 'enriched' | 'pushed';
}

export interface Word extends WordListItem {
  sentence: string | null;
  book: string | null;
  sources: string[];
  media: ('word_audio' | 'sentence_audio' | 'image')[];
}
