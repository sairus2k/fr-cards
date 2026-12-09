#!/usr/bin/env node
import { Command } from 'commander';
import { addCommand } from './add.ts';
import { cleanAudioCommand } from './clean-audio.ts';
import { enrichCommand } from './enrich.ts';
import { goalSetCommand, goalShowCommand } from './goal.ts';
import { ingestCommand } from './ingest.ts';
import { pushCommand } from './push.ts';
import { reviewCommand } from './review.ts';
import { setupCommand } from './setup.ts';
import { statusCommand } from './status.ts';
import { updateCommand } from './update.ts';
import { voicesCommand } from './voices.ts';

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
  .option('--book <book>', `book title; the card goes to the "<ANKI_DECK>::<book>" subdeck`)
  .action(async (opts) => {
    await addCommand(opts);
  });

program
  .command('ingest <file>')
  .description(
    'Extract candidates from a page image (.jpg, .png…) or a plain-text .txt file into a pending review file.',
  )
  .option('--source <source>', 'human-readable origin (e.g. "Alter Ego A1, p.42")')
  .option('--book <book>', `book title; new cards go to the "<ANKI_DECK>::<book>" subdeck`)
  .addHelpText(
    'after',
    `
Examples:
  fr-cards ingest scans/page-42.jpg --book "Alter Ego A1" --source "Alter Ego A1, p.42"
  fr-cards ingest scans/chapter-1.txt --book "Rémi" --source "Rémi, ch. 1"`,
  )
  .action(async (file, opts) => {
    await ingestCommand(file, opts);
  });

program
  .command('review [batch-id]')
  .description('Triage candidates from a batch (defaults to most recent).')
  .option(
    '--accept-all',
    'accept every undecided candidate without prompting (existing cards get the source merged)',
  )
  .action(async (batchId: string | undefined, opts) => {
    await reviewCommand(batchId, opts);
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
  .description(
    'Re-send fields and media of pushed cards to Anki and move them to their book deck (all pushed cards if no uid).',
  )
  .action(async (uid?: string) => {
    await updateCommand(uid);
  });

program
  .command('clean-audio')
  .description('Re-process already-cached Forvo word audio with ffmpeg trim + denoise.')
  .option('--force', 're-clean even files marked as already cleaned')
  .action(async (opts) => {
    await cleanAudioCommand(opts);
  });

program
  .command('voices')
  .description('List ElevenLabs voices accessible to ELEVENLABS_API_KEY.')
  .action(async () => {
    await voicesCommand();
  });

const goal = program.command('goal').description('Grammar goal: target CEFR level and date.');
goal
  .command('set')
  .description('Set the target level, exam label and date.')
  .requiredOption('-l, --level <level>', 'A1|A2|B1')
  .requiredOption('-d, --date <date>', 'target date, YYYY-MM-DD')
  .option('-e, --exam <exam>', 'exam label (default: "DELF <level>")')
  .action((opts) => {
    goalSetCommand(opts);
  });
goal
  .command('show')
  .description('Show the goal and progress against it.')
  .action(() => {
    goalShowCommand();
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
