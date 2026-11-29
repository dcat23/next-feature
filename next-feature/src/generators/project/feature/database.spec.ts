import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, readNxJson, readProjectConfiguration, Tree, updateJson } from '@nx/devkit';
import { PG_VERSION, PRISMA_VERSION, TSX_VERSION } from '../../../lib/constants/versions';
import { featureGenerator } from './feature';
import { normalizeFeatureGenerator } from './utils/normalize';
import { addDbGenerateDependencies, addPostgresService, databaseName, localDatabaseUrl } from './utils/database';

describe('feature generator: database type', () => {
  let tree: Tree;
  const root = 'features/db';

  beforeEach(async () => {
    tree = createTreeWithEmptyWorkspace();
    updateJson(tree, 'package.json', (json) => ({ ...json, packageManager: 'pnpm@11.9.0' }));
    await featureGenerator(tree, { name: 'db', type: 'database', skipFormat: true });
  });

  const read = (file: string) => tree.read(file, 'utf-8') ?? '';

  describe('options', () => {
    it('defaults kind to prisma and infers the type from the name database', () => {
      expect(normalizeFeatureGenerator({ name: 'db', type: 'database' }).kind).toBe('prisma');
      expect(normalizeFeatureGenerator({ name: 'database' }).type).toBe('database');
    });
  });

  describe('prisma files', () => {
    it('writes a PostgreSQL schema whose client is generated into src/generated/prisma', () => {
      const schema = read(`${root}/prisma/schema.prisma`);
      expect(schema).toContain('provider = "prisma-client"');
      expect(schema).toContain('output              = "../src/generated/prisma"');
      expect(schema).toContain('importFileExtension = ""');
      expect(schema).toMatch(/datasource db \{\s+provider = "postgresql"/);
      expect(schema).toContain('model User {');
      expect(schema).toContain('npx nx run db:db-migrate --name=');
    });

    it('reads DATABASE_URL in prisma.config.ts without requiring it', () => {
      const config = read(`${root}/prisma.config.ts`);
      expect(config).toContain("from 'prisma/config'");
      expect(config).toContain('url: process.env.DATABASE_URL');
      expect(config).toContain("seed: 'tsx prisma/seed.ts'");
      expect(config).not.toContain('dotenv');
    });

    it('seeds with its own client (lib/db is server-only)', () => {
      const seed = read(`${root}/prisma/seed.ts`);
      expect(seed).toContain("from '../src/generated/prisma/client'");
      expect(seed).not.toMatch(/^import 'server-only'/m);
      expect(seed).toContain('await db.$disconnect()');
    });

    it('gitignores and lint-ignores the generated client', () => {
      expect(read(`${root}/.gitignore`)).toContain('/src/generated');
      expect(read(`${root}/eslint.config.mjs`)).toContain("{ ignores: ['src/generated/**'] }");
    });
  });

  describe('client', () => {
    it('creates one server-only client per process, lazily, through the pg adapter', () => {
      const client = read(`${root}/src/lib/db/client.ts`);
      expect(client.startsWith("import 'server-only';")).toBe(true);
      expect(client).toContain("import { PrismaPg } from '@prisma/adapter-pg';");
      expect(client).toContain("from '../../generated/prisma/client'");
      expect(client).toContain("import { DATABASE_URL } from '../config/env';");
      expect(client).toContain('__prismaClients');
      expect(client).toContain("const KEY = '@feature/db';");
      expect(client).toContain('if (!DATABASE_URL) {');
      expect(client).toContain('export const db: PrismaClient = new Proxy(');
    });

    it('exports the client and the readiness check from server.ts only', () => {
      const server = read(`${root}/src/server.ts`);
      expect(server.startsWith("import 'server-only';")).toBe(true);
      expect(server).toContain("export { db } from './lib/db/client';");
      expect(server).toContain("export { checkDatabase } from './lib/db/health';");
      expect(read(`${root}/src/lib/db/health.ts`)).toContain('await db.$queryRaw`SELECT 1`');

      const index = read(`${root}/src/index.ts`);
      expect(index).toContain("export type * from './generated/prisma/browser';");
      expect(index).not.toMatch(/^export \{/m);
    });
  });

  describe('dependencies', () => {
    it('declares the Prisma runtime in the library and the CLI at the root', () => {
      const library = readJson(tree, `${root}/package.json`);
      expect(library.dependencies['@prisma/client']).toBe(`^${PRISMA_VERSION}`);
      expect(library.dependencies['@prisma/adapter-pg']).toBe(`^${PRISMA_VERSION}`);
      expect(library.dependencies.pg).toBeUndefined();

      const workspace = readJson(tree, 'package.json');
      expect(workspace.dependencies['@prisma/client']).toBe(PRISMA_VERSION);
      // Next.js keeps pg external and resolves it from the workspace
      expect(workspace.dependencies.pg).toBe(PG_VERSION);
      expect(workspace.devDependencies.prisma).toBe(PRISMA_VERSION);
      expect(workspace.devDependencies.tsx).toBe(TSX_VERSION);
    });

    it("keeps the generated client's Node builtins external in the vite build", () => {
      const vite = read(`${root}/vite.config.mts`);
      expect(vite).toContain("const extraExternals: string[] = ['node:buffer', 'node:path', 'node:process', 'node:url'];");
    });

    it("approves Prisma's install scripts for pnpm", () => {
      const workspace = read('pnpm-workspace.yaml');
      expect(workspace).toContain("allowBuilds:\n  '@prisma/engines': true\n  prisma: true\n");
    });
  });

  describe('env', () => {
    it('requires DATABASE_URL, pointing at the compose postgres service', () => {
      expect(read(`${root}/.env`)).toContain('DATABASE_URL=postgresql://postgres:postgres@localhost:5432/db?schema=public');
      expect(read(`${root}/.env.example`)).toContain('DATABASE_URL=');
      const env = read(`${root}/src/lib/config/env.ts`);
      expect(env).toContain('DATABASE_URL: z.string(),');
      expect(env).toContain('export const DATABASE_URL = process.env.DATABASE_URL;');
    });
  });

  describe('targets', () => {
    it('runs the Prisma CLI in the project root', () => {
      const { targets = {} } = readProjectConfiguration(tree, 'db');
      const command = (target: string) => targets[target]?.options;
      expect(command('db-generate')).toEqual({ command: 'prisma generate', cwd: root });
      expect(command('db-migrate')).toEqual({ command: 'prisma migrate dev', cwd: root });
      expect(command('db-migrate-deploy')).toEqual({ command: 'prisma migrate deploy', cwd: root });
      expect(command('db-seed')).toEqual({ command: 'prisma db seed', cwd: root });
      expect(command('db-studio')).toEqual({ command: 'prisma studio', cwd: root });
    });

    it('caches db-generate on the schema', () => {
      const generate = readProjectConfiguration(tree, 'db').targets?.['db-generate'];
      expect(generate?.cache).toBe(true);
      expect(generate?.inputs).toContain('{projectRoot}/prisma/schema.prisma');
      expect(generate?.outputs).toEqual(['{projectRoot}/src/generated/prisma']);
    });

    it("generates the client before the feature's build and test", () => {
      const { targets = {} } = readProjectConfiguration(tree, 'db');
      expect(targets.build.dependsOn).toEqual(['db-generate', '^build', '^db-generate']);
      expect(targets.test.dependsOn).toEqual(['db-generate', '^db-generate']);
    });

    it("generates it before the build, dev and test of projects that import the feature", () => {
      const targetDefaults = readNxJson(tree)?.targetDefaults ?? {};
      expect(targetDefaults.build?.dependsOn).toEqual(expect.arrayContaining(['^build', '^db-generate']));
      expect(targetDefaults.dev?.dependsOn).toEqual(['^db-generate']);
      expect(targetDefaults.test?.dependsOn).toEqual(['^db-generate']);
    });
  });

  describe('compose', () => {
    it('adds one PostgreSQL service with a volume and a healthcheck', () => {
      const compose = read('compose.yaml');
      expect(compose).toMatch(/^services:\n {2}postgres:\n/);
      expect(compose).toContain('image: postgres:17-alpine');
      expect(compose).toContain('POSTGRES_DB: db');
      expect(compose).toContain("test: ['CMD-SHELL', 'pg_isready -U postgres']");
      expect(compose).toMatch(/\nvolumes:\n {2}postgres-data:\n$/);
    });

    it('shares the service with a second database feature', async () => {
      await featureGenerator(tree, { name: 'analytics', type: 'database', skipFormat: true });
      const compose = read('compose.yaml');
      expect(compose.match(/^ {2}postgres:$/gm)).toHaveLength(1);
      expect(compose.match(/^ {2}postgres-data:$/gm)).toHaveLength(1);
      expect(read('features/analytics/.env')).toContain('localhost:5432/analytics?');
    });
  });
});

describe('database utils', () => {
  it('names databases in snake_case', () => {
    expect(databaseName('order-history')).toBe('order_history');
    expect(localDatabaseUrl('order-history')).toBe(
      'postgresql://postgres:postgres@localhost:5432/order_history?schema=public',
    );
  });

  it('keeps existing target defaults when adding ^db-generate', () => {
    const tree = createTreeWithEmptyWorkspace();
    updateJson(tree, 'nx.json', (json) => ({
      ...json,
      targetDefaults: { build: { dependsOn: ['^build', 'prebuild'], cache: true } },
    }));
    addDbGenerateDependencies(tree);
    addDbGenerateDependencies(tree);
    expect(readNxJson(tree)?.targetDefaults?.build).toEqual({ dependsOn: ['^build', 'prebuild', '^db-generate'], cache: true });
  });

  it('adds the postgres service to an existing compose file, keeping its services and volumes', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('compose.yaml', 'services:\n  web:\n    image: web\n\nvolumes:\n  web-cache:\n');
    addPostgresService(tree, 'db');
    const compose = tree.read('compose.yaml', 'utf-8') ?? '';
    expect(compose).toMatch(/^services:\n {2}postgres:\n/);
    expect(compose).toContain('  web:\n    image: web\n');
    expect(compose).toMatch(/\nvolumes:\n {2}postgres-data:\n {2}web-cache:\n$/);
  });
});
