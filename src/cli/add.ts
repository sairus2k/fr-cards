import { input, select } from '@inquirer/prompts';
import { buildUid, normalizeCandidate } from '../core/card.ts';
import { addSource, findCardByLemmaPos, migrate, upsertCard } from '../core/db.ts';
import { Candidate, PartOfSpeech } from '../core/schema.ts';

export interface AddOptions {
  lemma?: string;
  display?: string;
  pos?: string;
  gender?: string;
  sentence?: string;
  translation?: string;
  notes?: string;
  source?: string;
  book?: string;
}

export async function addCommand(opts: AddOptions): Promise<void> {
  migrate();

  // Non-interactive: when --lemma is given, take all other fields from flags only.
  const interactive = !opts.lemma;

  const lemma =
    opts.lemma ??
    (await input({ message: 'Lemma (canonical form)', validate: (v) => !!v.trim() }));
  const pos =
    (opts.pos as ReturnType<typeof PartOfSpeech.parse> | undefined) ??
    (interactive
      ? await select({
          message: 'Part of speech',
          choices: [
            { value: 'noun' as const },
            { value: 'verb' as const },
            { value: 'adj' as const },
            { value: 'adv' as const },
            { value: 'phrase' as const },
          ],
        })
      : 'noun');
  const posParsed = PartOfSpeech.parse(pos);

  let gender: 'm' | 'f' | null = null;
  if (posParsed === 'noun') {
    if (opts.gender === 'm' || opts.gender === 'f') {
      gender = opts.gender;
    } else if (interactive) {
      gender = await select<'m' | 'f' | null>({
        message: 'Gender',
        choices: [
          { value: 'm' as const, name: 'm (masculine)' },
          { value: 'f' as const, name: 'f (feminine)' },
          { value: null, name: 'unknown' },
        ],
      });
    }
  }

  const blank = (s: string | undefined) => (s && s.trim() ? s : undefined);
  const ask = async (msg: string, override: string | undefined) =>
    blank(override ?? (interactive ? await input({ message: msg, default: '' }) : ''));
  const display = await ask('Display form', opts.display);
  const sentence = await ask('Example sentence', opts.sentence);
  const translation = await ask('RU translation', opts.translation);
  const notes = await ask('Notes', opts.notes);
  const source = await ask('Source (e.g. "Alter Ego A1, p.42")', opts.source);
  const book = await ask('Book (picks the Anki subdeck)', opts.book);

  const candidate = Candidate.parse({
    lemma,
    lemma_display: display ?? lemma,
    pos: posParsed,
    gender,
    sentence: sentence ?? null,
    translation: translation ?? null,
    notes: notes ?? null,
  });
  const norm = normalizeCandidate(candidate);
  const uid = buildUid(norm.lemma, norm.pos);

  const existing = findCardByLemmaPos(norm.lemma, norm.pos);
  upsertCard({
    uid,
    lemma: norm.lemma,
    lemma_display: norm.lemma_display,
    pos: norm.pos,
    gender: norm.gender ?? null,
    sentence: norm.sentence ?? null,
    translation: norm.translation ?? null,
    notes: norm.notes ?? null,
    book: book ?? null,
    status: existing?.status ?? 'reviewed',
  });
  if (source) addSource(uid, source);

  console.log(
    existing
      ? `Updated existing card ${uid} (${norm.lemma})`
      : `Added card ${uid} (${norm.lemma}) as reviewed`,
  );
}
