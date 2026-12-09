import { extname } from 'node:path';
import { type AnkiMediaAttachment, anki } from '../adapters/anki/connect.ts';
import { getCard, getCardSources, getMedia, listByStatus, migrate } from '../core/db.ts';
import type { CardRow, MediaRow } from '../core/schema.ts';
import { resolveMediaPath } from '../lib/cache.ts';
import { log } from '../lib/log.ts';
import { deckFor } from './push.ts';

function ankiFilename(uid: string, kind: MediaRow['kind'], path: string): string {
  const ext = extname(path).slice(1) || (kind === 'image' ? 'jpg' : 'mp3');
  const suffix = kind === 'word_audio' ? 'word' : kind === 'sentence_audio' ? 'sent' : 'img';
  return `frcards_${uid}_${suffix}.${ext}`;
}

async function updateOne(card: CardRow): Promise<boolean> {
  if (!card.anki_note_id) {
    log.warn(`skip ${card.uid} (${card.lemma}) — no anki_note_id`);
    return false;
  }
  const media = getMedia(card.uid);
  const audio: AnkiMediaAttachment[] = [];
  const picture: AnkiMediaAttachment[] = [];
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

  await anki.updateNoteFields(
    card.anki_note_id,
    {
      Lemma: card.lemma,
      LemmaDisplay: card.lemma_display,
      LemmaAudio: '',
      Sentence: card.sentence ?? '',
      SentenceAudio: '',
      Image: '',
      TranslationHint: card.translation ?? '',
      PartOfSpeech: card.pos,
      Gender: card.gender ?? '',
      Source: getCardSources(card.uid).join('; '),
      Notes: card.notes ?? '',
    },
    { audio, picture },
  );
  const cards = await anki.findCards(`nid:${card.anki_note_id}`);
  await anki.changeDeck(cards, deckFor(card.book));
  return true;
}

// A local change that is not synced loses to a review made on another device in the
// meantime: Anki sync keeps the newer card, which moves it back to its old deck.
async function syncAnki(): Promise<void> {
  try {
    await anki.sync();
    console.log('Triggered AnkiWeb sync.');
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'sync failed');
  }
}

export async function updateCommand(uid?: string): Promise<void> {
  migrate();

  if (uid) {
    const card = getCard(uid);
    if (!card) {
      console.log(`No card with uid ${uid}`);
      return;
    }
    if (await updateOne(card)) {
      console.log(`Updated note ${card.anki_note_id} (${card.lemma}).`);
      await syncAnki();
    }
    return;
  }

  const pushed = listByStatus('pushed');
  if (pushed.length === 0) {
    console.log('No pushed cards to update.');
    return;
  }
  let n = 0;
  for (const card of pushed) {
    try {
      if (await updateOne(card)) n++;
    } catch (err) {
      log.warn({ uid: card.uid, err: (err as Error).message }, 'update failed');
    }
  }
  console.log(`Updated ${n}/${pushed.length} pushed cards.`);
  await syncAnki();
}
