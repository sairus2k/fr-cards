import { anki } from '../adapters/anki/connect.ts';
import { counts, mediaCoverage, migrate } from '../core/db.ts';
import { config } from '../lib/config.ts';

export async function statusCommand(): Promise<void> {
  migrate();
  const c = counts();
  console.log('Local DB:');
  console.log(`  pending:  ${c.pending}`);
  console.log(`  reviewed: ${c.reviewed}`);
  console.log(`  enriched: ${c.enriched}`);
  console.log(`  pushed:   ${c.pushed}`);

  const m = mediaCoverage();
  if (m.totalCards > 0) {
    console.log('Media coverage:');
    console.log(`  word audio:     ${m.wordAudio}/${m.totalCards}`);
    console.log(
      `  sentence audio: ${m.sentenceAudio}/${m.cardsWithSentence}` +
        (m.cardsWithSentence < m.totalCards
          ? ` (${m.totalCards - m.cardsWithSentence} cards have no sentence)`
          : ''),
    );
    console.log(`  image:          ${m.image}/${m.totalCards}`);
    console.log(`  fully enriched: ${m.fullyEnriched}/${m.totalCards}`);
  }

  try {
    const v = await anki.ping();
    const inDeck = await anki.findNotes(`deck:"${config.ankiDeck}"`);
    console.log(
      `Anki: connected (AnkiConnect v${v}), ${inDeck.length} notes in "${config.ankiDeck}"`,
    );
  } catch (err) {
    console.log(`Anki: unreachable (${(err as Error).message})`);
  }
}
