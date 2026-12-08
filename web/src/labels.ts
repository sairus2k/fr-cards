export const POS: Record<string, string> = {
  noun: 'nom',
  verb: 'verbe',
  adj: 'adjectif',
  adv: 'adverbe',
  phrase: 'locution',
};

export const GENDER = { m: 'masculin', f: 'féminin' };

export const STATUS: Record<string, string> = {
  pending: 'на ревью',
  reviewed: 'ждёт отправки',
  enriched: 'ждёт отправки',
  pushed: 'в Anki',
};
