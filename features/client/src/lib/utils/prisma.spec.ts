import { ApiError } from '../error';
import { isPrismaError } from './prisma';

/** Errors shaped like the ones Prisma 7.10's generated client throws (captured against PostgreSQL) */
function prismaError(name: string, fields: { code?: string; meta?: Record<string, unknown> } = {}) {
  const message = '\nInvalid `db.user.create()` invocation in\n/srv/app/features/db/src/lib/actions/user.ts:12:3';
  return Object.assign(new Error(message), { name, clientVersion: '7.10.1', ...fields });
}

const known = (code: string, meta?: Record<string, unknown>) =>
  prismaError('PrismaClientKnownRequestError', { code, meta });

describe('Prisma errors', () => {
  it('detects Prisma Client errors by shape', () => {
    expect(isPrismaError(known('P2002'))).toBe(true);
    expect(isPrismaError(prismaError('PrismaClientValidationError'))).toBe(true);
    expect(isPrismaError(new Error('PrismaClient'))).toBe(false);
    expect(isPrismaError(Object.assign(new Error(), { name: 'PrismaClientKnownRequestError' }))).toBe(false);
  });

  it.each([
    ['P2025', 404],
    ['P2001', 404],
    ['P2002', 409],
    ['P2003', 409],
    ['P2000', 400],
    ['P2011', 400],
    ['P1001', 503],
    ['P2034', 500],
  ])('maps %s to %i', (code, status) => {
    expect(ApiError.of(known(code)).status).toBe(status);
  });

  it('maps validation and initialization errors', () => {
    expect(ApiError.of(prismaError('PrismaClientValidationError')).status).toBe(400);
    expect(ApiError.of(prismaError('PrismaClientInitializationError')).status).toBe(503);
    expect(ApiError.of(prismaError('PrismaClientUnknownRequestError')).status).toBe(500);
  });

  it("never exposes Prisma's message, which quotes the call and file paths", () => {
    const error = ApiError.of(known('P2025', { modelName: 'User', operation: 'a delete' }));
    expect(error.problemDetail).toMatchObject({ status: 404, title: 'Not Found', detail: 'The record was not found', instance: 'P2025' });
    expect(JSON.stringify(error.problemDetail)).not.toContain('/srv/app');
  });

  it('names the conflicting fields when Prisma reports them', () => {
    // without a driver adapter
    expect(ApiError.of(known('P2002', { target: ['email'] })).problemDetail.errors).toEqual({ email: 'Already exists' });
    // driver adapter with the constraint's fields
    const adapter = { driverAdapterError: { cause: { kind: 'UniqueConstraintViolation', constraint: { fields: ['email', 'tenantId'] } } } };
    expect(ApiError.of(known('P2002', adapter)).problemDetail.errors).toEqual({ email: 'Already exists', tenantId: 'Already exists' });
    // PostgreSQL through @prisma/adapter-pg reports only the index
    const pg = { driverAdapterError: { cause: { constraint: { index: 'User_email_key' } } }, modelName: 'User' };
    const conflict = ApiError.of(known('P2002', pg));
    expect(conflict.status).toBe(409);
    expect(conflict.problemDetail.errors).toBeUndefined();
  });
});
