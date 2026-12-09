import { extname } from 'node:path';
import { type AddNoteInput, type AnkiMediaAttachment, anki } from '../adapters/anki/connect.ts';
import {
  getCardSources,
  getMedia,
  listByStatus,
  migrate,
  setAnkiNoteId,
  setStatus,
} from '../core/db.ts';
import type { CardRow, MediaRow } from '../core/schema.ts';
import { resolveMediaPath } from '../lib/cache.ts';
import { config } from '../lib/config.ts';
import { log } from '../lib/log.ts';

export interface PushOptions {
  dryRun?: boolean;
  noSync?: boolean;
}

export function deckFor(book: string | null): string {
  return book ? `${config.ankiDeck}::${book}` : config.ankiDeck;
}

function ankiFilename(uid: string, kind: MediaRow['kind'], path: string): string {
  const ext = extname(path).slice(1) || (kind === 'image' ? 'jpg' : 'mp3');
  const suffix = kind === 'word_audio' ? 'word' : kind === 'sentence_audio' ? 'sent' : 'img';
  return `frcards_${uid}_${suffix}.${ext}`;
}

function buildNote(card: CardRow, media: MediaRow[], sources: string[]): AddNoteInput {
  const audio: AnkiMediaAttachment[] = [];
  const picture: AnkiMediaAttachment[] = [];
  const fields: Record<string, string> = {
    UID: card.uid,
    Lemma: card.lemma,
    LemmaDisplay: card.lemma_display,
    LemmaAudio: '',
    Sentence: card.sentence ?? '',
    SentenceAudio: '',
    Image: '',
    TranslationHint: card.translation ?? '',
    PartOfSpeech: card.pos,
    Gender: card.gender ?? '',
    Source: sources.join('; '),
    Notes: card.notes ?? '',
  };

  for (const m of media) {
    const fname = ankiFilename(card.uid, m.kind, m.path);
    if (m.kind === 'word_audio') {
      audio.push({ path: resolveMediaPath(m.path), filename: fname, fields: ['LemmaAudio'] });
    } else if (m.kind === 'sentence_audio') {
      audio.push({ path: resolveMediaPath(m.path), filename: fname, fields: ['SentenceAudio'] });
    } else if (m.kind === 'image') {
      picture.push({ path: resolveMediaPath(m.path), filename: fname, fields: ['Image'] });
    }
  }

  return {
    deckName: deckFor(card.book),
    modelName: config.ankiVocabModel,
    fields,
    tags: ['fr-cards', `pos:${card.pos}`],
    audio,
    picture,
    options: { allowDuplicate: false, duplicateScope: 'deck' },
  };
}

export async function pushCommand(opts: PushOptions): Promise<void> {
  migrate();
  const cards = [...listByStatus('reviewed'), ...listByStatus('enriched')];
  if (cards.length === 0) {
    console.log('Nothing to push.');
    return;
  }

  const notes = cards.map((c) => buildNote(c, getMedia(c.uid), getCardSources(c.uid)));

  if (opts.dryRun) {
    console.log(`Dry run: would push ${notes.length} notes.`);
    for (const n of notes) {
      console.log(
        `  - ${n.fields.Lemma}  deck=${n.deckName} audio=${n.audio?.length ?? 0} pic=${n.picture?.length ?? 0}`,
      );
    }
    return;
  }

  await anki.ping();
  // AnkiConnect rejects notes whose deck does not exist yet; createDeck is a no-op for existing ones.
  for (const deck of new Set(notes.map((n) => n.deckName))) await anki.createDeck(deck);
  const can = await anki.canAddNotes(notes);
  const acceptable = notes.filter((_, i) => can[i]);
  const acceptableCards = cards.filter((_, i) => can[i]);
  const rejected = cards.filter((_, i) => !can[i]);
  for (const r of rejected) {
    log.warn(`anki rejected ${r.uid} (${r.lemma}) — likely duplicate or missing field`);
  }
  if (acceptable.length === 0) {
    console.log('No notes acceptable to Anki.');
    return;
  }

  const ids = await anki.addNotes(acceptable);
  let pushed = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const card = acceptableCards[i];
    if (!card) continue;
    if (id == null) {
      log.warn(`failed to add ${card.uid}`);
      continue;
    }
    setAnkiNoteId(card.uid, id);
    setStatus(card.uid, 'pushed');
    pushed++;
  }
  console.log(`Pushed ${pushed} notes.`);

  if (!opts.noSync) {
    try {
      await anki.sync();
      console.log('Triggered AnkiWeb sync.');
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'sync failed');
    }
  }
}
