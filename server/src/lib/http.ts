import type { FastifyReply } from 'fastify';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Parses `input` with a zod schema; throws a 400 with per-field messages */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) fields[issue.path.join('.') || '_'] ??= issue.message;
    throw new HttpError(400, 'invalid_input', 'Please check the highlighted fields.', fields);
  }
  return result.data;
}

export const sendError = (reply: FastifyReply, err: HttpError) =>
  reply.code(err.status).send({ error: err.code, message: err.message, ...(err.details ? { fields: err.details } : {}) });

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address.').max(255);
export const idSchema = z.string().uuid();

export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
