import { createHash } from 'node:crypto';

export function sha1(input: string): string {
  return createHash('sha1').update(input, 'utf8').digest('hex');
}

export function uidFor(lemma: string, pos: string): string {
  return sha1(`${lemma.toLowerCase()}:${pos.toLowerCase()}`).slice(0, 12);
}
