/**
 * Just enough of a Prisma schema to write type-safe stubs: models' fields and
 * enums. Not a full parser; unknown constructs are skipped.
 */
export interface PrismaField {
  name: string;
  /** Scalar type, enum name or related model name */
  type: string;
  list: boolean;
  optional: boolean;
  /** @default(...): Prisma fills it in on create */
  hasDefault: boolean;
  /** @updatedAt: Prisma sets it on every write */
  isUpdatedAt: boolean;
  /** @id */
  isId: boolean;
  /**
   * Prisma generates the value: @updatedAt, an @id with a default, or a
   * @default(now()) timestamp. Never part of a write's input.
   */
  isGenerated: boolean;
}

export interface PrismaModel {
  name: string;
  fields: PrismaField[];
}

export interface PrismaSchema {
  models: Record<string, PrismaModel>;
  enums: Record<string, string[]>;
}

/** Built-in scalar types (https://pris.ly/d/prisma-schema) */
export const PRISMA_SCALARS = ['String', 'Boolean', 'Int', 'BigInt', 'Float', 'Decimal', 'DateTime', 'Json', 'Bytes'];

function blocks(content: string, keyword: 'model' | 'enum') {
  const pattern = new RegExp(`^${keyword}\\s+(\\w+)\\s*\\{([\\s\\S]*?)^\\}`, 'gm');
  return [...content.matchAll(pattern)].map(([, name, body]) => ({
    name,
    lines: body
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, '').trim())
      .filter((line) => line && !line.startsWith('@@')),
  }));
}

export function parsePrismaSchema(content: string): PrismaSchema {
  const enums = Object.fromEntries(
    blocks(content, 'enum').map(({ name, lines }) => [name, lines.map((line) => line.split(/\s+/)[0])]),
  );
  const models = Object.fromEntries(
    blocks(content, 'model').map(({ name, lines }) => [
      name,
      {
        name,
        fields: lines.flatMap((line): PrismaField[] => {
          const match = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/);
          if (!match) return [];
          const [, fieldName, type, list, optional, attributes] = match;
          return [
            {
              name: fieldName,
              type,
              list: Boolean(list),
              optional: Boolean(optional),
              hasDefault: /@default\(/.test(attributes),
              isUpdatedAt: /@updatedAt\b/.test(attributes),
              isId: /@id\b/.test(attributes),
              isGenerated:
                /@updatedAt\b/.test(attributes) ||
                (/@id\b/.test(attributes) && /@default\(/.test(attributes)) ||
                /@default\(now\(\)\)/.test(attributes),
            },
          ];
        }),
      },
    ]),
  );
  return { models, enums };
}

/** The Prisma Client delegate for a model: `db.user` for User, `db.orderItem` for OrderItem */
export function modelDelegate(model: string) {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

/**
 * Fields a create or update writes: scalars and enums Prisma doesn't
 * generate. Relation fields are left out (their foreign key scalars are
 * kept); updates also leave out @id fields, which identify the record.
 */
export function writableFields(schema: PrismaSchema, model: PrismaModel, operation: 'create' | 'update') {
  return model.fields.filter((field) => {
    const isScalar = PRISMA_SCALARS.includes(field.type) || field.type in schema.enums;
    if (!isScalar || field.isGenerated) return false;
    return operation === 'create' || !field.isId;
  });
}

/**
 * Whether a create must pass the field: no default, not optional, not a list
 * (scalar lists default to empty)
 */
export function isRequiredOnCreate(field: PrismaField) {
  return !field.hasDefault && !field.optional && !field.list;
}
