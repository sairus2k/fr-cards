import { mkdirSync } from 'node:fs';
import { anki } from '../adapters/anki/connect.ts';
import { clozeModel, vocabModel } from '../adapters/anki/templates.ts';
import { migrate } from '../core/db.ts';
import { config } from '../lib/config.ts';

export async function setupCommand(): Promise<void> {
  console.log('Creating local data directories...');
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(config.mediaDir, { recursive: true });
  mkdirSync(config.pendingDir, { recursive: true });
  mkdirSync(`${config.mediaDir}/audio/words`, { recursive: true });
  mkdirSync(`${config.mediaDir}/audio/sentences`, { recursive: true });
  mkdirSync(`${config.mediaDir}/images`, { recursive: true });

  console.log('Running migrations...');
  migrate();

  console.log(`Pinging AnkiConnect at ${config.ankiConnectUrl}...`);
  const version = await anki.ping();
  console.log(`  AnkiConnect v${version} reachable.`);

  const decks = await anki.deckNames();
  if (!decks.includes(config.ankiDeck)) {
    console.log(`Creating deck "${config.ankiDeck}"...`);
    await anki.createDeck(config.ankiDeck);
  } else {
    console.log(`Deck "${config.ankiDeck}" already exists.`);
  }

  const models = await anki.modelNames();
  if (!models.includes(vocabModel.modelName)) {
    console.log(`Creating model "${vocabModel.modelName}"...`);
    await anki.createModel(vocabModel);
  } else {
    console.log(`Model "${vocabModel.modelName}" already exists.`);
  }
  if (!models.includes(clozeModel.modelName)) {
    console.log(`Creating cloze model "${clozeModel.modelName}"...`);
    await anki.createModel(clozeModel);
  } else {
    console.log(`Model "${clozeModel.modelName}" already exists.`);
  }

  console.log('Setup complete.');
}
