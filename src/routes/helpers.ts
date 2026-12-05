import type { z } from 'zod';
import { AppError, zodErrorBody } from '../lib/errors.js';

export function parseBody<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data ?? {});
  if (!parsed.success) {
    const body = zodErrorBody(parsed.error);
    throw new AppError(400, body.code, body.message, body.details);
  }
  return parsed.data;
}

export function parseQuery<T>(schema: z.ZodType<T>, data: unknown): T {
  return parseBody(schema, data);
}
