import { HttpStatusCode } from 'axios';
import { ApiError } from '../error';

/**
 * The parts of a Prisma Client error this package relies on. Typed
 * structurally: this package doesn't depend on Prisma, and the app's
 * generated client defines its own error classes.
 */
export interface PrismaErrorLike extends Error {
  /** PrismaClientKnownRequestError only, e.g. P2002 */
  code?: string;
  clientVersion: string;
  meta?: Record<string, unknown>;
}

/**
 * Check for a Prisma Client error (PrismaClientKnownRequestError,
 * PrismaClientValidationError, PrismaClientInitializationError, ...) by shape.
 */
export function isPrismaError(error: unknown): error is PrismaErrorLike {
  return (
    error instanceof Error &&
    error.name.startsWith('PrismaClient') &&
    typeof (error as { clientVersion?: unknown }).clientVersion === 'string'
  );
}

/** Known request error codes by the response they become (https://pris.ly/d/error-codes) */
const NOT_FOUND = ['P2001', 'P2015', 'P2018', 'P2025'];
const CONFLICT = ['P2002', 'P2003', 'P2014'];
const BAD_REQUEST = [
  'P2000',
  'P2005',
  'P2006',
  'P2007',
  'P2011',
  'P2012',
  'P2013',
  'P2019',
  'P2020',
];

/** The fields of a unique constraint violation, when Prisma reports them */
function conflictFields(meta: Record<string, unknown> = {}): string[] {
  // without a driver adapter
  if (Array.isArray(meta['target'])) return meta['target'].map(String);
  // driver adapters (Prisma 7): meta.driverAdapterError.cause.constraint.fields
  const cause = (
    meta['driverAdapterError'] as
      | { cause?: { constraint?: { fields?: unknown } } }
      | undefined
  )?.cause;
  const fields = cause?.constraint?.fields;
  return Array.isArray(fields) ? fields.map(String) : [];
}

/**
 * Create ApiError from a Prisma Client error. The response never carries
 * Prisma's message, which quotes the query call and server file paths: the
 * original error is kept on the ApiError for server-side logging.
 */
export function handlePrismaError(error: PrismaErrorLike): ApiError {
  const builder = ApiError.builder()
    .originalError(error)
    .instance(error.code ?? error.name);
  const code = error.code ?? '';

  if (NOT_FOUND.includes(code)) {
    return builder
      .status(HttpStatusCode.NotFound)
      .title('Not Found')
      .message('The record was not found')
      .build();
  }
  if (code === 'P2002') {
    const fields = conflictFields(error.meta);
    if (fields.length)
      builder.errors(
        Object.fromEntries(fields.map((field) => [field, 'Already exists'])),
      );
    return builder
      .status(HttpStatusCode.Conflict)
      .title('Conflict')
      .message('A record with this value already exists')
      .build();
  }
  if (CONFLICT.includes(code)) {
    return builder
      .status(HttpStatusCode.Conflict)
      .title('Conflict')
      .message('The change conflicts with related records')
      .build();
  }
  if (
    BAD_REQUEST.includes(code) ||
    error.name === 'PrismaClientValidationError'
  ) {
    return builder
      .status(HttpStatusCode.BadRequest)
      .title('Bad Request')
      .message('The request has invalid values')
      .build();
  }
  // P1xxx: the database can't be reached
  if (
    code.startsWith('P1') ||
    error.name === 'PrismaClientInitializationError'
  ) {
    return builder
      .status(HttpStatusCode.ServiceUnavailable)
      .title('Service Unavailable')
      .message('The database is unavailable')
      .build();
  }
  return builder
    .status(HttpStatusCode.InternalServerError)
    .title('Internal Server Error')
    .message('The database request failed')
    .build();
}
