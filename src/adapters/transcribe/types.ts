export interface Transcriber {
  /** Transcribes French speech in the audio file to text; throws if it cannot. */
  transcribe(filePath: string): Promise<string>;
}
