import type { anki as ankiConnect } from '../adapters/anki/connect.ts';
import { vocabModel } from '../adapters/anki/templates.ts';
import type { HintWriter } from '../adapters/hints/types.ts';
import { log } from '../lib/log.ts';
import { getDb } from './db.ts';
import type { CardRow } from './schema.ts';

export const HARD_WORD_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export type LapseSource = Pick<
  typeof ankiConnect,
  'sync' | 'findCards' | 'cardsInfo' | 'updateNoteFields' | 'updateModelTemplates'
>;

export interface HardWord {
  uid: string;
  lemma_display: string;
  lapses: number;
  hint: string;
  chosen_at: number;
  /** False while the hint has not reached the card in Anki. */
  pushed: boolean;
}

/** The word chosen last, read from the database only, so it shows even when Anki is down. */
export function latestHardWord(): HardWord | null {
  const row = getDb()
    .prepare(
      `SELECT c.uid, c.lemma_display, h.lapses, h.hint, h.chosen_at, h.pushed_at IS NOT NULL AS pushed
       FROM hard_words h JOIN cards c ON c.uid = h.card_uid
       ORDER BY h.chosen_at DESC LIMIT 1`,
    )
    .get() as (Omit<HardWord, 'pushed'> & { pushed: number }) | undefined;
  return row ? { ...row, pushed: !!row.pushed } : null;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function pushHint(card: CardRow, anki: LapseSource): Promise<void> {
  if (card.anki_note_id == null) return;
  // Cards pushed before Notes was on the back of the template would hide the hint.
  await anki.updateModelTemplates(
    vocabModel.modelName,
    Object.fromEntries(
      vocabModel.cardTemplates.map((t) => [t.Name, { Front: t.Front, Back: t.Back }]),
    ),
  );
  await anki.updateNoteFields(card.anki_note_id, {
    Notes: escapeHtml(card.notes ?? '').replace(/\n/g, '<br>'),
  });
  getDb()
    .prepare('UPDATE hard_words SET pushed_at = ? WHERE card_uid = ?')
    .run(Date.now(), card.uid);
}

async function pushUnpushed(anki: LapseSource): Promise<void> {
  const cards = getDb()
    .prepare(
      `SELECT c.* FROM hard_words h JOIN cards c ON c.uid = h.card_uid WHERE h.pushed_at IS NULL`,
    )
    .all() as CardRow[];
  for (const card of cards) await pushHint(card, anki);
}

/** Lapses of the pushed cards that have no hint yet, summed over the note's cards, most first. */
async function lapsedCards(anki: LapseSource): Promise<{ card: CardRow; lapses: number }[]> {
  // The headless instance holds the reviews done on the phone only after it has synced.
  await anki.sync().catch((err: Error) => log.warn({ err: err.message }, 'anki sync failed'));
  const ids = await anki.findCards('tag:fr-cards prop:lapses>0');
  const byNote = new Map<number, number>();
  for (const info of ids.length > 0 ? await anki.cardsInfo(ids) : []) {
    byNote.set(info.note, (byNote.get(info.note) ?? 0) + info.lapses);
  }
  const candidates = getDb()
    .prepare(
      `SELECT * FROM cards WHERE anki_note_id IS NOT NULL
       AND uid NOT IN (SELECT card_uid FROM hard_words)`,
    )
    .all() as CardRow[];
  return candidates
    .map((card) => ({ card, lapses: byNote.get(card.anki_note_id as number) ?? 0 }))
    .filter((c) => c.lapses > 0)
    .sort((a, b) => b.lapses - a.lapses || a.card.created_at - b.card.created_at);
}

/**
 * Once a week picks the word with the most Anki lapses that has no hint yet, has the LLM write a
 * hint and puts it on the card's back. Anki or the LLM failing leaves the last word in place and
 * is retried on the next call; a hint that did not reach Anki is pushed again then.
 */
export async function refreshHardWord(
  anki: LapseSource,
  hints: HintWriter,
  now = Date.now(),
): Promise<void> {
  try {
    await pushUnpushed(anki);
    const last = latestHardWord();
    if (last && now - last.chosen_at < HARD_WORD_PERIOD_MS) return;

    const [top] = await lapsedCards(anki);
    if (!top) return;
    const { card, lapses } = top;
    const hint = await hints.write({
      lemma_display: card.lemma_display,
      pos: card.pos,
      translation: card.translation,
      sentence: card.sentence,
    });
    const notes = [card.notes, hint].filter(Boolean).join('\n');
    const db = getDb();
    db.transaction(() => {
      db.prepare('UPDATE cards SET notes = ?, updated_at = ? WHERE uid = ?').run(
        notes,
        now,
        card.uid,
      );
      db.prepare(
        'INSERT INTO hard_words (card_uid, lapses, hint, chosen_at) VALUES (?, ?, ?, ?)',
      ).run(card.uid, lapses, hint, now);
    })();
    await pushUnpushed(anki);
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'hard word of the week not refreshed');
  }
}
