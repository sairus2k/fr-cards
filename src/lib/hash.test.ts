import { describe, expect, it } from 'vitest';
import { sha1, uidFor } from './hash.ts';

describe('sha1', () => {
  it('produces stable hex digest', () => {
    expect(sha1('chat')).toBe('7ecde348ff9cda2c3ba69a0c4543365039d0d65b');
  });
});

describe('uidFor', () => {
  it('is deterministic and 12 chars long', () => {
    const a = uidFor('chat', 'noun');
    const b = uidFor('chat', 'noun');
    expect(a).toBe(b);
    expect(a).toHaveLength(12);
  });

  it('differs by lemma', () => {
    expect(uidFor('chat', 'noun')).not.toBe(uidFor('chien', 'noun'));
  });

  it('differs by part of speech', () => {
    expect(uidFor('manger', 'verb')).not.toBe(uidFor('manger', 'noun'));
  });

  it('is case insensitive', () => {
    expect(uidFor('Chat', 'Noun')).toBe(uidFor('chat', 'noun'));
  });
});
