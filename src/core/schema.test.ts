import { describe, expect, it } from 'vitest';
import { Candidate, CandidateList, PartOfSpeech } from './schema.ts';

const valid = { lemma: 'chat', lemma_display: 'le chat', pos: 'noun' };

function rejectedPaths(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[] }[] };
}) {
  expect(result.success).toBe(false);
  return result.error?.issues.map((i) => i.path.join('.'));
}

describe('Candidate', () => {
  it('accepts the minimal fields and leaves the optional ones absent', () => {
    expect(Candidate.parse(valid)).toEqual(valid);
  });

  it('accepts every field, with nulls where allowed', () => {
    const full = {
      ...valid,
      gender: 'm',
      sentence: 'Le chat dort.',
      translation: 'кот',
      notes: null,
      source: 'Alter Ego A1, p.42',
      confidence: 0.9,
    };
    expect(Candidate.parse(full)).toEqual(full);
    expect(
      Candidate.parse({ ...valid, gender: null, sentence: null, translation: null, source: null }),
    ).toMatchObject({ gender: null, sentence: null, translation: null, source: null });
  });

  it('accepts confidence at both bounds', () => {
    expect(Candidate.parse({ ...valid, confidence: 0 }).confidence).toBe(0);
    expect(Candidate.parse({ ...valid, confidence: 1 }).confidence).toBe(1);
  });

  it('accepts a padded lemma and lemma_display and trims them', () => {
    expect(Candidate.parse({ ...valid, lemma: '  chat ', lemma_display: ' le chat  ' })).toEqual(
      valid,
    );
  });

  it('drops unknown keys, such as the extra fields an OCR model may add', () => {
    expect(Candidate.parse({ ...valid, frequency: 'high' })).toEqual(valid);
  });

  it.each([
    ['missing lemma', { lemma_display: 'le chat', pos: 'noun' }, ['lemma']],
    ['empty lemma', { ...valid, lemma: '' }, ['lemma']],
    ['empty lemma_display', { ...valid, lemma_display: '' }, ['lemma_display']],
    ['whitespace-only lemma', { ...valid, lemma: '   ' }, ['lemma']],
    ['whitespace-only lemma_display', { ...valid, lemma_display: ' \t' }, ['lemma_display']],
    ['unknown part of speech', { ...valid, pos: 'pronoun' }, ['pos']],
    ['unknown gender', { ...valid, gender: 'n' }, ['gender']],
    ['confidence below 0', { ...valid, confidence: -0.1 }, ['confidence']],
    ['confidence above 1', { ...valid, confidence: 1.5 }, ['confidence']],
    ['confidence as a string', { ...valid, confidence: '0.9' }, ['confidence']],
    ['sentence of the wrong type', { ...valid, sentence: 42 }, ['sentence']],
  ])('rejects %s', (_label, input, paths) => {
    expect(rejectedPaths(Candidate.safeParse(input))).toEqual(paths);
  });

  it('rejects input that is not an object', () => {
    expect(rejectedPaths(Candidate.safeParse('chat'))).toEqual(['']);
  });
});

describe('CandidateList', () => {
  it('accepts an array of candidates', () => {
    expect(CandidateList.parse([valid, { ...valid, lemma: 'chien' }])).toHaveLength(2);
  });

  it('rejects a non-array, such as a single object from the OCR model', () => {
    expect(rejectedPaths(CandidateList.safeParse(valid))).toEqual(['']);
  });

  it('points at the invalid item by index', () => {
    expect(rejectedPaths(CandidateList.safeParse([valid, { ...valid, pos: 'x' }]))).toEqual([
      '1.pos',
    ]);
  });
});

describe('PartOfSpeech', () => {
  it('accepts the known values and rejects others', () => {
    for (const pos of ['noun', 'verb', 'adj', 'adv', 'phrase']) {
      expect(PartOfSpeech.parse(pos)).toBe(pos);
    }
    expect(PartOfSpeech.safeParse('Noun').success).toBe(false);
  });
});
