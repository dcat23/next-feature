import { type ChildProcess, execSync, spawn } from 'child_process';
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import { join, dirname } from 'path';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { parse } from 'yaml';
// pnpm 11 fails installs on unapproved dependency build scripts (e.g. nx's
// postinstall), which the generated test workspace doesn't approve
process.env.pnpm_config_strict_dep_builds = 'false';
// pnpm 11 only installs versions published more than a day ago by default
// (minimum-release-age: 1440 minutes) and otherwise falls back to an older
// one, so the just-published 0.0.0-e2e packages would be replaced by an old
// npm release
process.env.pnpm_config_minimum_release_age = '0';
// The local registry reuses one address across runs, so pnpm's metadata cache
// for it goes stale (it re-publishes 0.0.0-e2e each run, and proxied packages
// age), and pnpm trusts the cache. Use a fresh cache per run; the package
// store is separate, so tarballs are still reused.
const pnpmCacheDir = join(process.cwd(), 'tmp', 'e2e-pnpm-cache');
rmSync(pnpmCacheDir, { recursive: true, force: true });
process.env.pnpm_config_cache_dir = pnpmCacheDir;

// Generating, installing and building in the test workspace is slow
const SLOW = 10 * 60 * 1000;

describe('next-feature', () => {
  let projectDirectory: string;

  /** Runs a command in the test workspace; throws (with its output) on failure. */
  const run = (command: string) =>
    execSync(command, {
      cwd: projectDirectory,
      stdio: 'inherit',
      env: process.env,
    });

  /** Runs a command that must fail, returning its combined output. */
  const runFailing = (command: string): string => {
    try {
      execSync(command, { cwd: projectDirectory, stdio: 'pipe', env: process.env });
    } catch (error) {
      const { stdout, stderr } = error as { stdout: Buffer; stderr: Buffer };
      return `${stdout}${stderr}`;
    }
    throw new Error(`Expected "${command}" to fail`);
  };

  const read = (path: string) => readFileSync(join(projectDirectory, path), 'utf-8');
  const readJson = (path: string) => JSON.parse(read(path));

  beforeAll(() => {
    projectDirectory = createTestProject();
    // The plugin has been built and published to a local registry in the jest globalSetup
    // Install the plugin built with the latest source code into the test repo
    execSync(`pnpm add -D next-feature@e2e`, {
      cwd: projectDirectory,
      stdio: 'inherit',
      env: process.env,
    });
  });
  afterAll(() => {
    // E2E_KEEP=1 keeps the workspace for debugging a failed run
    if (projectDirectory && !process.env.E2E_KEEP) {
      // Cleanup the test project
      rmSync(projectDirectory, {
        recursive: true,
        force: true,
      });
    }
  });
  it('should be installed', () => {
    // npm ls will fail if the package is not installed properly
    execSync('pnpm ls --depth 100 next-feature', {
      cwd: projectDirectory,
      stdio: 'inherit',
    });
    // the build from this repo, not a published release
    expect(readJson('node_modules/next-feature/package.json').version).toBe('0.0.0-e2e');
  });

  it('should write the agent skill and its AGENTS.md block on init, keeping the rest of AGENTS.md', () => {
    // create-nx-workspace may already have written an AGENTS.md (Nx's own block)
    const agentsPath = join(projectDirectory, 'AGENTS.md');
    const before = existsSync(agentsPath) ? read('AGENTS.md') : '';
    writeFileSync(agentsPath, `${before}\n# Team rules\n`);

    run('pnpm exec nx g next-feature:init --no-interactive');

    const skill = read('.claude/skills/next-feature/SKILL.md');
    expect(skill).toMatch(/^---\nname: next-feature\n/);
    // rendered from the installed package's generators.json, schemas and content files
    expect(skill).toContain('next-feature 0.0.0-e2e');
    expect(skill).toContain('## Workflow');
    expect(skill).toMatch(/^#### action$/m);
    expect(skill).toContain('`--useHook`');

    const agents = read('AGENTS.md');
    expect(agents).toContain('# Team rules');
    // formatFiles may reformat the file, so only check Nx's markers survive
    if (before.includes('<!-- nx configuration start-->')) expect(agents).toContain('<!-- nx configuration end-->');
    expect(agents.match(/<!-- next-feature configuration start-->/g)).toHaveLength(1);

    // running init again replaces the block instead of adding another
    run('pnpm exec nx g next-feature:init --no-interactive');
    expect(read('AGENTS.md')).toBe(agents);
  });

  it(
    "should let an agent discover a generator through .mcp.json's Nx MCP server and run it with nx g",
    async () => {
      const server = readJson('.mcp.json').mcpServers['nx-mcp'];
      expect(server).toEqual({ type: 'stdio', command: 'npx', args: ['nx', 'mcp', '--no-minimal'] });

      // started the way the agent starts it: the command and args from .mcp.json
      const mcp = await mcpClient(projectDirectory, server.command, [...server.args, '--disableTelemetry']);
      try {
        const tools = (await mcp.request('tools/list')).tools.map((tool: { name: string }) => tool.name);
        expect(tools).toEqual(expect.arrayContaining(['nx_generators', 'nx_generator_schema', 'nx_workspace']));

        const text = (result: { content: { text: string }[] }) => result.content.map((c) => c.text).join('\n');
        const generators = text(await mcp.request('tools/call', { name: 'nx_generators', arguments: {} }));
        expect(generators).toContain('<next-feature:action:[Server-only API call');
        const schema = text(
          await mcp.request('tools/call', { name: 'nx_generator_schema', arguments: { generatorName: 'next-feature:action' } }),
        );
        expect(schema).toContain('"useHook"');
      } finally {
        mcp.close();
      }

      // no MCP tool runs generators: the agent runs them with nx g
      const preview = execSync('pnpm exec nx g next-feature:action getOrders -p orders --useTypes --useHook --dry-run --no-interactive', {
        cwd: projectDirectory,
        encoding: 'utf-8',
        env: process.env,
      });
      expect(preview).toContain('features/orders/src/lib/actions/order.ts');
      expect(existsSync(join(projectDirectory, 'features/orders'))).toBe(false);
    },
    SLOW
  );

  describe('code generators', () => {
    it('should require projectName instead of falling back to a base project', () => {
      const output = runFailing('pnpm exec nx g next-feature:client-config --no-interactive');
      expect(output).toContain("Required property 'projectName' is missing");
      expect(existsSync(join(projectDirectory, 'features/base'))).toBe(false);
    });

    it('should reject the removed base feature type', () => {
      const output = runFailing('pnpm exec nx g next-feature:feature demo --type=base --no-interactive');
      expect(output).toContain("'base' should be one of");
    });

    it('should explain that db actions need a database feature', () => {
      // no database feature yet (the database feature tests create one)
      const output = runFailing('pnpm exec nx g next-feature:action getUsers -p users --actionType=db --no-interactive');
      expect(output).toContain('actionType db needs a database feature');
      expect(output).toContain('next-feature:feature db --type=database');
    });

    it(
      'should generate an api action with a hook into a new feature that builds',
      () => {
        run('pnpm exec nx g next-feature:action getUsers -p users --useHook --no-interactive');

        // server-only action, client-safe contract, 'use server' wrapper
        expect(read('features/users/src/lib/actions/user.ts')).toMatch(/^import 'server-only';/);
        expect(read('features/users/src/lib/actions/user.ts')).toContain("from '@next-feature/client/server'");
        expect(read('features/users/src/lib/actions/user.action.ts')).toMatch(/^'use server';/);
        expect(existsSync(join(projectDirectory, 'features/users/src/lib/types/user.ts'))).toBe(true);
        // client config imports ApiClient from the server entry
        const config = read('features/users/src/lib/config/client.ts');
        expect(config).toMatch(/^import 'server-only';/);
        expect(config).toContain("import { ApiClient } from '@next-feature/client/server';");
        expect(read('features/users/src/server.ts')).toMatch(/^import 'server-only';/);

        run('pnpm exec nx build users');

        // @next-feature/client is declared in the feature, so the build keeps
        // it external instead of bundling it (and axios) into dist/
        expect(readJson('features/users/package.json').dependencies['@next-feature/client']).toBe('^0.0.0-e2e');
        expect(bareImports(join(projectDirectory, 'dist/features/users'))).toContain('@next-feature/client/server');
      },
      SLOW
    );
  });

  describe('ui feature', () => {
    it(
      'should keep the packages shadcn installs external and declared',
      () => {
        // the generator installs the style base (shadcn add index), keeping components.json
        run('pnpm exec nx g next-feature:feature ui --type=ui --no-interactive');
        expect(read('features/ui/vite.config.mts')).toContain('external: isExternal');
        expect(readJson('features/ui/components.json').aliases.utils).toBe('@feature/ui/lib/ui/utils');
        expect(read('features/ui/src/styles/globals.css')).toContain('shadcn/tailwind.css');
        expect(read('features/ui/src/lib/ui/utils.ts')).toContain('cn');

        run('pnpm exec nx run ui:shadcn --args="button --yes"');
        // dist/ only holds what the entry points reach
        writeFileSync(join(projectDirectory, 'features/ui/src/index.ts'), "export * from './components/ui/common/button';\n");
        run('pnpm exec nx build ui');

        const declared = (() => {
          const pkg = readJson('features/ui/package.json');
          return Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
        })();
        const imports = bareImports(join(projectDirectory, 'dist/features/ui'));
        const undeclared = imports.filter(
          (id) => !declared.some((name) => id === name || id.startsWith(`${name}/`))
        );

        // shadcn installed the style base for the button, and none of it was bundled
        expect(declared).toEqual(expect.arrayContaining(['class-variance-authority', 'cn', 'radix-ui']));
        expect(declared.length).toBeGreaterThan(4);
        expect(imports.length).toBeGreaterThan(0);
        expect(undeclared).toEqual([]);
      },
      SLOW
    );
  });

  describe('application', () => {
    it(
      'should generate an application with logging and two API clients that passes next build',
      () => {
        run('pnpm exec nx g next-feature:application web --no-interactive');

        // instrumentation reaches @next-feature/logging/server ('server-only'),
        // error.tsx uses the client-safe browser logger: next build fails on
        // a broken server/client boundary
        expect(read('apps/web/instrumentation.ts')).toContain("import('@next-feature/logging/server')");
        expect(read('apps/web/lib/config/logging.ts')).toContain("createPinoOptions({ service: 'web' })");
        // logging env vars are optional overrides: documented, never required
        expect(read('apps/web/.env.example')).toContain('NEXT_PUBLIC_LOGGING_BEACON_PATH=/api/log');
        // the server-component root layout renders the package's client
        // component: only builds if 'use client' survived the library build
        expect(read('apps/web/app/layout.tsx')).toContain('<GlobalErrorHandler />');
        // Tailwind v4 in CSS, with the shadcn style base installed and the features @source'd
        expect(existsSync(join(projectDirectory, 'apps/web/tailwind.config.js'))).toBe(false);
        expect(read('apps/web/app/global.css')).toContain('@source "../../../features";');
        expect(read('apps/web/app/global.css')).toContain('shadcn/tailwind.css');
        expect(readJson('apps/web/components.json').aliases.utils).toBe('@app/web/lib/ui/utils');
        expect(read('node_modules/@next-feature/logging/components/global-error-handler.js')).toMatch(/^["']use client["'];/);
        expect(read('node_modules/@next-feature/client/hooks/use-api-error.js')).toMatch(/^["']use client["'];/);

        // two API clients in an app without src/: the default (from the
        // first action) and a named one, each with its own base URL var
        run('pnpm exec nx g next-feature:action getUsers -p web --no-interactive');
        run('pnpm exec nx g next-feature:action getPayments -p web --apiClient=payments --no-interactive');
        const config = read('apps/web/lib/config/client.ts');
        expect(config).toContain('export default api;');
        expect(config).toContain('export const payments = new ApiClient({');
        expect(read('apps/web/lib/actions/payment.ts')).toContain("import { payments } from '../config/client';");
        expect(read('apps/web/.env')).toMatch(/^PAYMENTS_API_URL=/m);
        expect(readJson('package.json').dependencies['@next-feature/logging']).toBe('0.0.0-e2e');
        // @nx/next's sample route is removed
        expect(existsSync(join(projectDirectory, 'apps/web/app/api/hello'))).toBe(false);
        expect(existsSync(join(projectDirectory, 'apps/web/app/api/health/route.ts'))).toBe(true);
        expect(existsSync(join(projectDirectory, 'apps/web/app/api/ready/route.ts'))).toBe(true);

        run('pnpm exec nx build web');
      },
      SLOW
    );

    it(
      'should configure Vercel with a build command whose output is in outputDirectory',
      () => {
        run('pnpm exec nx g next-feature:vercel web --no-interactive');
        const config = JSON.parse(read('apps/web/vercel.json'));
        expect(config.framework).toBe('nextjs');
        expect(config.ignoreCommand).toMatch(/npx -y nx-ignore@[\d.]+ web$/);
        // Vercel runs the commands in the Root Directory (apps/web) and reads .next from outputDirectory
        const appDirectory = join(projectDirectory, 'apps/web');
        rmSync(join(projectDirectory, 'dist/apps/web'), { recursive: true, force: true });
        execSync(config.buildCommand, { cwd: appDirectory, stdio: 'inherit', env: process.env });
        expect(existsSync(join(appDirectory, config.outputDirectory, 'routes-manifest.json'))).toBe(true);
      },
      SLOW
    );

    it(
      'should containerize the application with a standalone build',
      () => {
        run('pnpm exec nx g next-feature:docker web --no-interactive');
        expect(read('apps/web/Dockerfile')).toContain('RUN pnpm exec nx build web --skip-nx-cache');
        expect(read('apps/web/Dockerfile')).toContain("+ '/api/health')");
        expect(read('compose.yaml')).toContain('dockerfile: apps/web/Dockerfile');
        expect(read('.dockerignore')).toContain('**/.env');
        // standalone only when the Dockerfile asks for it: a plain build is unchanged
        run('pnpm exec nx build web --skip-nx-cache');
        expect(existsSync(join(projectDirectory, 'dist/apps/web/.next/standalone'))).toBe(false);

        if (!hasDocker()) {
          console.warn('Docker is not available: skipping the image build');
          return;
        }
        // Test-only: the image installs from the local registry on the host
        // (--network=host), with the pnpm settings the suite sets via env vars
        writeFileSync(
          join(projectDirectory, 'pnpm-workspace.yaml'),
          read('pnpm-workspace.yaml').replace(/: set this to true or false/g, ': true') +
            'strictDepBuilds: false\nminimumReleaseAge: 0\n'
        );
        writeFileSync(join(projectDirectory, '.npmrc'), `registry=${process.env.pnpm_config_registry}\n`);
        run('docker build --network=host -f apps/web/Dockerfile -t next-feature-e2e-web .');
        try {
          // the app's .env, as compose's env_file: the server exits on missing variables
          run('docker run -d --name next-feature-e2e-web -p 3999:3000 --env-file apps/web/.env next-feature-e2e-web');
          expect(waitForStatus('http://127.0.0.1:3999/', 200)).toBe(true);
          // liveness and readiness (no checks configured), which the HEALTHCHECK uses
          expect(waitForStatus('http://127.0.0.1:3999/api/health', 200)).toBe(true);
          expect(waitForStatus('http://127.0.0.1:3999/api/ready', 200)).toBe(true);
        } finally {
          execSync('docker rm -f next-feature-e2e-web', { stdio: 'ignore' });
        }
      },
      SLOW
    );

    it(
      'should trace a request through the ApiClient call to an OTLP collector, with the trace_id in its log lines',
      async () => {
        // test-only route: an ApiClient call (getUsers, from the first test) and a log line
        mkdirSync(join(projectDirectory, 'apps/web/app/api/trace-probe'), { recursive: true });
        writeFileSync(
          join(projectDirectory, 'apps/web/app/api/trace-probe/route.ts'),
          `import { NextResponse } from 'next/server';
import { getUsers } from '../../../lib/actions/user';
import { logger } from '../../../lib/config/logging';

export const dynamic = 'force-dynamic';

export async function GET() {
  const result = await getUsers();
  logger.info({ success: result.success }, 'trace probe');
  return NextResponse.json(result);
}
`
        );
        run('pnpm exec nx build web --skip-nx-cache');

        const backendHeaders: Record<string, string | string[] | undefined>[] = [];
        const exported: OtlpTraces[] = [];
        const backend = await listen((request, response) => {
          backendHeaders.push(request.headers);
          response.setHeader('content-type', 'application/json');
          response.end('[]');
        });
        const collector = await listen((request, response) => {
          let body = '';
          request.on('data', (chunk) => (body += chunk));
          request.on('end', () => {
            exported.push(JSON.parse(body));
            response.setHeader('content-type', 'application/json');
            response.end('{}');
          });
        });

        try {
          // with an OTLP endpoint (JSON, so the test can read it)
          const traced = await startWeb(3998, {
            WEB_API_URL: `http://127.0.0.1:${backend.port}`,
            OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${collector.port}`,
            OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
          });
          try {
            const response = await httpGet('http://127.0.0.1:3998/api/trace-probe');
            expect(JSON.parse(response.body)).toMatchObject({ success: true, data: [] });

            const traceparent = String(backendHeaders[0]?.['traceparent'] ?? '');
            const [, traceId, spanId] = traceparent.split('-');
            expect(traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);

            // BatchSpanProcessor exports every 5s
            const clientSpan = await waitFor(() =>
              exported
                .flatMap((traces) => traces.resourceSpans)
                .flatMap((resource) => resource.scopeSpans)
                // @vercel/otel traces the ApiClient's (axios) request through node:http
                .filter((scope) => scope.scope.name === '@vercel/otel/fetch')
                .flatMap((scope) => scope.spans)
                .find((span) => span.spanId === spanId)
            );
            if (!clientSpan) {
              // what the collector received, to tell a missing export from a different span
              const summary = exported
                .flatMap((traces) => traces.resourceSpans)
                .flatMap((resource) => resource.scopeSpans)
                .map((scope) => `${scope.scope.name}: ${scope.spans.map((span) => `${span.name} ${span.traceId}/${span.spanId}`).join(', ')}`);
              throw new Error(`no @vercel/otel/fetch span ${spanId} (traceparent ${traceparent}); exported:\n${summary.join('\n')}`);
            }
            expect(clientSpan).toMatchObject({ traceId, kind: 3 });
            expect(clientSpan?.name).toContain(`GET http://127.0.0.1:${backend.port}/users`);
            const scopes = exported.flatMap((traces) => traces.resourceSpans).flatMap((r) => r.scopeSpans);
            // ApiClient's own spans are opt-in (tracing: true): one client span per call
            expect(scopes.some((scope) => scope.scope.name === '@next-feature/client')).toBe(false);
            const allSpans = scopes.flatMap((s) => s.spans);
            // Next.js' own request span is the client span's ancestor, in the same trace
            expect(allSpans.some((span) => span.spanId === clientSpan?.parentSpanId)).toBe(true);

            const probeLog = await traced.log('trace probe');
            expect(probeLog).toMatchObject({ service: 'web', trace_id: traceId });
          } finally {
            await traced.stop();
          }

          // without the OTLP variables: nothing exported, no trace headers, no startup error
          backendHeaders.length = 0;
          exported.length = 0;
          const untraced = await startWeb(3998, { WEB_API_URL: `http://127.0.0.1:${backend.port}` });
          try {
            const response = await httpGet('http://127.0.0.1:3998/api/trace-probe');
            expect(JSON.parse(response.body)).toMatchObject({ success: true, data: [] });
            expect(backendHeaders[0]?.['traceparent']).toBeUndefined();
            const probeLog = await untraced.log('trace probe');
            expect(probeLog).toMatchObject({ service: 'web' });
            expect(probeLog).not.toHaveProperty('trace_id');
            await new Promise((resolve) => setTimeout(resolve, 6000));
            expect(exported).toEqual([]);
            expect(untraced.output()).not.toMatch(/Error:|ECONNREFUSED|OTLP/);
          } finally {
            await untraced.stop();
          }
        } finally {
          backend.server.close();
          collector.server.close();
          rmSync(join(projectDirectory, 'apps/web/app/api/trace-probe'), { recursive: true, force: true });
        }
      },
      SLOW
    );

    /**
     * The built web app's production server, as users run it locally, with
     * its output (pino JSON lines) collected. A bare `next start` can't load
     * the build's next.config.js: withNx needs the Nx task context.
     */
    async function startWeb(port: number, env: Record<string, string>) {
      let output = '';
      const child = serveWeb(port, { ...appEnv(), ...env });
      child.stdout.on('data', (chunk) => (output += chunk));
      child.stderr.on('data', (chunk) => (output += chunk));
      const exited = new Promise<void>((resolve) => child.on('exit', () => resolve()));
      const kill = (signal: NodeJS.Signals) => {
        try {
          process.kill(-(child.pid as number), signal);
        } catch {
          // already exited
        }
      };
      // waits for the exit, so the next server can bind the same port (and its health check doesn't reach this one)
      const stop = async () => {
        kill('SIGTERM');
        const timer = setTimeout(() => kill('SIGKILL'), 10_000);
        await exited;
        clearTimeout(timer);
      };
      let lastError: unknown;
      const up = await waitFor(async () => {
        try {
          const { status } = await httpGet(`http://127.0.0.1:${port}/api/health`);
          lastError = `status ${status}`;
          return status === 200 || undefined;
        } catch (error) {
          lastError = error;
          return undefined;
        }
      });
      if (!up) {
        await stop();
        throw new Error(`next start didn't come up (last health check: ${String(lastError)}):\n${output}`);
      }
      const logs = () =>
        output
          .split('\n')
          .filter((line) => line.startsWith('{'))
          .map((line) => JSON.parse(line) as Record<string, unknown>);
      // pino writes asynchronously and the line arrives through nx serve: it can trail the response
      const log = (msg: string) => waitFor(() => logs().find((line) => line['msg'] === msg));
      return { stop, logs, log, output: () => output };
    }

    it(
      'should exit at startup naming a missing required environment variable',
      async () => {
        // the trace probe test above built web; env.ts requires WEB_API_URL (client-config)
        expect(read('apps/web/lib/config/env.ts')).toContain('WEB_API_URL: z.string(),');
        const env = appEnv();
        delete env['WEB_API_URL'];
        const child = serveWeb(3997, env);
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        const code = await new Promise<number | null>((resolve) => {
          const timer = setTimeout(() => {
            process.kill(-(child.pid as number), 'SIGKILL');
            resolve(null);
          }, 60_000);
          child.on('exit', (exitCode) => {
            clearTimeout(timer);
            resolve(exitCode);
          });
        });
        // the server exits with 1; Nx reports a continuous task that exited as 130
        expect(code).not.toBeNull();
        expect(code).not.toBe(0);
        expect(output).toContain('Invalid environment variables');
        expect(output).toMatch(/- WEB_API_URL: /);
        expect(output).not.toMatch(/- PAYMENTS_API_URL: /);
      },
      SLOW
    );

    /** The web app's .env, as `next start` would load it in the app directory */
    function appEnv(): Record<string, string> {
      return Object.fromEntries(
        read('apps/web/.env')
          .split('\n')
          .map((line) => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/))
          .filter((match): match is RegExpMatchArray => !!match)
          .map(([, key, value]) => [key, value.replace(/^(['"])(.*)\1$/, '$2')])
      );
    }

    /**
     * `nx serve web --configuration=production` (next start on the build
     * output) with exactly the app variables given: Nx doesn't load
     * apps/web/.env, and the test runner's own values for them are dropped.
     */
    function serveWeb(port: number, env: Record<string, string>) {
      return spawn(
        'pnpm',
        ['exec', 'nx', 'serve', 'web', '--configuration=production', `--port=${port}`, '--skip-nx-cache'],
        {
          cwd: projectDirectory,
          // NODE_ENV as next start sets it: jest's 'test' isn't in env.ts's enum
          env: {
            ...withoutAppEnv(process.env),
            ...env,
            NODE_ENV: 'production',
            NX_LOAD_DOT_ENV_FILES: 'false',
            NX_DAEMON: 'false',
            NX_TUI: 'false',
          },
          detached: true,
        }
      );
    }

    /** process.env without the app's own variables, in case the test runner has any set */
    function withoutAppEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
      const keys = new Set(Object.keys(appEnv()));
      return Object.fromEntries(Object.entries(env).filter(([key]) => !keys.has(key)));
    }

    it(
      'should generate CI and deploy workflows whose affected check finds the app',
      () => {
        run('pnpm exec nx g next-feature:cicd --docker=web --vercel=web --dependencyUpdates=dependabot --no-interactive');
        const ci = parse(read('.github/workflows/ci.yml'));
        const ciRuns = ci.jobs.main.steps.flatMap((step: { run?: string }) => (step.run ? [step.run] : []));
        expect(ciRuns).toEqual(['pnpm install --frozen-lockfile', 'pnpm exec nx affected -t lint test build']);
        expect(existsSync(join(projectDirectory, '.github/dependabot.yml'))).toBe(true);
        expect(readJson('apps/web/vercel.json').git).toEqual({ deploymentEnabled: false });

        // the deploy workflows' affected check, with the changed files given directly (no git in this workspace)
        const docker = parse(read('.github/workflows/deploy-web-docker.yml'));
        const check = docker.jobs.deploy.steps.find((step: { id?: string }) => step.id === 'affected').run as string;
        const [, command, filter] = check.match(/(pnpm exec nx show projects --affected --projects=web) \| (grep -x 'web' > \/dev\/null)/) ?? [];
        expect(command).toBeDefined();
        const affected = (files: string) => {
          try {
            execSync(`${command} --files=${files} | ${filter}`, { cwd: projectDirectory, stdio: 'pipe', env: process.env });
            return true;
          } catch {
            return false;
          }
        };
        expect(affected('apps/web/next.config.js')).toBe(true);
        expect(affected('README.md')).toBe(false);
      },
      SLOW
    );

    it(
      'should generate an application with auth whose API client uses getAccessToken() and passes next build',
      () => {
        run('pnpm exec nx g next-feature:application portal --useAuth --skipLogging --no-interactive');

        expect(read('apps/portal/proxy.ts')).toContain('export const proxy = auth((request) => {');
        // backend tokens never reach the session (and so the browser)
        const callbacks = read('features/auth/src/lib/auth/callbacks.ts');
        const sessionCallback = callbacks.slice(callbacks.indexOf('export const session'), callbacks.indexOf('export const redirect'));
        expect(sessionCallback).not.toMatch(/accessToken|refreshToken/);
        // OAuth sign-ins are exchanged with the backend, refused until implemented
        expect(read('features/auth/src/lib/auth/auth.config.ts')).toContain('signIn,');
        expect(read('apps/portal/.env.example')).toMatch(/^AUTH_GOOGLE_ID=$/m);

        run('pnpm exec nx g next-feature:action getProfile -p portal --no-interactive');
        const configPath = 'apps/portal/lib/config/client.ts';
        const config = read(configPath);
        expect(config).toContain('//   const token = await getAccessToken();');
        // use the documented example for real: must type-check in next build
        writeFileSync(
          join(projectDirectory, configPath),
          config
            .replace("import 'server-only';", "import 'server-only';\nimport { getAccessToken } from '@feature/auth/server';")
            .replace(/\n\s*\/\/ onAuthenticated[\s\S]*?\/\/ \},/, `
  onAuthenticated: async (config) => {
    const token = await getAccessToken();
    if (token) config.headers.Authorization = \`Bearer \${token}\`;
  },`)
        );
        expect(read(configPath)).toContain('onAuthenticated: async (config) => {\n    const token');

        run('pnpm exec nx build portal');
      },
      SLOW
    );
  });

  describe('database feature', () => {
    const write = (path: string, content: string) => {
      mkdirSync(dirname(join(projectDirectory, path)), { recursive: true });
      writeFileSync(join(projectDirectory, path), content);
    };
    /** Sets DATABASE_URL in a project's .env (Nx loads the feature's for the db-* targets) */
    const setDatabaseUrl = (envFile: string, url: string) =>
      write(envFile, read(envFile).replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${url}`));

    it(
      'should generate a Prisma feature an app queries from a server component and a server action, migrated through its Nx targets',
      async () => {
        run('pnpm exec nx g next-feature:feature db --type=database --no-interactive');
        // pnpm 11 refuses Prisma's install scripts unless approved (the suite itself relaxes strictDepBuilds)
        expect(read('pnpm-workspace.yaml')).toMatch(/^allowBuilds:\n(?: {2}.*\n)*? {2}prisma: true$/m);
        expect(read('compose.yaml')).toContain('image: postgres:');

        run('pnpm exec nx g next-feature:application shop --skipLogging --skipShadcn --no-interactive');
        // the app needs its own DATABASE_URL (the feature's .env is for the db-* targets)
        run('pnpm exec nx g next-feature:dotenv -p shop --set DATABASE_URL=postgresql://postgres:postgres@localhost:5432/db --no-interactive');

        // a server component and a 'use server' action querying through the feature
        write(
          'apps/shop/app/users/actions.ts',
          `'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@feature/db/server';

export async function createUser(formData: FormData) {
  await db.user.create({ data: { email: String(formData.get('email')) } });
  revalidatePath('/users');
}
`
        );
        write(
          'apps/shop/app/users/page.tsx',
          `import { db } from '@feature/db/server';
import type { User } from '@feature/db';
import { createUser } from './actions';

export const dynamic = 'force-dynamic';

export default async function UsersPage() {
  const users: User[] = await db.user.findMany({ orderBy: { email: 'asc' } });
  return (
    <main>
      <ul>
        {users.map((user) => (
          <li key={user.id}>{user.email}</li>
        ))}
      </ul>
      <form action={createUser}>
        <input name="email" type="email" />
        <button type="submit">Add</button>
      </form>
    </main>
  );
}
`
        );
        // calls the server action from the server, so the test can exercise it over HTTP
        write(
          'apps/shop/app/api/users/route.ts',
          `import { createUser } from '../../users/actions';

export async function POST(request: Request) {
  await createUser(await request.formData());
  return Response.json({ created: true });
}
`
        );
        // generated db actions (#69): a server component reads through the server-only
        // action, a client component through the hooks, which call the 'use server' wrappers
        run('pnpm exec nx g next-feature:action getUsers -p shop --actionType=db --useHook --no-interactive');
        run('pnpm exec nx g next-feature:action createUser -p shop --actionType=db --useHook --no-interactive');
        expect(read('apps/shop/lib/actions/user.ts')).toContain("import { db } from '@feature/db/server';");
        expect(read('apps/shop/lib/types/user.ts')).toContain('export const createUserSchema = z.object({\n  email: z.string(),\n  name: z.string().nullish(),\n});');
        write(
          'apps/shop/app/members/members.tsx',
          `'use client';
import { useState } from 'react';
import { useCreateUser } from '../../hooks/use-create-user';
import { useGetUsers } from '../../hooks/use-get-users';

export function Members() {
  const users = useGetUsers();
  const createUser = useCreateUser();
  const [email, setEmail] = useState('');
  return (
    <section>
      <ul>{users.data?.map((user) => <li key={user.id}>{user.email}</li>)}</ul>
      <input value={email} onChange={(event) => setEmail(event.target.value)} />
      <button onClick={() => createUser.mutate({ email }, { onSuccess: () => users.refetch() })}>Add</button>
      {createUser.error && <p>{createUser.error.message}</p>}
    </section>
  );
}
`
        );
        write(
          'apps/shop/app/members/page.tsx',
          `import { getUsers } from '../../lib/actions/user';
import { Members } from './members';

export const dynamic = 'force-dynamic';

export default async function MembersPage() {
  const response = await getUsers({ email: { endsWith: '@example.com' } });
  return (
    <main>
      <ol>{response.success && response.data.map((user) => <li key={user.id}>{user.email}</li>)}</ol>
      <Members />
    </main>
  );
}
`
        );
        // the 'use server' wrappers the hooks call, reachable over HTTP for the test
        write(
          'apps/shop/app/api/members/route.ts',
          `import { createUserAction } from '../../../lib/actions/user.action';

export async function POST(request: Request) {
  return Response.json(await createUserAction(await request.json()));
}
`
        );
        const health = 'apps/shop/lib/config/health.ts';
        write(
          health,
          read(health)
            .replace("import 'server-only';", "import 'server-only';\nimport { checkDatabase } from '@feature/db/server';")
            .replace('export const readinessChecks: Record<string, ReadinessCheck> = {};', 'export const readinessChecks: Record<string, ReadinessCheck> = {\n  database: checkDatabase,\n};')
        );

        // the generated client is gitignored: the app's build generates it first (^db-generate)
        // and builds without a database (the client is created on first query)
        rmSync(join(projectDirectory, 'features/db/src/generated'), { recursive: true, force: true });
        run('pnpm exec nx build shop --skip-nx-cache');
        expect(existsSync(join(projectDirectory, 'features/db/src/generated/prisma/client.ts'))).toBe(true);
        // the feature's own build keeps the client's Node builtins (no browser shims)
        run('pnpm exec nx build db --skip-nx-cache');
        expect(existsSync(join(projectDirectory, 'dist/features/db/_virtual'))).toBe(false);
        expect(read('dist/features/db/generated/prisma/internal/class.js')).toContain('import("node:buffer")');

        if (!hasDocker()) {
          console.warn('Docker is not available: skipping the database migrations and queries');
          return;
        }
        const container = 'next-feature-e2e-postgres';
        execSync(`docker rm -f ${container}`, { stdio: 'ignore' });
        run(`docker run -d --name ${container} -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:17-alpine`);
        let server: ChildProcess | undefined;
        try {
          const ready = await waitFor(() => {
            try {
              execSync(`docker exec ${container} pg_isready -U postgres`, { stdio: 'ignore' });
              return true;
            } catch {
              return undefined;
            }
          });
          expect(ready).toBe(true);
          const url = (database: string) => `postgresql://postgres:postgres@127.0.0.1:55432/${database}?schema=public`;

          // db-migrate creates the database and the first migration, db-seed fills it
          setDatabaseUrl('features/db/.env', url('shop'));
          run('pnpm exec nx run db:db-migrate --name=init');
          const migrations = readdirSync(join(projectDirectory, 'features/db/prisma/migrations'));
          const init = migrations.find((name) => name.endsWith('_init'));
          expect(init).toBeDefined();
          expect(read(`features/db/prisma/migrations/${init}/migration.sql`)).toContain('CREATE TABLE "User"');
          run('pnpm exec nx run db:db-seed');

          // db-migrate-deploy applies the committed migrations to another database
          execSync(`docker exec ${container} psql -U postgres -c "CREATE DATABASE deployed"`, { stdio: 'ignore' });
          setDatabaseUrl('features/db/.env', url('deployed'));
          run('pnpm exec nx run db:db-migrate-deploy');
          const tables = execSync(`docker exec ${container} psql -U postgres -d deployed -tAc "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"`, { encoding: 'utf-8' });
          expect(tables.split('\n')).toContain('User');

          // the built app against the seeded database
          const port = 3998;
          server = spawn('pnpm', ['exec', 'nx', 'serve', 'shop', '--configuration=production', `--port=${port}`, '--skip-nx-cache'], {
            cwd: projectDirectory,
            // the app's .env (startup validation exits on missing variables), against the seeded database
            env: {
              ...process.env,
              ...Object.fromEntries(
                read('apps/shop/.env')
                  .split('\n')
                  .map((line) => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/))
                  .filter((match): match is RegExpMatchArray => !!match)
                  .map(([, key, value]) => [key, value.replace(/^(['"])(.*)\1$/, '$2')])
              ),
              DATABASE_URL: url('shop'),
              NODE_ENV: 'production',
              NX_LOAD_DOT_ENV_FILES: 'false',
              NX_DAEMON: 'false',
              NX_TUI: 'false',
            },
            stdio: 'ignore',
            detached: true,
          });
          const status = (path: string) => httpGet(`http://127.0.0.1:${port}${path}`).then((r) => r.status).catch(() => 0);
          expect(await waitFor(async () => ((await status('/api/ready')) === 200 ? true : undefined))).toBe(true);
          expect((await httpGet(`http://127.0.0.1:${port}/users`)).body).toContain('admin@example.com');

          // the server action, called by the route handler
          const created = execSync(`curl -s -X POST -F email=new@example.com http://127.0.0.1:${port}/api/users`, { encoding: 'utf-8' });
          expect(JSON.parse(created)).toEqual({ created: true });
          expect((await httpGet(`http://127.0.0.1:${port}/users`)).body).toContain('new@example.com');

          // generated db actions: the server component, then the 'use server' wrapper
          expect((await httpGet(`http://127.0.0.1:${port}/members`)).body).toContain('admin@example.com');
          const post = (body: object) =>
            JSON.parse(
              execSync(`curl -s -X POST -H 'Content-Type: application/json' -d '${JSON.stringify(body)}' http://127.0.0.1:${port}/api/members`, {
                encoding: 'utf-8',
              })
            );
          const member = post({ email: 'member@example.com', name: 'Member' });
          expect(member).toMatchObject({ success: true, data: { email: 'member@example.com', name: 'Member' } });
          expect((await httpGet(`http://127.0.0.1:${port}/members`)).body).toContain('member@example.com');
          // Prisma's unique violation as a ProblemDetail, without its message (call site, paths)
          const duplicate = post({ email: 'member@example.com' });
          expect(duplicate).toMatchObject({ success: false, error: { status: 409, title: 'Conflict', instance: 'P2002' } });
          expect(JSON.stringify(duplicate)).not.toContain('invocation');
          // zod validation from the generated contract
          const invalid = post({ name: 'No email' });
          expect(invalid).toMatchObject({ success: false, error: { status: 400 } });
          expect(Object.keys(invalid.error.errors)).toEqual(['email']);

          // readiness fails while the database is down
          execSync(`docker stop ${container}`, { stdio: 'ignore' });
          expect(await waitFor(async () => ((await status('/api/ready')) === 503 ? true : undefined))).toBe(true);
        } finally {
          if (server?.pid) {
            try {
              process.kill(-server.pid, 'SIGKILL');
            } catch {
              // already exited
            }
          }
          execSync(`docker rm -f ${container}`, { stdio: 'ignore' });
        }
      },
      SLOW
    );
  });
});

/** A minimal MCP stdio client: newline-delimited JSON-RPC, initialized */
async function mcpClient(cwd: string, command: string, args: string[]) {
  const child = spawn(command, args, { cwd, env: process.env, stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let nextId = 1;
  let buffer = '';
  child.stdout.setEncoding('utf-8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      let message: { id?: number; result?: unknown; error?: { message: string } };
      try {
        message = JSON.parse(line);
      } catch {
        continue; // not a JSON-RPC message
      }
      const waiter = message.id === undefined ? undefined : pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id as number);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    }
  });
  child.on('exit', (code) => {
    for (const { reject } of pending.values()) reject(new Error(`MCP server exited (${code})`));
    pending.clear();
  });
  const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON-RPC results are untyped
  const request = (method: string, params: object = {}): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      send({ jsonrpc: '2.0', id, method, params });
    });

  await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'next-feature-e2e', version: '0' },
  });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return { request, close: () => child.kill() };
}

function hasDocker(): boolean {
  try {
    execSync('docker info', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Polls `url` until it answers with `status` (about 60s) */
function waitForStatus(url: string, status: number): boolean {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const code = execSync(`curl -s -o /dev/null -w "%{http_code}" ${url}`, { encoding: 'utf-8' }).trim();
      if (Number(code) === status) return true;
    } catch {
      // not up yet
    }
    execSync('sleep 1');
  }
  return false;
}

/** Bare module specifiers imported by the built JS files under `dir`. */
function bareImports(dir: string): string[] {
  const ids = new Set<string>();
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.js')) {
        const source = readFileSync(path, 'utf-8');
        for (const [, id] of source.matchAll(/(?:from|import)\s*\(?\s*["']([^"'.][^"']*)["']/g)) {
          ids.add(id);
        }
      }
    }
  };
  walk(dir);
  return [...ids].sort();
}

/**
 * Creates a test project with create-nx-workspace and installs the plugin
 * @returns The directory where the test project was created
 */
function createTestProject() {
  const projectName = 'test-project';
  const projectDirectory = join(process.cwd(), 'tmp', projectName);
  // Ensure projectDirectory is empty
  rmSync(projectDirectory, {
    recursive: true,
    force: true,
  });
  mkdirSync(dirname(projectDirectory), {
    recursive: true,
  });
  // Match the workspace's Nx version so the plugin's peer deps line up, and skip
  // git: tmp/ is gitignored by this repo, which breaks create-nx-workspace's git add
  const { version: nxVersion } = require('nx/package.json');
  execSync(
    `pnpm dlx create-nx-workspace@${nxVersion} ${projectName} --preset apps --nxCloud=skip --skipGit --no-interactive`,
    {
      cwd: dirname(projectDirectory),
      stdio: 'inherit',
      env: process.env,
    }
  );
  console.log(`Created test project in "${projectDirectory}"`);
  return projectDirectory;
}

interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
}
/** OTLP/JSON trace export request body */
interface OtlpTraces {
  resourceSpans: { scopeSpans: { scope: { name: string }; spans: OtlpSpan[] }[] }[];
}

/** An HTTP server on a free local port */
function listen(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  return new Promise<{ server: Server; port: number }>((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port }));
  });
}

/** Polls `check` until it returns a value (about 30s), without blocking the event loop */
async function waitFor<T>(check: () => T | undefined | Promise<T | undefined>): Promise<T | undefined> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const value = await check();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return undefined;
}

/** GET with Node's http client: the e2e's jest environment has no global fetch */
function httpGet(url: string, timeoutMs = 5000) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const request = httpRequest(url, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error(`timed out after ${timeoutMs}ms`)));
    request.on('error', reject);
    request.end();
  });
}
