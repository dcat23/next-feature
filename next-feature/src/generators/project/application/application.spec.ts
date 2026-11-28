import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, readJson, readProjectConfiguration } from '@nx/devkit';
import { applicationGenerator } from './application';
import { OTEL_API_VERSION, VERCEL_OTEL_VERSION } from '../../../lib/constants/versions';
import { ApplicationGeneratorSchema } from './schema';
import { installShadcnBaseTask } from '../../../lib/utils/shadcn';

jest.mock('../../../lib/utils/shadcn', () => ({
  ...jest.requireActual('../../../lib/utils/shadcn'),
  installShadcnBaseTask: jest.fn(() => jest.fn()),
}));
describe('application generator', () => {
  let tree: Tree;
  const options: ApplicationGeneratorSchema = { name: 'test' };
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });
  it('should run successfully', async () => {
    await applicationGenerator(tree, options);
    const config = readProjectConfiguration(tree, 'test');
    expect(config).toBeDefined();
  });

  it('should register a shadcn target on the project', async () => {
    await applicationGenerator(tree, options);
    const config = readProjectConfiguration(tree, 'test');
    expect(config.targets?.shadcn?.executor).toBe('next-feature:shadcn');
  });

  it("should remove @nx/next's sample hello route", async () => {
    await applicationGenerator(tree, options);
    expect(tree.exists('apps/test/app/api/hello/route.ts')).toBe(false);
  });

  describe('styles and shadcn', () => {
    it('should not generate a CSS module or a Tailwind v3 config', async () => {
      await applicationGenerator(tree, options);
      expect(tree.exists('apps/test/app/page.module.css')).toBeFalsy();
      expect(tree.exists('apps/test/tailwind.config.js')).toBeFalsy();
      const postcss = tree.read('apps/test/postcss.config.js', 'utf-8');
      expect(postcss).toContain("'@tailwindcss/postcss': {}");
      expect(postcss).not.toContain('autoprefixer');
    });

    it('should @source the feature libraries from app/global.css', async () => {
      await applicationGenerator(tree, options);
      const css = tree.read('apps/test/app/global.css', 'utf-8');
      expect(css).toContain("@import 'tailwindcss';");
      expect(css).toContain('@source "../../../features";');
    });

    it('should point components.json at src/app/global.css with useSrc', async () => {
      await applicationGenerator(tree, { name: 'test', useSrc: true });
      expect(readJson(tree, 'apps/test/components.json').tailwind.css).toBe('src/app/global.css');
      expect(tree.read('apps/test/src/app/global.css', 'utf-8')).toContain('@source "../../../../features";');
    });

    it('should point components.json at app/global.css without useSrc', async () => {
      await applicationGenerator(tree, options);
      expect(readJson(tree, 'apps/test/components.json').tailwind.css).toBe('app/global.css');
    });

    it('should install the shadcn style base after the install task', async () => {
      (installShadcnBaseTask as jest.Mock).mockClear();
      await applicationGenerator(tree, options);
      expect(installShadcnBaseTask).toHaveBeenCalledWith(tree.root, 'apps/test', 'test');
    });

    it('should skip the style base with skipShadcn', async () => {
      (installShadcnBaseTask as jest.Mock).mockClear();
      await applicationGenerator(tree, { ...options, skipShadcn: true });
      expect(installShadcnBaseTask).not.toHaveBeenCalled();
    });
  });

  describe('proxy', () => {
    const matcher = String.raw`'/((?!_next|api/(?:health|ready)(?:/|$)|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)'`;

    it('should generate a passthrough proxy.ts with the matcher config by default', async () => {
      await applicationGenerator(tree, options);
      const proxy = tree.read('apps/test/proxy.ts', 'utf-8');
      expect(proxy).toContain('export function proxy(request: NextRequest)');
      expect(proxy).not.toContain('next-auth');
      expect(proxy).toContain(matcher);
      expect(proxy).toContain(String.raw`'/(api/(?!(?:health|ready)(?:/|$)).*)'`);
    });

    it('should wrap the proxy with the auth feature\'s auth() when useAuth is true', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const proxy = tree.read('apps/test/proxy.ts', 'utf-8');
      expect(proxy).toContain("import { auth } from '@feature/auth/server';");
      expect(proxy).not.toContain('NextAuth(');
      expect(proxy).toContain('export const proxy = auth((request) => {');
      expect(proxy).toContain(matcher);
    });

    it('should put proxy.ts in src/ with useSrc', async () => {
      await applicationGenerator(tree, { name: 'test', useSrc: true });
      expect(tree.exists('apps/test/src/proxy.ts')).toBeTruthy();
    });
  });

  describe('health routes', () => {
    it('should generate a dependency-free liveness route', async () => {
      await applicationGenerator(tree, options);
      const route = tree.read('apps/test/app/api/health/route.ts', 'utf-8');
      expect(route).toContain("export const dynamic = 'force-dynamic';");
      expect(route).toContain("Response.json({ status: 'ok' }");
      expect(route).not.toContain('import');
    });

    it('should generate a readiness route that runs the checks from lib/config/health.ts and returns 503 on failure', async () => {
      await applicationGenerator(tree, options);
      const route = tree.read('apps/test/app/api/ready/route.ts', 'utf-8');
      expect(route).toContain("import { READINESS_TIMEOUT_MS, readinessChecks } from '../../../lib/config/health';");
      expect(route).toContain('status: ready ? 200 : 503');
      expect(route).toContain("logger.warn({ check: name, err: error }, 'Readiness check failed');");
      const config = tree.read('apps/test/lib/config/health.ts', 'utf-8');
      expect(config).toContain("import 'server-only';");
      expect(config).toContain('export const readinessChecks: Record<string, ReadinessCheck> = {};');
    });

    it('should log readiness failures with console when skipLogging is true', async () => {
      await applicationGenerator(tree, { ...options, skipLogging: true });
      const route = tree.read('apps/test/app/api/ready/route.ts', 'utf-8');
      expect(route).not.toContain('lib/config/logging');
      expect(route).toContain('console.warn(');
    });

    it('should put the routes in src/app with useSrc', async () => {
      await applicationGenerator(tree, { ...options, useSrc: true });
      expect(tree.exists('apps/test/src/app/api/health/route.ts')).toBe(true);
      expect(tree.exists('apps/test/src/app/api/ready/route.ts')).toBe(true);
    });
  });

  describe('useAuth option', () => {
    it('should not generate the auth route or feature by default', async () => {
      await applicationGenerator(tree, { name: 'test' });
      expect(tree.exists('apps/test/app/api/auth/[...nextauth]/route.ts')).toBeFalsy();
      expect(() => readProjectConfiguration(tree, 'auth')).toThrow();
    });

    it('should not require next-auth by default', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const packageJson = readJson(tree, 'package.json');
      expect(packageJson.dependencies?.['next-auth']).toBeUndefined();
    });

    it('should generate the auth route handler when useAuth is true', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const route = tree.read('apps/test/app/api/auth/[...nextauth]/route.ts', 'utf-8');
      expect(route).toContain("from '@feature/auth/server'");
    });

    it('should wrap providers with SessionProvider when useAuth is true', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const providers = tree.read('apps/test/app/providers.tsx', 'utf-8');
      expect(providers).toContain('SessionProvider');
    });

    it('should not wrap providers with SessionProvider by default', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const providers = tree.read('apps/test/app/providers.tsx', 'utf-8');
      expect(providers).not.toContain('SessionProvider');
    });

    it('should create a sibling @feature/auth library when missing', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const config = readProjectConfiguration(tree, 'auth');
      expect(config.root).toBe('features/auth');
      expect(tree.exists('features/auth/src/lib/auth/index.ts')).toBeTruthy();
    });

    it('should not recreate the auth library if one already exists', async () => {
      await applicationGenerator(tree, { name: 'first', useAuth: true });
      tree.write('features/auth/src/lib/auth/index.ts', '// customized by user');
      await applicationGenerator(tree, { name: 'second', useAuth: true });
      expect(tree.read('features/auth/src/lib/auth/index.ts', 'utf-8')).toContain('// customized by user');
    });

    it('should add next-auth dependency and auth env vars when useAuth is true', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const packageJson = readJson(tree, 'package.json');
      expect(packageJson.dependencies?.['next-auth']).toBeDefined();
      const dotenv = tree.read('apps/test/.env', 'utf-8');
      expect(dotenv).toContain('AUTH_SECRET');
      expect(dotenv).toContain('NEXTAUTH_URL');
    });

    it('should document the OAuth provider credentials in .env.example only', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const example = tree.read('apps/test/.env.example', 'utf-8');
      for (const key of ['AUTH_GITHUB_ID', 'AUTH_GITHUB_SECRET', 'AUTH_GOOGLE_ID', 'AUTH_GOOGLE_SECRET']) {
        expect(example).toMatch(new RegExp(`^${key}=$`, 'm'));
      }
      expect(tree.read('apps/test/.env', 'utf-8')).not.toContain('AUTH_GITHUB_ID');
    });
  });

  describe('environment validation', () => {
    it('should validate the environment at startup on Node.js, not during next build', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const instrumentation = tree.read('apps/test/instrumentation.ts', 'utf-8') ?? '';
      expect(instrumentation).toContain("import { PHASE_PRODUCTION_BUILD } from 'next/constants';");
      expect(instrumentation).toContain(
        "if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD) {"
      );
      expect(instrumentation).toContain("const { exitOnInvalidEnv } = await import('./lib/config/validate-env');");
      // before tracing and logging start
      expect(instrumentation.indexOf('exitOnInvalidEnv()')).toBeLessThan(instrumentation.indexOf('registerTracing()'));
    });

    it('should check env.ts\'s schema without the build-time NEXT_PUBLIC_* variables and exit on failure', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const validate = tree.read('apps/test/lib/config/validate-env.ts', 'utf-8');
      expect(validate).toContain("import { envSchema } from './env';");
      expect(validate).toContain("!key.startsWith('NEXT_PUBLIC_')");
      expect(validate).toContain('runtimeEnvSchema.safeParse(env)');
      expect(validate).toContain('process.exit(1);');
    });

    it('should validate even when logging is skipped', async () => {
      await applicationGenerator(tree, { name: 'test', skipLogging: true });
      const instrumentation = tree.read('apps/test/instrumentation.ts', 'utf-8');
      expect(instrumentation).toContain('exitOnInvalidEnv();');
      expect(instrumentation).not.toContain('registerTracing');
      expect(tree.exists('apps/test/lib/config/validate-env.ts')).toBe(true);
    });

    it('should require AUTH_SECRET in env.ts with useAuth', async () => {
      await applicationGenerator(tree, { name: 'test', useAuth: true });
      const env = tree.read('apps/test/lib/config/env.ts', 'utf-8');
      expect(env).toContain('AUTH_SECRET: z.string().min(1),');
      expect(env).toContain('export const AUTH_SECRET = process.env.AUTH_SECRET;');
      expect(env).not.toContain('NEXTAUTH_URL');
    });
  });

  describe('logging', () => {
    it('should call registerPino from @next-feature/logging/server in instrumentation.ts', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const instrumentation = tree.read('apps/test/instrumentation.ts', 'utf-8');
      expect(instrumentation).toContain("process.env.NEXT_RUNTIME === 'nodejs'");
      expect(instrumentation).toContain("import('@next-feature/logging/server')");
      expect(instrumentation).toContain('await registerPino(pinoOptions);');
    });

    it('should register tracing before pino, only when an OTLP endpoint is configured', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const instrumentation = tree.read('apps/test/instrumentation.ts', 'utf-8') ?? '';
      expect(instrumentation).toContain("const { registerTracing } = await import('./lib/config/tracing');");
      expect(instrumentation.indexOf('registerTracing()')).toBeLessThan(instrumentation.indexOf('registerPino('));
      const tracing = tree.read('apps/test/lib/config/tracing.ts', 'utf-8');
      expect(tracing).toContain("import { registerOTel } from '@vercel/otel';");
      expect(tracing).toContain("serviceName: 'test',");
      // traceparent goes to the API clients' backends (<NAME>_API_URL)
      expect(tracing).toContain('instrumentationConfig: { fetch: { propagateContextUrls: propagateContextUrls() } },');
      expect(tracing).toContain("key.endsWith('_API_URL')");
      expect(tracing).toContain('if (!isTracingConfigured()) return;');
      expect(tracing).toContain("'OTEL_EXPORTER_OTLP_ENDPOINT',");
      expect(tracing).toContain("env.OTEL_SDK_DISABLED === 'true'");
    });

    it('should add @vercel/otel with OpenTelemetry peers on @opentelemetry/api 1.9', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const { dependencies } = readJson(tree, 'package.json');
      expect(dependencies['@vercel/otel']).toBe(VERCEL_OTEL_VERSION);
      expect(dependencies['@opentelemetry/api']).toBe(OTEL_API_VERSION);
      for (const name of ['resources', 'sdk-metrics', 'sdk-trace-base', 'api-logs', 'sdk-logs', 'instrumentation']) {
        expect(dependencies[`@opentelemetry/${name}`]).toBeDefined();
      }
    });

    it('should document the OTLP variables in .env.example only', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const example = tree.read('apps/test/.env.example', 'utf-8');
      expect(example).toContain('OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318');
      expect(example).toContain('OTEL_EXPORTER_OTLP_HEADERS=');
      expect(example).toContain('OTEL_SERVICE_NAME=test');
      // tracing stays off until the endpoint is set
      expect(tree.read('apps/test/.env', 'utf-8') ?? '').not.toContain('OTEL_');
      expect(tree.read('apps/test/lib/config/env.ts', 'utf-8')).not.toContain('OTEL_');
    });

    it('should configure the app as the service in lib/config/logging.ts instead of copying registerPino', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const logging = tree.read('apps/test/lib/config/logging.ts', 'utf-8');
      expect(logging).toContain("import { createPinoOptions } from '@next-feature/logging/server'");
      expect(logging).toContain("createPinoOptions({ service: 'test' })");
      expect(logging).not.toContain('pinoHttp');
    });

    it('should not tie the log route to the beacon path env var', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const route = tree.read('apps/test/app/api/log/route.ts', 'utf-8');
      expect(route).not.toContain('NEXT_PUBLIC_LOGGING_BEACON_PATH');
      expect(route).toContain('request.nextUrl.pathname');
      expect(route).toContain("/lib/config/logging'");
    });

    it('should document the logging vars as optional overrides in .env.example only', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const example = tree.read('apps/test/.env.example', 'utf-8');
      expect(example).toContain('NEXT_PUBLIC_LOGGING_BEACON_PATH=/api/log');
      expect(example).toContain('LOGGING_SERVICE_NAME=test');
      expect(tree.read('apps/test/.env', 'utf-8') ?? '').not.toContain('LOGGING');
      expect(tree.read('apps/test/lib/config/env.ts', 'utf-8')).not.toContain('LOGGING');
    });

    it('should add @next-feature/logging as an installed dependency by default', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const packageJson = readJson(tree, 'package.json');
      expect(packageJson.dependencies?.['@next-feature/logging']).toBeDefined();
    });

    it('should raise an older installed @next-feature/logging', async () => {
      const root = readJson(tree, 'package.json');
      tree.write('package.json', JSON.stringify({ ...root, dependencies: { ...root.dependencies, '@next-feature/logging': '0.1.0' } }));
      await applicationGenerator(tree, { name: 'test' });
      expect(readJson(tree, 'package.json').dependencies['@next-feature/logging']).not.toBe('0.1.0');
    });

    it('should mark pino packages as serverExternalPackages in next.config.js by default', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const nextConfig = tree.read('apps/test/next.config.js', 'utf-8');
      expect(nextConfig).toContain("serverExternalPackages: ['pino', 'pino-http', 'pino-pretty', 'thread-stream']");
    });

    it('should skip logging wiring when skipLogging is true', async () => {
      await applicationGenerator(tree, { name: 'test', skipLogging: true });
      const instrumentation = tree.read('apps/test/instrumentation.ts', 'utf-8');
      expect(instrumentation).not.toContain('@next-feature/logging');
      expect(instrumentation).not.toContain('registerTracing');
      expect(tree.exists('apps/test/lib/config/tracing.ts')).toBe(false);
      const packageJson = readJson(tree, 'package.json');
      expect(packageJson.dependencies?.['@vercel/otel']).toBeUndefined();
      expect(packageJson.dependencies?.['@next-feature/logging']).toBeUndefined();
      const nextConfig = tree.read('apps/test/next.config.js', 'utf-8');
      expect(nextConfig).not.toContain('serverExternalPackages');
    });

    it('should render GlobalErrorHandler from @next-feature/logging in the root layout', async () => {
      await applicationGenerator(tree, { name: 'test' });
      const layout = tree.read('apps/test/app/layout.tsx', 'utf-8');
      expect(layout).toContain("import { GlobalErrorHandler } from '@next-feature/logging';");
      expect(layout).toContain('<GlobalErrorHandler />');
    });

    it('should not generate files that import @next-feature/logging when skipLogging is true', async () => {
      await applicationGenerator(tree, { name: 'test', skipLogging: true });
      expect(tree.read('apps/test/app/layout.tsx', 'utf-8')).not.toContain('GlobalErrorHandler');
      expect(tree.exists('apps/test/app/api/log/route.ts')).toBeFalsy();
      expect(tree.exists('apps/test/lib/config/logging.ts')).toBeFalsy();
      const error = tree.read('apps/test/app/error.tsx', 'utf-8');
      expect(error).not.toContain('@next-feature/logging');
      expect(error).toContain('console.error(error)');
      expect(tree.read('apps/test/.env.example', 'utf-8') ?? '').not.toContain('LOGGING');
    });
  });
});
