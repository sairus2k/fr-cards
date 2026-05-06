#!/usr/bin/env node
import { Command } from 'commander';
import { addCommand } from './add.js';
import { enrichCommand } from './enrich.js';
import { ingestCommand } from './ingest.js';
import { pushCommand } from './push.js';
import { reviewCommand } from './review.js';
import { setupCommand } from './setup.js';
import { statusCommand } from './status.js';
import { updateCommand } from './update.js';
import { voicesCommand } from './voices.js';

const program = new Command();
program
  .name('fr-cards')
  .description('Semi-automatic Anki card builder for French (A1+).')
  .version('0.1.0');

program
  .command('setup')
  .description('Create local DB, Anki deck and note types.')
  .action(async () => {
    await setupCommand();
  });

program
  .command('status')
  .description('Show local DB and Anki state.')
  .action(async () => {
    await statusCommand();
  });

program
  .command('add')
  .description('Manually add a single card (dev / fallback flow).')
  .option('-l, --lemma <lemma>')
  .option('-d, --display <display>')
  .option('-p, --pos <pos>', 'noun|verb|adj|adv|phrase')
  .option('-g, --gender <gender>', 'm|f')
  .option('-s, --sentence <sentence>')
  .option('-t, --translation <translation>')
  .option('-n, --notes <notes>')
  .option('--source <source>')
  .action(async (opts) => {
    await addCommand(opts);
  });

program
  .command('ingest <image>')
  .description('OCR + extract candidates from a scan into pending review file.')
  .option('--source <source>', 'human-readable origin (e.g. "Alter Ego A1, p.42")')
  .action(async (image, opts) => {
    await ingestCommand(image, opts);
  });

program
  .command('review [batch-id]')
  .description('Triage candidates from a batch (defaults to most recent).')
  .action(async (batchId?: string) => {
    await reviewCommand(batchId);
  });

program
  .command('enrich')
  .description('Generate audio and images for cards that are missing them.')
  .option('--missing-only', 'skip cards that already have all their media')
  .option('--skip-images', 'do not generate images')
  .option('-u, --uid <uid>', 'enrich only the card with this uid')
  .option('--limit <n>', 'process at most N cards', (v) => Number.parseInt(v, 10))
  .action(async (opts) => {
    await enrichCommand(opts);
  });

program
  .command('push')
  .description('Send reviewed/enriched cards to Anki via AnkiConnect.')
  .option('--dry-run', 'list notes that would be pushed without sending them')
  .option('--no-sync', 'skip AnkiWeb sync after push')
  .action(async (opts) => {
    await pushCommand(opts);
  });

program
  .command('update [uid]')
  .description('Re-send fields and media of pushed cards to Anki (all pushed cards if no uid).')
  .action(async (uid?: string) => {
    await updateCommand(uid);
  });

program
  .command('voices')
  .description('List ElevenLabs voices accessible to ELEVENLABS_API_KEY.')
  .action(async () => {
    await voicesCommand();
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
