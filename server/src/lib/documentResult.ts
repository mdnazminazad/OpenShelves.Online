/** What the PDF reader found in an uploaded book document. Stored as JSON in book_documents.result. */
export type Confidence = 'high' | 'medium' | 'low';

export interface Detected<T> {
  value: T;
  /** where it came from, in words an admin understands: "PDF metadata", "title page", "copyright page"… */
  source: string;
  confidence: Confidence;
  note?: string;
}

export interface DocumentResult {
  title?: Detected<string>;
  authors?: Detected<Array<{ name: string; authorId: string | null }>>;
  isbn?: Detected<string> & { alternatives?: string[] };
  language?: Detected<string>;
  publishedYear?: Detected<number>;
  pages?: Detected<number>;
  category?: Detected<{ id: string; name: string }> & { alternatives?: string[] };
  description?: Detected<string> & { method: 'ai' | 'rules' };
  themes?: string[];
  cover?: { source: 'pdf' | 'generated'; reason: string };
  /** fields nothing reliable was found for: left empty in the form */
  missing: string[];
  /** fields found, but worth a second look */
  lowConfidence: string[];
  warnings: string[];
  /** another book already has this ISBN */
  isbnTakenBy?: { id: string; title: string } | null;
}

export const emptyResult = (): DocumentResult => ({ missing: [], lowConfidence: [], warnings: [] });

/** what kind of failure, so the message can tell the admin what to do */
export type PdfFailure = 'password' | 'corrupt' | 'too_many_pages' | 'too_large' | 'no_text' | 'timeout' | 'unsupported';

export const FAILURE_MESSAGES: Record<PdfFailure, string> = {
  password: 'This PDF is password-protected. Remove the password in a PDF tool, then upload it again.',
  corrupt: 'This file is damaged or is not a valid PDF. Try exporting it again from the original program.',
  too_many_pages: 'This PDF has too many pages to process. Split it, or raise PDF_MAX_PAGES.',
  too_large: 'This PDF is larger than the upload limit.',
  no_text: 'This PDF has no readable text (it looks like scanned images). Add the book by hand, or run it through an OCR tool first.',
  timeout: 'Reading this PDF took too long, so it was stopped. Try again, or upload a smaller or simpler file.',
  unsupported: 'This PDF uses features that cannot be read. Try re-saving it as a standard PDF.',
};

export class PdfError extends Error {
  constructor(public failure: PdfFailure, detail?: string) {
    super(detail ?? FAILURE_MESSAGES[failure]);
  }
}
