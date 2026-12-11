/**
 * Error responses. Every error body is `{"detail": ...}`: a message string for
 * the user, or (validation) a list of problems, or (plan conflict) an object
 * with the server's current plan. The app reads `detail` and `Retry-After`.
 */
import type { FastifyError, FastifyInstance } from 'fastify';
import { z, type ZodType } from 'zod';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: unknown,
    public readonly headers: Record<string, string> = {},
  ) {
    super(typeof detail === 'string' ? detail : `HTTP ${status}`);
  }
}

export const notFound = (detail = 'Not Found') => new HttpError(404, detail);

/** Validate a request body/query with a zod schema; 422 with the problems on failure. */
export function parse<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  throw new HttpError(
    422,
    r.error.issues.map((i) => ({ loc: i.path.map(String), msg: i.message })),
  );
}

export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.status).headers(err.headers).send({ detail: err.detail });
    }
    if ((err as FastifyError).statusCode && (err as FastifyError).statusCode! < 500) {
      // Malformed JSON, body too large, unsupported media type…
      return reply.status((err as FastifyError).statusCode!).send({ detail: err.message });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ detail: 'Something went wrong on our side. Please try again.' });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ detail: 'Not Found' }));
}
