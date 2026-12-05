import { config } from '../../lib/config.ts';

export interface AnkiNoteFields {
  [field: string]: string;
}

export interface AnkiMediaAttachment {
  /** Local absolute path to the file. AnkiConnect supports `path` to read local files. */
  path: string;
  /** Filename used inside Anki's media collection. */
  filename: string;
  /** Field names this attachment should appear in. */
  fields: string[];
}

export interface AddNoteInput {
  deckName: string;
  modelName: string;
  fields: AnkiNoteFields;
  tags?: string[];
  audio?: AnkiMediaAttachment[];
  picture?: AnkiMediaAttachment[];
  options?: {
    allowDuplicate?: boolean;
    duplicateScope?: 'deck' | 'collection';
  };
}

export interface AnkiCardInfo {
  cardId: number;
  /** Id of the note the card belongs to. */
  note: number;
  lapses: number;
}

export class AnkiConnectError extends Error {
  readonly action?: string;

  constructor(message: string, action?: string) {
    super(message);
    this.name = 'AnkiConnectError';
    this.action = action;
  }
}

interface InvokeResponse<T> {
  result: T;
  error: string | null;
}

async function invoke<T>(action: string, params: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(config.ankiConnectUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, version: 6, params }),
    });
  } catch (err) {
    throw new AnkiConnectError(
      `Failed to reach AnkiConnect at ${config.ankiConnectUrl}: ${(err as Error).message}. Is Anki running with AnkiConnect installed?`,
      action,
    );
  }
  if (!res.ok) {
    throw new AnkiConnectError(`AnkiConnect HTTP ${res.status}`, action);
  }
  const body = (await res.json()) as InvokeResponse<T>;
  if (body.error) throw new AnkiConnectError(body.error, action);
  return body.result;
}

export const anki = {
  async ping(): Promise<number> {
    return invoke<number>('version');
  },

  async deckNames(): Promise<string[]> {
    return invoke<string[]>('deckNames');
  },

  async createDeck(name: string): Promise<number> {
    return invoke<number>('createDeck', { deck: name });
  },

  async modelNames(): Promise<string[]> {
    return invoke<string[]>('modelNames');
  },

  async createModel(params: {
    modelName: string;
    inOrderFields: string[];
    css?: string;
    isCloze?: boolean;
    cardTemplates: { Name: string; Front: string; Back: string }[];
  }): Promise<unknown> {
    return invoke('createModel', params);
  },

  async canAddNotes(notes: AddNoteInput[]): Promise<boolean[]> {
    return invoke<boolean[]>('canAddNotes', { notes });
  },

  async addNotes(notes: AddNoteInput[]): Promise<(number | null)[]> {
    return invoke<(number | null)[]>('addNotes', { notes });
  },

  async addNote(note: AddNoteInput): Promise<number> {
    return invoke<number>('addNote', { note });
  },

  async updateNoteFields(
    noteId: number,
    fields: AnkiNoteFields,
    media?: { audio?: AnkiMediaAttachment[]; picture?: AnkiMediaAttachment[] },
  ): Promise<null> {
    return invoke<null>('updateNoteFields', {
      note: { id: noteId, fields, ...(media ?? {}) },
    });
  },

  async findNotes(query: string): Promise<number[]> {
    return invoke<number[]>('findNotes', { query });
  },

  async findCards(query: string): Promise<number[]> {
    return invoke<number[]>('findCards', { query });
  },

  async cardsInfo(cards: number[]): Promise<AnkiCardInfo[]> {
    return invoke<AnkiCardInfo[]>('cardsInfo', { cards });
  },

  async updateModelTemplates(
    modelName: string,
    templates: Record<string, { Front: string; Back: string }>,
  ): Promise<null> {
    return invoke<null>('updateModelTemplates', { model: { name: modelName, templates } });
  },

  /** Moves cards (not notes) to a deck, creating it if missing; scheduling is kept. */
  async changeDeck(cards: number[], deck: string): Promise<null> {
    return invoke<null>('changeDeck', { cards, deck });
  },

  async storeMediaFile(filename: string, path: string): Promise<string> {
    return invoke<string>('storeMediaFile', { filename, path });
  },

  async sync(): Promise<null> {
    return invoke<null>('sync');
  },
};
