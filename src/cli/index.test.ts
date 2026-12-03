import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./add.ts', () => ({ addCommand: vi.fn() }));
vi.mock('./clean-audio.ts', () => ({ cleanAudioCommand: vi.fn() }));
vi.mock('./enrich.ts', () => ({ enrichCommand: vi.fn() }));
vi.mock('./ingest.ts', () => ({ ingestCommand: vi.fn() }));
vi.mock('./push.ts', () => ({ pushCommand: vi.fn() }));
vi.mock('./review.ts', () => ({ reviewCommand: vi.fn() }));
vi.mock('./setup.ts', () => ({ setupCommand: vi.fn() }));
vi.mock('./status.ts', () => ({ statusCommand: vi.fn() }));
vi.mock('./update.ts', () => ({ updateCommand: vi.fn() }));
vi.mock('./voices.ts', () => ({ voicesCommand: vi.fn() }));

const originalArgv = process.argv;

afterEach(() => {
  process.argv = originalArgv;
  vi.clearAllMocks();
  vi.resetModules();
});

const modules: Record<string, [string, string]> = {
  setup: ['./setup.ts', 'setupCommand'],
  status: ['./status.ts', 'statusCommand'],
  add: ['./add.ts', 'addCommand'],
  ingest: ['./ingest.ts', 'ingestCommand'],
  review: ['./review.ts', 'reviewCommand'],
  enrich: ['./enrich.ts', 'enrichCommand'],
  push: ['./push.ts', 'pushCommand'],
  update: ['./update.ts', 'updateCommand'],
  'clean-audio': ['./clean-audio.ts', 'cleanAudioCommand'],
  voices: ['./voices.ts', 'voicesCommand'],
};

/** Runs the CLI entry point with argv and returns the arguments the command's action received. */
async function parse(...argv: string[]): Promise<unknown[]> {
  const [path, name] = modules[argv[0] as string] as [string, string];
  process.argv = ['node', 'fr-cards', ...argv];
  await import('./index.ts');
  const command = (await import(path))[name] as ReturnType<typeof vi.fn>;
  await vi.waitFor(() => expect(command).toHaveBeenCalledOnce());
  return command.mock.calls[0] as unknown[];
}

describe('CLI parsing: README quick start', () => {
  it('setup', async () => {
    expect(await parse('setup')).toEqual([]);
  });

  it('add with short flags', async () => {
    expect(
      await parse(
        'add',
        '-l',
        'chat',
        '-p',
        'noun',
        '-g',
        'm',
        '-s',
        'Le chat dort.',
        '-t',
        'кот',
        '--source',
        'test',
      ),
    ).toEqual([
      {
        lemma: 'chat',
        pos: 'noun',
        gender: 'm',
        sentence: 'Le chat dort.',
        translation: 'кот',
        source: 'test',
      },
    ]);
  });

  it('enrich', async () => {
    expect(await parse('enrich')).toEqual([{}]);
  });

  it('push syncs by default', async () => {
    expect(await parse('push')).toEqual([{ sync: true }]);
  });

  it('ingest with --book and --source', async () => {
    expect(
      await parse(
        'ingest',
        'scans/page-42.jpg',
        '--book',
        'Alter Ego A1',
        '--source',
        'Alter Ego A1, p.42',
      ),
    ).toEqual(['scans/page-42.jpg', { book: 'Alter Ego A1', source: 'Alter Ego A1, p.42' }]);
  });

  it('review without a batch id', async () => {
    expect(await parse('review')).toEqual([undefined, {}]);
  });

  it('status', async () => {
    expect(await parse('status')).toEqual([]);
  });
});

describe('CLI parsing: remaining flags', () => {
  it('add with the other flags', async () => {
    expect(
      await parse(
        'add',
        '--lemma',
        'chat',
        '-d',
        'le chat',
        '-n',
        'idiom',
        '--book',
        'Albert et Folio',
      ),
    ).toEqual([{ lemma: 'chat', display: 'le chat', notes: 'idiom', book: 'Albert et Folio' }]);
  });

  it('review with a batch id and --accept-all', async () => {
    expect(await parse('review', 'BATCH1', '--accept-all')).toEqual([
      'BATCH1',
      { acceptAll: true },
    ]);
  });

  it('enrich with every flag, --limit as a number', async () => {
    expect(
      await parse('enrich', '--missing-only', '--skip-images', '-u', 'abc123', '--limit', '5'),
    ).toEqual([{ missingOnly: true, skipImages: true, uid: 'abc123', limit: 5 }]);
  });

  it('push with --dry-run and --no-sync', async () => {
    expect(await parse('push', '--dry-run', '--no-sync')).toEqual([{ dryRun: true, sync: false }]);
  });

  it('update with a uid', async () => {
    expect(await parse('update', 'abc123')).toEqual(['abc123']);
  });

  it('update without a uid', async () => {
    expect(await parse('update')).toEqual([undefined]);
  });

  it('clean-audio --force', async () => {
    expect(await parse('clean-audio', '--force')).toEqual([{ force: true }]);
  });

  it('voices', async () => {
    expect(await parse('voices')).toEqual([]);
  });
});
