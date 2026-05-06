import { forvoWordAudio } from '../adapters/audio/forvo.js';
import { pickSentenceTts, pickWordTtsFallback } from '../adapters/audio/index.js';
import { fluxImage } from '../adapters/images/flux.js';
import { openaiImage } from '../adapters/images/openai.js';
import type { ImageProvider } from '../adapters/images/types.js';
import {
  getCard,
  getMediaByKind,
  listByStatus,
  migrate,
  recordMedia,
  setStatus,
} from '../core/db.js';
import type { CardRow, MediaKind } from '../core/schema.js';
import { config } from '../lib/config.js';
import { log } from '../lib/log.js';

export interface EnrichOptions {
  missingOnly?: boolean;
  skipImages?: boolean;
  uid?: string;
  limit?: string | number;
}

function pickImageProvider(): ImageProvider | null {
  switch (config.imageProvider) {
    case 'flux':
      return fluxImage;
    case 'openai':
      return openaiImage;
    case 'none':
      return null;
    default:
      log.warn({ provider: config.imageProvider }, 'unknown image provider, skipping images');
      return null;
  }
}

export async function enrichCommand(opts: EnrichOptions): Promise<void> {
  migrate();
  let cards: CardRow[];
  if (opts.uid) {
    const card = getCard(opts.uid);
    if (!card) {
      console.log(`No card with uid ${opts.uid}`);
      return;
    }
    cards = [card];
  } else {
    // Include pushed cards too — we can backfill media that was missing at push time
    // and `update` will re-send the new media to Anki afterwards.
    cards = [
      ...listByStatus('reviewed'),
      ...listByStatus('enriched'),
      ...listByStatus('pushed'),
    ];
  }
  const limit = opts.limit != null ? Number(opts.limit) : null;
  if (limit != null && Number.isFinite(limit)) cards = cards.slice(0, limit);
  if (cards.length === 0) {
    console.log('Nothing to enrich.');
    return;
  }

  const imageProvider = opts.skipImages ? null : pickImageProvider();
  const sentenceTts = pickSentenceTts();
  const wordTtsFallback = pickWordTtsFallback();

  for (const card of cards) {
    const needs = neededMedia(card, !!imageProvider);
    if (opts.missingOnly && needs.length === 0) continue;

    let progressed = false;

    if (needs.includes('word_audio')) {
      try {
        const forvo = await forvoWordAudio.fetch(card.lemma);
        const result = forvo ?? (await wordTtsFallback.fetch(card.lemma));
        recordMedia({
          card_uid: card.uid,
          kind: 'word_audio',
          hash: result.hash,
          path: result.path,
          provider: result.provider,
        });
        progressed = true;
      } catch (err) {
        log.warn({ uid: card.uid, err: (err as Error).message }, 'word_audio failed');
      }
    }

    if (needs.includes('sentence_audio') && card.sentence) {
      try {
        const result = await sentenceTts.fetch(card.sentence);
        recordMedia({
          card_uid: card.uid,
          kind: 'sentence_audio',
          hash: result.hash,
          path: result.path,
          provider: result.provider,
        });
        progressed = true;
      } catch (err) {
        log.warn({ uid: card.uid, err: (err as Error).message }, 'sentence_audio failed');
      }
    }

    if (needs.includes('image') && imageProvider) {
      try {
        const result = await imageProvider.generate({
          lemma: card.lemma,
          pos: card.pos,
          hint: card.translation,
        });
        recordMedia({
          card_uid: card.uid,
          kind: 'image',
          hash: result.hash,
          path: result.path,
          provider: result.provider,
        });
        progressed = true;
      } catch (err) {
        log.warn({ uid: card.uid, err: (err as Error).message }, 'image failed');
      }
    }

    const after = neededMedia(card, !!imageProvider);
    if (after.length === 0 && card.status !== 'pushed') {
      setStatus(card.uid, 'enriched');
    }
    if (progressed) {
      console.log(`enriched ${card.uid} ${card.lemma}`);
    }
  }
}

function neededMedia(card: CardRow, withImages: boolean): MediaKind[] {
  const out: MediaKind[] = [];
  if (!getMediaByKind(card.uid, 'word_audio')) out.push('word_audio');
  if (card.sentence && !getMediaByKind(card.uid, 'sentence_audio')) out.push('sentence_audio');
  if (withImages && !getMediaByKind(card.uid, 'image')) out.push('image');
  return out;
}
