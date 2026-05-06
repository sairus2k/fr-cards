export interface ImageResult {
  path: string;
  provider: string;
  hash: string;
}

export interface ImageRequest {
  lemma: string;
  pos: string;
  hint?: string | null;
}

export interface ImageProvider {
  readonly id: string;
  generate(req: ImageRequest): Promise<ImageResult>;
}

export function buildPrompt(req: ImageRequest): string {
  const subject = req.hint?.trim() || req.lemma;
  return `simple flat illustration of "${subject}", white background, clear, no text, no labels, single concept, centered`;
}
