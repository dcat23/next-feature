import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, Tree } from '@nx/devkit';
import { PLUGIN_VERSION } from '../../../lib/constants/versions';
import { featureGenerator } from '../../project/feature/feature';
import { parsePrismaSchema } from '../../../lib/utils/prisma-schema';
import { actionGenerator } from './action';
import { dataShape, databaseOperation, zodField } from './lib/utils/database';

jest.mock('../../../lib/utils/shadcn', () => ({
  ...jest.requireActual('../../../lib/utils/shadcn'),
  installShadcnBaseTask: jest.fn(() => jest.fn()),
}));

const SCHEMA = `
generator client {
  provider = "prisma-client"
}

datasource db {
  provider = "postgresql"
}

enum Role {
  USER
  ADMIN // comments are ignored
}

model User {
  id        String   @id @default(cuid())
  email     String   @unique
  name      String?
  role      Role     @default(USER)
  age       Int
  tags      String[]
  posts     Post[]
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([email])
}

model Post {
  id       Int    @id @default(autoincrement())
  title    String
  author   User   @relation(fields: [authorId], references: [id])
  authorId String
}
`;

describe('action generator: actionType db', () => {
  let tree: Tree;
  const read = (file: string) => tree.read(file, 'utf-8') ?? '';

  beforeEach(async () => {
    tree = createTreeWithEmptyWorkspace();
    await featureGenerator(tree, { name: 'db', type: 'database', skipFormat: true });
    tree.write('features/db/prisma/schema.prisma', SCHEMA);
  });

  describe('in another project', () => {
    beforeEach(async () => {
      await featureGenerator(tree, { name: 'users', skipFormat: true });
    });

    it('queries the database feature through its server entry, without an ApiClient', async () => {
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', skipFormat: true });
      const action = read('features/users/src/lib/actions/user.ts');
      expect(action.startsWith("import 'server-only';")).toBe(true);
      expect(action).toContain("import { withApi } from '@next-feature/client/server';");
      expect(action).toContain("import { db } from '@feature/db/server';");
      expect(action).not.toContain('lib/config/client');
      expect(tree.exists('features/users/src/lib/config/client.ts')).toBe(false);
      expect(action).toContain(
        'export const getUsers = withApi(async (options?: GetUsersRequest): Promise<GetUsersResponse> => {\n  return db.user.findMany({ where: options });\n}, {});',
      );
    });

    it('types a list read with the model filter and model type', async () => {
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', skipFormat: true });
      const contract = read('features/users/src/lib/types/user.ts');
      expect(contract).toContain("import { type Prisma, type User } from '@feature/db';");
      expect(contract).toContain('export type GetUsersRequest = Prisma.UserWhereInput;');
      expect(contract).toContain('export type GetUsersResponse = User[];');
      expect(contract).not.toContain('zod');
    });

    it('declares this release of @next-feature/client (withApi, Prisma errors) without client-config', async () => {
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', skipFormat: true });
      expect(readJson(tree, 'package.json').dependencies['@next-feature/client']).toBe(PLUGIN_VERSION);
      expect(readJson(tree, 'features/users/package.json').dependencies['@next-feature/client']).toBe(`^${PLUGIN_VERSION}`);
    });

    it('reads one record with findFirst', async () => {
      await actionGenerator(tree, { name: 'getUser', actionType: 'db', projectName: 'users', skipFormat: true });
      expect(read('features/users/src/lib/actions/user.ts')).toContain('return db.user.findFirst({ where: options });');
      expect(read('features/users/src/lib/types/user.ts')).toContain('export type GetUserResponse = User | null;');
    });

    it('validates a create with a schema built from the model', async () => {
      await actionGenerator(tree, { name: 'createUser', actionType: 'db', projectName: 'users', skipFormat: true });
      const contract = read('features/users/src/lib/types/user.ts');
      expect(contract).toContain("import { z } from 'zod';");
      expect(contract).toContain("import { type User } from '@feature/db';");
      // generated fields (id default, now(), @updatedAt) and relations are left out
      expect(contract).toContain(`export const createUserSchema = z.object({
  email: z.string(),
  name: z.string().nullish(),
  role: z.enum(['USER', 'ADMIN']).optional(),
  age: z.number().int(),
  tags: z.array(z.string()).optional(),
});`);
      expect(contract).toContain('export type CreateUserRequest = z.infer<typeof createUserSchema>;');

      const action = read('features/users/src/lib/actions/user.ts');
      expect(action).toContain('import { createUserSchema, type CreateUserRequest, type CreateUserResponse }');
      expect(action).toContain('withApi(async (options: CreateUserRequest): Promise<CreateUserResponse> => {');
      expect(action).toContain('const parsed = createUserSchema.safeParse(options);');
      expect(action).toContain('return db.user.create({ data: parsed.data });');
    });

    it('updates by a unique where with partial, validated data', async () => {
      await actionGenerator(tree, { name: 'updateUser', actionType: 'db', projectName: 'users', skipFormat: true });
      const contract = read('features/users/src/lib/types/user.ts');
      expect(contract).toContain('  email: z.string().optional(),\n  name: z.string().nullish(),');
      expect(contract).toContain(
        'export type UpdateUserRequest = { where: Prisma.UserWhereUniqueInput; data: z.infer<typeof updateUserSchema> };',
      );
      const action = read('features/users/src/lib/actions/user.ts');
      expect(action).toContain('const parsed = updateUserSchema.safeParse(options.data);');
      expect(action).toContain('return db.user.update({ where: options.where, data: parsed.data });');
    });

    it('deletes by a unique where', async () => {
      await actionGenerator(tree, { name: 'deleteUser', actionType: 'db', projectName: 'users', skipFormat: true });
      expect(read('features/users/src/lib/types/user.ts')).toContain('export type DeleteUserRequest = Prisma.UserWhereUniqueInput;');
      expect(read('features/users/src/lib/actions/user.ts')).toContain('return db.user.delete({ where: options });');
    });

    it('appends several actions to one file with one db import', async () => {
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', skipFormat: true });
      await actionGenerator(tree, { name: 'createUser', actionType: 'db', projectName: 'users', skipFormat: true });
      const action = read('features/users/src/lib/actions/user.ts');
      expect(action.match(/import \{ db \} from '@feature\/db\/server';/g)).toHaveLength(1);
      expect(action).toContain('export const getUsers');
      expect(action).toContain('export const createUser');
      expect(read('features/users/src/lib/types/user.ts')).toMatch(/import \{ type (Prisma, type User|User, type Prisma) \} from '@feature\/db';/);
    });

    it('gives writes a required request in the use server wrapper and hook', async () => {
      await actionGenerator(tree, { name: 'createUser', actionType: 'db', projectName: 'users', useHook: true, skipFormat: true });
      const wrapper = read('features/users/src/lib/actions/user.action.ts');
      expect(wrapper.startsWith("'use server';")).toBe(true);
      expect(wrapper).toContain('export async function createUserAction(options: CreateUserRequest) {');
      expect(read('features/users/src/hooks/use-create-user.ts')).toContain('useMutation');
    });

    it('keeps reads optional in the wrapper the query hook calls', async () => {
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', useHook: true, skipFormat: true });
      expect(read('features/users/src/lib/actions/user.action.ts')).toContain('export async function getUsersAction(options?: GetUsersRequest) {');
      expect(read('features/users/src/hooks/use-get-users.ts')).toContain('useQuery');
    });

    it('ignores useTypes (the contract uses the model type)', async () => {
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', useTypes: true, skipFormat: true });
      expect(read('features/users/src/lib/types/user.ts')).not.toContain('export interface User');
    });

    it('still generates for a model the schema lacks', async () => {
      await actionGenerator(tree, { name: 'createOrder', actionType: 'db', projectName: 'users', skipFormat: true });
      expect(read('features/users/src/lib/types/order.ts')).toContain('export const createOrderSchema = z.object({});');
      expect(read('features/users/src/lib/actions/order.ts')).toContain('db.order.create(');
    });
  });

  it('imports its own client and generated types inside the database feature', async () => {
    await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'db', export: true, skipFormat: true });
    expect(read('features/db/src/lib/actions/user.ts')).toContain("import { db } from '../db/client';");
    expect(read('features/db/src/lib/types/user.ts')).toContain("import { type Prisma, type User } from '../../generated/prisma/browser';");
    expect(read('features/db/src/server.ts')).toContain("export * from './lib/actions/user';");
  });

  describe('database feature resolution', () => {
    it('needs a database feature', async () => {
      const empty = createTreeWithEmptyWorkspace();
      await featureGenerator(empty, { name: 'users', skipFormat: true });
      await expect(actionGenerator(empty, { name: 'getUsers', actionType: 'db', projectName: 'users', skipFormat: true })).rejects.toThrow(
        'needs a database feature',
      );
    });

    it('asks which one when there are several, and takes --database', async () => {
      await featureGenerator(tree, { name: 'analytics', type: 'database', skipFormat: true });
      await featureGenerator(tree, { name: 'users', skipFormat: true });
      await expect(actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', skipFormat: true })).rejects.toThrow(
        '--database=<project>',
      );
      await actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', database: 'analytics', skipFormat: true });
      expect(read('features/users/src/lib/actions/user.ts')).toContain("import { db } from '@feature/analytics/server';");
    });

    it('rejects a --database that is not a database feature', async () => {
      await featureGenerator(tree, { name: 'users', skipFormat: true });
      await expect(
        actionGenerator(tree, { name: 'getUsers', actionType: 'db', projectName: 'users', database: 'users', skipFormat: true }),
      ).rejects.toThrow('"users" is not a database feature');
    });
  });
});

describe('db action utils', () => {
  const schema = parsePrismaSchema(SCHEMA);

  it('parses models, fields and enums', () => {
    expect(schema.enums).toEqual({ Role: ['USER', 'ADMIN'] });
    expect(schema.models.User.fields.find((field) => field.name === 'id')).toMatchObject({ isId: true, isGenerated: true });
    expect(schema.models.User.fields.find((field) => field.name === 'updatedAt')).toMatchObject({ isUpdatedAt: true, isGenerated: true });
    expect(schema.models.User.fields.map((field) => field.name)).not.toContain('@@index');
  });

  it('keeps foreign keys and leaves relations out of writes', () => {
    expect(dataShape(schema, schema.models.Post, 'create')).toBe('{\n  title: z.string(),\n  authorId: z.string(),\n}');
  });

  it('maps Prisma scalars to zod', () => {
    const field = (type: string) => ({ name: 'x', type, list: false, optional: false, hasDefault: false, isUpdatedAt: false, isId: false, isGenerated: false });
    expect(zodField(field('DateTime'), {}, 'create')).toBe('z.coerce.date()');
    expect(zodField(field('BigInt'), {}, 'create')).toBe('z.bigint()');
    expect(zodField({ ...field('Float'), optional: true }, {}, 'update')).toBe('z.number().nullish()');
  });

  it('picks the operation from the HTTP method and plurality', () => {
    expect(databaseOperation('get', true)).toBe('findMany');
    expect(databaseOperation('get', false)).toBe('findFirst');
    expect(databaseOperation('patch', false)).toBe('update');
    expect(databaseOperation('delete', false)).toBe('delete');
  });
});
