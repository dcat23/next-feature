import type { InternalAxiosRequestConfig, Method } from 'axios';

/**
 * Logger used by ApiClient for retries and hook errors. pino loggers fit
 * as-is (`logger.child({ module: 'api' })`); defaults to the console.
 */
export interface ApiClientLogger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

/**
 * Configuration options for the API client
 *
 * [api-client-config]
 * next-feature@0.1.1-beta.5
 * January 11th 2026, 9:00:22 pm
 */
export interface ApiClientConfig {
  baseURL?: string;
  timeout?: number;
  enableRefreshToken?: boolean;
  maxRetries?: number;
  /** Base delay (ms) for exponential backoff between retries */
  retryDelay?: number;
  /**
   * Methods retried on network errors, 5xx (except 501) and 429. Defaults to
   * the idempotent ones (GET, HEAD, OPTIONS, PUT, DELETE): retrying POST or
   * PATCH can repeat side effects. A `Retry-After` header is honoured.
   */
  retryMethods?: Method[];
  /** Sent as the User-Agent header, e.g. `orders/1.2.0` */
  userAgent?: string;
  /** Default headers sent with every request */
  headers?: Record<string, string>;
  /** Defaults to the console */
  logger?: ApiClientLogger;
  /**
   * Record an OpenTelemetry client span for each request and send its trace
   * context to the backend (W3C `traceparent`). Default: false. Generated
   * apps don't need it: `@vercel/otel` (lib/config/tracing.ts) already traces
   * outgoing http/fetch requests, including axios', and propagates the
   * context to the `*_API_URL` backends. Enable it with an SDK that has no
   * HTTP instrumentation; it's a no-op without a registered tracer provider.
   */
  tracing?: boolean;
  /**
   * Paths that should skip the refresh token logic on 401.
   * Useful for login/register endpoints that expect 401 as a valid response.
   */
  skipRefreshPaths?: RegExp[];
  onAuthenticated?: (
    config: InternalAxiosRequestConfig,
  ) => void | Promise<void>;
  onUnauthorized?: () => void | Promise<void>;
  onRefreshTokenExpired?: () => void | Promise<void>;
  onRefreshToken?: (
    originalRequest: InternalAxiosRequestConfig,
  ) => string | Promise<string>;
}
