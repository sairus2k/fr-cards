import { execa } from 'execa';

const FILTER_CHAIN =
  'afftdn=nf=-35,' +
  'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.05:detection=rms:window=0.05,' +
  'areverse,' +
  'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.05:detection=rms:window=0.05,' +
  'areverse,' +
  'loudnorm=I=-16:TP=-1.5:LRA=11';

export async function cleanForvoAudio(input: Buffer): Promise<Buffer> {
  const result = await execa(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-hide_banner',
      '-i',
      'pipe:0',
      '-af',
      FILTER_CHAIN,
      '-ac',
      '1',
      '-c:a',
      'libmp3lame',
      '-q:a',
      '4',
      '-f',
      'mp3',
      'pipe:1',
    ],
    { input, encoding: 'buffer' },
  );
  return result.stdout as Buffer;
}
