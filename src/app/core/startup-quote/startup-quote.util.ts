/** A quote has an author (`by`), a tip has a `title`. */
export interface StartupQuote {
  text: string;
  by?: string;
  title?: string;
}

export interface StartupQuoteList {
  /** Goes up with every change, so the newest list wins. */
  revision: number;
  quotes: StartupQuote[];
}

const MAX_QUOTES = 1000;
const MAX_TEXT = 220;
const MAX_LABEL = 80;

const isText = (value: unknown, maxLength: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;

/** The list is remote input: null unless every entry fits the startup screen. */
export const parseStartupQuotes = (value: unknown): StartupQuoteList | null => {
  const { revision, quotes } = (value ?? {}) as Partial<StartupQuoteList>;
  if (
    !Number.isSafeInteger(revision) ||
    !Array.isArray(quotes) ||
    !quotes.length ||
    quotes.length > MAX_QUOTES
  ) {
    return null;
  }
  const parsed: StartupQuote[] = [];
  for (const entry of quotes as (Partial<StartupQuote> | null)[]) {
    if (!isText(entry?.text, MAX_TEXT)) {
      return null;
    }
    if (isText(entry.title, MAX_LABEL)) {
      parsed.push({ text: entry.text, title: entry.title });
    } else if (isText(entry.by, MAX_LABEL)) {
      parsed.push({ text: entry.text, by: entry.by });
    } else {
      return null;
    }
  }
  return { revision: revision as number, quotes: parsed };
};
