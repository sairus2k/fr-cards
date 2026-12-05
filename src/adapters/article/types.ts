export interface Article {
  title: string;
  text: string;
}

export interface ArticleFetcher {
  /** Downloads the page and returns its main text; throws if the page cannot be fetched. */
  fetch(url: string): Promise<{ html: string }>;
}
