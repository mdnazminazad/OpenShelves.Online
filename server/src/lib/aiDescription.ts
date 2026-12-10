import { config } from '../config.js';

/**
 * Optional: a description written by a Claude model from short excerpts of the book. Only used when
 * ANTHROPIC_API_KEY is set; the excerpts are sent to Anthropic for that one request and nothing else
 * from the book is. Any failure, or a result that doesn't look right, returns null so the caller
 * falls back to the rule-based summary.
 */
const SYSTEM = `You write the description for a book's page on a library website. Use ONLY the facts given: the details and excerpts below are all you know about the book.
Rules:
- 150 to 300 words, in the third person, in clear modern English.
- Original wording. Never quote or closely paraphrase the excerpts, and do not reproduce passages.
- Do not invent plot points, characters, awards, reviews, dates or claims that the excerpts do not support. If the excerpts say little, write less and stay general.
- No spoilers beyond the opening premise. No marketing hype, no "this book will change your life".
- Plain paragraphs only: no headings, lists, quotation marks around the text, or markdown.`;

export async function aiDescription(input: { title: string; authors: string[]; category?: string; language?: string; excerpts: string }): Promise<string | null> {
  if (!config.ANTHROPIC_API_KEY) return null;
  const facts = [`Title: ${input.title}`, input.authors.length ? `Author(s): ${input.authors.join(', ')}` : '', input.category ? `Category: ${input.category}` : '', input.language ? `Language of the text: ${input.language}` : ''].filter(Boolean).join('\n');
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': config.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: config.AI_MODEL,
        max_tokens: 800,
        system: SYSTEM,
        messages: [{ role: 'user', content: `${facts}\n\nExcerpts (do not quote them):\n${input.excerpts}\n\nWrite the description now.` }],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = body.content?.find((c) => c.type === 'text')?.text?.trim();
    if (!text) return null;
    const n = text.split(/\s+/).length;
    return n >= 90 && n <= 360 ? text.replace(/\*\*|^#+\s*/gm, '') : null;
  } catch {
    return null;
  }
}
