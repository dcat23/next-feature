import { getProjects, joinPathFragments, logger, readJson, Tree } from '@nx/devkit';
import {
  isRequiredOnCreate,
  modelDelegate,
  parsePrismaSchema,
  type PrismaField,
  type PrismaModel,
  type PrismaSchema,
  writableFields,
} from '../../../../../lib/utils/prisma-schema';
import type { HttpMethod } from '../../../../../lib/constants/http-method';

/** What a db action runs, by HTTP method (and, for GET, list or single) */
export type DatabaseOperation = 'findMany' | 'findFirst' | 'create' | 'update' | 'delete';

export interface DatabaseActionContext {
  /** Project name of the database feature */
  project: string;
  /** Imports `db` in the action file */
  clientImport: string;
  /** Imports the model and Prisma types in the contract file */
  typesImport: string;
  model: string;
  delegate: string;
  operation: DatabaseOperation;
  /** zod object shape for create/update data, e.g. `{ email: z.string() }` */
  dataShape: string;
}

interface DatabaseFeature {
  name: string;
  root: string;
  importPath: string;
}

/** Database features (feature --type=database) in the workspace */
export function databaseFeatures(tree: Tree): DatabaseFeature[] {
  return [...getProjects(tree)]
    .filter(([, project]) => tree.exists(joinPathFragments(project.root, 'prisma.config.ts')) && tree.exists(joinPathFragments(project.root, 'prisma/schema.prisma')))
    .map(([name, project]) => ({
      name,
      root: project.root,
      importPath: readJson(tree, joinPathFragments(project.root, 'package.json')).name ?? name,
    }));
}

/**
 * The database feature a db action uses: the one named by `database`, the
 * target project when it is one, or the workspace's only one.
 */
export function resolveDatabaseFeature(tree: Tree, projectName: string, database?: string): DatabaseFeature & { isSelf: boolean } {
  const features = databaseFeatures(tree);
  const pick = (name: string) => features.find((feature) => feature.name === name);
  const create = 'npx nx g next-feature:feature db --type=database';

  if (database) {
    const feature = pick(database);
    if (!feature) {
      throw new Error(`"${database}" is not a database feature (no prisma.config.ts). Database features: ${features.map((f) => f.name).join(', ') || `none, create one with ${create}`}`);
    }
    return { ...feature, isSelf: feature.name === projectName };
  }
  const self = pick(projectName);
  if (self) return { ...self, isSelf: true };
  if (features.length === 1) return { ...features[0], isSelf: false };
  if (!features.length) {
    throw new Error(`actionType db needs a database feature, and the workspace has none: ${create}`);
  }
  throw new Error(`The workspace has several database features (${features.map((f) => f.name).join(', ')}): pass --database=<project>`);
}

export function databaseOperation(httpMethod: HttpMethod, isList: boolean): DatabaseOperation {
  switch (httpMethod) {
    case 'get':
      return isList ? 'findMany' : 'findFirst';
    case 'post':
      return 'create';
    case 'put':
    case 'patch':
      return 'update';
    case 'delete':
      return 'delete';
  }
}

const ZOD_SCALARS: Record<string, string> = {
  String: 'z.string()',
  Boolean: 'z.boolean()',
  Int: 'z.number().int()',
  BigInt: 'z.bigint()',
  Float: 'z.number()',
  Decimal: 'z.number()',
  DateTime: 'z.coerce.date()',
  Json: 'z.any()',
  Bytes: 'z.instanceof(Uint8Array)',
};

/** The zod schema for a field's input, e.g. `z.string().nullish()` */
export function zodField(field: PrismaField, enums: PrismaSchema['enums'], operation: 'create' | 'update') {
  const values = enums[field.type];
  let schema = values ? `z.enum([${values.map((value) => `'${value}'`).join(', ')}])` : ZOD_SCALARS[field.type];
  if (field.list) schema = `z.array(${schema})`;
  // optional fields take null (to clear them) and may be left out
  if (field.optional) return `${schema}.nullish()`;
  return operation === 'update' || !isRequiredOnCreate(field) ? `${schema}.optional()` : schema;
}

/** `{ email: z.string(), name: z.string().nullish() }` for a model's create or update data */
export function dataShape(schema: PrismaSchema, model: PrismaModel | undefined, operation: 'create' | 'update') {
  if (!model) return '{}';
  const fields = writableFields(schema, model, operation);
  if (!fields.length) return '{}';
  return `{\n${fields.map((field) => `  ${field.name}: ${zodField(field, schema.enums, operation)},`).join('\n')}\n}`;
}

/**
 * Reads the database feature's schema for the action's model (`getUsers` →
 * User). A missing model still generates, with an empty data schema, so the
 * action compiles once the model is added.
 */
export function databaseActionContext(
  tree: Tree,
  feature: DatabaseFeature & { isSelf: boolean },
  model: string,
  operation: DatabaseOperation,
  imports: { client: string; types: string },
): DatabaseActionContext {
  const schemaFile = joinPathFragments(feature.root, 'prisma/schema.prisma');
  const schema = parsePrismaSchema(tree.read(schemaFile, 'utf-8') ?? '');
  const found = schema.models[model];
  if (!found) {
    logger.warn(`action: ${schemaFile} has no "model ${model}": add it, then run nx run ${feature.name}:db-migrate --name=add-${modelDelegate(model)}`);
  }
  const writes = operation === 'create' || operation === 'update';
  return {
    project: feature.name,
    clientImport: imports.client,
    typesImport: imports.types,
    model,
    delegate: modelDelegate(model),
    operation,
    dataShape: writes ? dataShape(schema, found, operation) : '{}',
  };
}
