/**
 * Hand-written guidance for each generator in generators.json, rendered into
 * the workspace agent skill and AGENTS.md (see agents.ts). Options come from
 * each generator's schema.json at generation time, so only what a schema
 * can't say lives here. agents.spec.ts fails when a generator is neither here
 * nor in UNDOCUMENTED_GENERATORS.
 */
export interface GeneratorGuide {
  /** Section of the reference the generator is listed under */
  group: GeneratorGroup;
  /** What it creates and when to use it (one or two sentences) */
  summary: string;
  /** Typical invocations, without the `npx nx g next-feature:` prefix */
  examples: string[];
}

export const GENERATOR_GROUPS = {
  project: 'Projects',
  code: 'Code',
  config: 'Configuration',
  deploy: 'Deployment',
} as const;

export type GeneratorGroup = keyof typeof GENERATOR_GROUPS;

export const GENERATOR_GUIDE: Record<string, GeneratorGuide> = {
  application: {
    group: 'project',
    summary:
      'A Next.js app in `apps/<name>` with Tailwind v4, shadcn, Pino logging, OpenTelemetry tracing, health/readiness routes, `proxy.ts` and env validation at startup. `--useAuth` also creates an `auth` feature and wires NextAuth.',
    examples: ['application web', 'application web --useAuth'],
  },
  feature: {
    group: 'project',
    summary:
      'A publishable feature library in `features/<name>`, the home for a domain\'s actions, hooks, components and stores. `--type` adds scaffolding: `client` (API client library), `logging`, `auth` (NextAuth v5 backed by your API), `ui` (shadcn component library), `database` (server-only Prisma client with schema, migrations and `db-*` targets, plus a local PostgreSQL in `compose.yaml`).',
    examples: ['feature users', 'feature auth --type=auth', 'feature ui --type=ui', 'feature db --type=database'],
  },
  action: {
    group: 'code',
    summary:
      'A server-only API call wrapped in `withApi`, plus its request/response contract (`--useTypes`), a TanStack Query hook and `\'use server\'` wrapper (`--useHook`), or a form action (`--actionType=form`). `--actionType=db` queries a database feature\'s Prisma client instead, with the contract built from the model the name refers to (`getUsers` → `User`). The HTTP method comes from the name prefix (see Action names). API actions create `lib/config/client.ts` on first use.',
    examples: [
      'action getUsers -p users --useTypes --useHook',
      'action createUser -p users --actionType=form --useTypes',
      'action getInvoices -p billing --apiClient=payments',
      'action createUser -p shop --actionType=db --useHook',
    ],
  },
  hook: {
    group: 'code',
    summary:
      'A TanStack Query hook for an existing action (`useQuery` for GET prefixes, `useMutation` otherwise; see Action names), calling its `\'use server\'` wrapper. Prefer `action --useHook`, which writes both.',
    examples: ['hook getUsers -p users'],
  },
  component: {
    group: 'code',
    summary:
      'A React component (`--kind`: generic, modal, card, form), an App Router file (`--componentType=page`, `--kind`: generic page, layout, loading, error, not-found, route, ...) or a shadcn component installed into a `ui` feature (`--componentType=ui`).',
    examples: [
      'component UserCard -p users --kind=card',
      'component users -p web --componentType=page --inferPath',
      'component button -p ui --componentType=ui',
    ],
  },
  store: {
    group: 'code',
    summary: 'A Zustand store, or a React Context provider with `--useContext`.',
    examples: ['store cartStore -p cart'],
  },
  declaration: {
    group: 'code',
    summary:
      'A standalone type (`data-type`), constant or utility in `lib/types`, `lib/constants` or `lib/utils`. Use it for declarations an action didn\'t already generate.',
    examples: ['declaration User -p users --kind=data-type', 'declaration formatPrice -p cart --kind=utility'],
  },
  'client-config': {
    group: 'config',
    summary:
      'Adds a named `ApiClient` to `lib/config/client.ts` with its own base URL env var (`<NAME>_API_URL`). Needed only for a second backend: the first action creates the default `api` client.',
    examples: ['client-config payments -p billing'],
  },
  dotenv: {
    group: 'config',
    summary:
      'Sets or removes env vars across a project\'s `.env*` files and keeps `lib/config/env.ts` (zod schema and accessors) in sync, optionally in other projects too.',
    examples: [
      'dotenv -p web --set USERS_API_URL=http://localhost:8080',
      'dotenv -p users --unset OLD_KEY',
    ],
  },
  docker: {
    group: 'deploy',
    summary:
      'A multi-stage Dockerfile (Next standalone output, non-root, healthcheck), `.dockerignore`, a `compose.yaml` service and `docker-build`/`docker-run` targets for an application.',
    examples: ['docker web'],
  },
  vercel: {
    group: 'deploy',
    summary:
      '`vercel.json` for deploying an application from this monorepo (workspace-root install, `nx build`, Nx output directory, skip unaffected commits).',
    examples: ['vercel web'],
  },
  cicd: {
    group: 'deploy',
    summary:
      'GitHub Actions: CI for affected projects (lint, test, build), plus opt-in Docker (GHCR) and Vercel deploy workflows and Dependabot.',
    examples: ['cicd', 'cicd --docker=web', 'cicd --vercel=web --dependencyUpdates=dependabot'],
  },
};

/**
 * Generators the skill leaves out, with the reason. Every generator in
 * generators.json is either documented or listed here.
 */
export const UNDOCUMENTED_GENERATORS: Record<string, string> = {
  init: 'installs the plugin and writes these files; run by `nx add next-feature`',
  preset: 'creates the workspace (create-next-feature)',
  'copy-deps': 'internal tooling',
};
