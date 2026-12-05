export const PROMPT = `You will be given a path to an image of a French textbook page.
Read the image, identify French vocabulary worth teaching at A1–A2 level, and return ONLY a JSON array.

Each item must conform to this TypeScript type:
{
  "lemma": string,            // canonical form: infinitive for verbs, masc. singular for nouns/adjectives, lower case
  "lemma_display": string,    // form to show on the card (e.g. "le chat", "manger")
  "pos": "noun" | "verb" | "adj" | "adv" | "phrase",
  "gender": "m" | "f" | null, // only for nouns
  "sentence": string | null,  // example from the page if useful, otherwise an A1 example
  "translation": string | null, // Russian translation, short
  "notes": string | null,      // exception, idiom, or null
  "confidence": number          // 0..1
}

Rules:
- Skip proper nouns, numbers, very rare words.
- Skip function words unless they are explicitly the subject of the page.
- Deduplicate within the page; output each lemma at most once.
- Return ONLY the JSON array. No prose, no fences.`;

// Same item schema and rules as PROMPT, applied to text instead of an image.
export const PROMPT_TEXT = PROMPT.replace(
  'You will be given a path to an image of a French textbook page.\nRead the image,',
  'You will be given French text from a textbook or another source.\nRead the text,',
);

// Claude Code reads the file by path; OpenRouter gets the file itself in the message.
export const PROMPT_ATTACHED = PROMPT.replace('a path to an image', 'an image');

export const READ_PROMPT = `You will be given a path to a photo or PDF of a French textbook page.
Transcribe all the French text on it, in reading order. Return ONLY the transcribed text. No prose, no fences.`;

export const READ_PROMPT_ATTACHED = READ_PROMPT.replace('a path to a photo', 'a photo');

export const TOC_PROMPT = `You will be given the table of contents of a French textbook and a catalog of grammar aspects.
Split it into units, in book order, and return ONLY a JSON array of:
{
  "label": string,            // as printed, e.g. "Unité 4"
  "title": string | null,     // the unit title, e.g. "Ma ville"
  "aspects": string[],        // ids of catalog aspects that the unit's grammar covers
  "unmatched": string[]       // grammar items of the unit that fit no catalog aspect, as printed
}

Use only ids from the catalog. Never invent an id; put such grammar into "unmatched".
Return ONLY the JSON array. No prose, no fences.`;
