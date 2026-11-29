import { joinPathFragments, readNxJson, Tree, updateJson, updateNxJson } from '@nx/devkit';
import { POSTGRES_IMAGE } from '../../../../lib/constants/versions';
import { addComposeService, addComposeVolume, hasComposeService } from '../../../../lib/utils/compose';

/** The compose service for local development, shared by every database feature */
export const POSTGRES_SERVICE = 'postgres';
const POSTGRES_VOLUME = 'postgres-data';
const POSTGRES_CREDENTIALS = 'postgres:postgres';

/** Kinds of database feature (ORMs). Targets are named by role, not by kind */
export type DatabaseKind = 'prisma';
export const DATABASE_KINDS: readonly DatabaseKind[] = ['prisma'];

/** Generates the database client, which builds and tests of the feature (and of projects importing it) need */
export const DB_GENERATE_TARGET = 'db-generate';

/** Targets of projects that compile a database feature's source: they run its db-generate first */
const CONSUMER_TARGETS = ['build', 'dev', 'test'];

/** The local database's name for a feature: its project name in snake_case */
export function databaseName(name: string) {
  return name.replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
}

/** DATABASE_URL for the compose postgres service, as seen from the host */
export function localDatabaseUrl(name: string) {
  return `postgresql://${POSTGRES_CREDENTIALS}@localhost:5432/${databaseName(name)}?schema=public`;
}

/**
 * The Prisma CLI as Nx targets, run in the project root so prisma.config.ts is
 * picked up; Nx loads DATABASE_URL from the project's .env. The feature's own
 * build and test run db-generate first (an explicit dependsOn replaces the
 * target defaults, so it starts from them).
 */
export function addPrismaTargets(tree: Tree, projectRoot: string) {
  const targetDefaults = readNxJson(tree)?.targetDefaults ?? {};
  const prisma = (command: string) => ({
    executor: 'nx:run-commands',
    options: { command: `prisma ${command}`, cwd: projectRoot },
  });

  updateJson(tree, joinPathFragments(projectRoot, 'project.json'), (json) => {
    json.targets ??= {};
    json.targets[DB_GENERATE_TARGET] = {
      ...prisma('generate'),
      cache: true,
      inputs: ['{projectRoot}/prisma/schema.prisma', '{projectRoot}/prisma.config.ts', { externalDependencies: ['prisma'] }],
      outputs: ['{projectRoot}/src/generated/prisma'],
    };
    // Creates a migration from schema changes and applies it (development):
    // nx run <project>:db-migrate --name=<what-changed>
    json.targets['db-migrate'] = prisma('migrate dev');
    // Applies pending migrations, never creates any (production, CI)
    json.targets['db-migrate-deploy'] = prisma('migrate deploy');
    json.targets['db-seed'] = prisma('db seed');
    json.targets['db-studio'] = prisma('studio');

    for (const target of ['build', 'test']) {
      if (!json.targets[target]) continue;
      const dependsOn: unknown[] = [...(json.targets[target].dependsOn ?? targetDefaults[target]?.dependsOn ?? [])];
      if (!dependsOn.includes(DB_GENERATE_TARGET)) dependsOn.unshift(DB_GENERATE_TARGET);
      json.targets[target].dependsOn = dependsOn;
    }
    return json;
  });
}

/**
 * Projects importing a database feature compile its source, generated client
 * included (path aliases, not its build): their build, dev and test run their
 * dependencies' db-generate first. `^` skips projects without the target.
 */
export function addDbGenerateDependencies(tree: Tree) {
  const nxJson = readNxJson(tree) ?? {};
  nxJson.targetDefaults ??= {};
  for (const target of CONSUMER_TARGETS) {
    const defaults = (nxJson.targetDefaults[target] ??= {});
    // build keeps the conventional ^build when it had no dependsOn yet
    const dependsOn: unknown[] = defaults.dependsOn ?? (target === 'build' ? ['^build'] : []);
    if (!dependsOn.includes(`^${DB_GENERATE_TARGET}`)) dependsOn.push(`^${DB_GENERATE_TARGET}`);
    defaults.dependsOn = dependsOn as typeof defaults.dependsOn;
  }
  updateNxJson(tree, nxJson);
}

/**
 * A PostgreSQL service in the workspace root compose.yaml for local
 * development (`docker compose up -d postgres`). One service serves every
 * database feature: `db-migrate` creates a feature's database if it's missing.
 */
export function addPostgresService(tree: Tree, name: string) {
  if (hasComposeService(tree, POSTGRES_SERVICE)) return;
  const [user, password] = POSTGRES_CREDENTIALS.split(':');
  addComposeService(
    tree,
    POSTGRES_SERVICE,
    `  ${POSTGRES_SERVICE}:
    # Local development database (database features' DATABASE_URL). Start it
    # with: docker compose up -d ${POSTGRES_SERVICE}
    image: ${POSTGRES_IMAGE}
    environment:
      POSTGRES_USER: ${user}
      POSTGRES_PASSWORD: ${password}
      POSTGRES_DB: ${databaseName(name)}
    ports:
      - '5432:5432'
    volumes:
      - ${POSTGRES_VOLUME}:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U ${user}']
      interval: 5s
      timeout: 5s
      retries: 10
    restart: unless-stopped
`,
  );
  addComposeVolume(tree, POSTGRES_VOLUME);
}
