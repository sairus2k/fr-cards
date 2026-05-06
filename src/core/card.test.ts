import { describe, expect, it } from 'vitest';
import { defaultLemmaDisplay, normalizeCandidate } from './card.js';

describe('defaultLemmaDisplay', () => {
  it('adds le for masculine nouns', () => {
    expect(defaultLemmaDisplay('chat', 'noun', 'm')).toBe('le chat');
  });
  it('adds la for feminine nouns', () => {
    expect(defaultLemmaDisplay('maison', 'noun', 'f')).toBe('la maison');
  });
  it('returns lemma unchanged for verbs', () => {
    expect(defaultLemmaDisplay('manger', 'verb')).toBe('manger');
  });
});

describe('normalizeCandidate', () => {
  it('lowercases lemma and trims fields', () => {
    const out = normalizeCandidate({
      lemma: '  Chat  ',
      lemma_display: '  le Chat ',
      pos: 'noun',
      gender: 'm',
      sentence: '  Le chat dort.  ',
      translation: '  кот  ',
    });
    expect(out.lemma).toBe('chat');
    expect(out.lemma_display).toBe('le Chat');
    expect(out.sentence).toBe('Le chat dort.');
    expect(out.translation).toBe('кот');
  });

  it('builds default display when missing', () => {
    const out = normalizeCandidate({
      lemma: 'maison',
      lemma_display: '',
      pos: 'noun',
      gender: 'f',
    });
    expect(out.lemma_display).toBe('la maison');
  });
});
