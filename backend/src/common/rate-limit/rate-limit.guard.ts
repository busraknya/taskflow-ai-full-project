import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { loginFailureKeys } from './login-attempts';
import { RATE_LIMITS } from './rate-limit.policies';
import { RateLimitService } from './rate-limit.service';
import {
  clientIpHash,
  ThrottledWarning,
  throwTooManyRequests,
} from './rate-limit.util';

type AuthRatePolicy = {
  limit: number;
  windowSeconds: number;
};

const DEFAULT_POLICY: AuthRatePolicy = { limit: 10, windowSeconds: 60 };
const REFRESH_POLICY: AuthRatePolicy = { limit: 30, windowSeconds: 60 };
/**
 * Login per IP is looser than other auth routes: offices behind one NAT
 * address share it (go_live M-7). Guessing is bounded by the failed-login
 * limits per (IP, account) and per account below.
 */
const LOGIN_POLICY: AuthRatePolicy = { limit: 30, windowSeconds: 60 };

/**
 * Refresh and logout keep working while Redis is down (go_live M-1): their
 * 256-bit tokens cannot be guessed, and people must always be able to keep
 * or end a session. Credential routes (login, register, resets) fail closed.
 */
const FAIL_OPEN_ROUTE_SUFFIXES = ['refresh', 'logout'];

const AUTH_LIMIT_MESSAGE =
  'Too many authentication attempts. Please try again later.';

/**
 * Rate limiting for authentication and other abuse-sensitive endpoints.
 * All checks fail closed: RateLimitService throws 503 if Redis is down.
 *
 * - Per client IP and route (unchanged policy: 10/min, refresh 30/min).
 * - Login routes (web and mobile) are also refused while too many *failed*
 *   logins were recorded for this (IP, account) pair or, with a much higher
 *   ceiling, for the account from all sources. Failures are recorded by
 *   LoginAttemptsInterceptor after the credentials were checked, so an
 *   attacker elsewhere cannot lock out the real user with a few attempts.
 */
@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly outage = new ThrottledWarning(
    new Logger(AuthRateLimitGuard.name),
  );

  constructor(private readonly rateLimit: RateLimitService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const route = request.route as unknown as { path?: string } | undefined;
    const routePath = route?.path;
    const policy = routePath?.endsWith('refresh')
      ? REFRESH_POLICY
      : routePath?.endsWith('login')
        ? LOGIN_POLICY
        : DEFAULT_POLICY;

    // Express resolves request.ip using TRUST_PROXY_HOPS configured at bootstrap.
    const routeKey = `${request.method}:${request.baseUrl}:${String(
      routePath || request.path,
    )}`;
    const key = `rate-limit:auth:${clientIpHash(request)}:${routeKey}`;

    const failOpen = FAIL_OPEN_ROUTE_SUFFIXES.some((suffix) =>
      routePath?.endsWith(suffix),
    );
    let result;
    try {
      result = await this.rateLimit.consume(
        key,
        policy.limit,
        policy.windowSeconds,
      );
    } catch (error) {
      if (!failOpen || !(error instanceof ServiceUnavailableException)) {
        throw error;
      }
      this.outage.log(
        'Rate limiter unavailable; allowing refresh/logout without a limit.',
      );
      return true;
    }

    response.setHeader('X-RateLimit-Limit', String(result.limit));
    response.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      throwTooManyRequests(response, result, AUTH_LIMIT_MESSAGE);
    }

    if (routePath?.endsWith('login')) {
      await this.enforceLoginFailures(request, response);
    }

    return true;
  }

  private async enforceLoginFailures(
    request: Request,
    response: Response,
  ): Promise<void> {
    const keys = loginFailureKeys(request);
    // Invalid bodies are rejected by validation; there is no account to check.
    if (!keys) return;

    for (const [key, { limit }] of [
      [keys.source, RATE_LIMITS.loginFailuresPerSource],
      [keys.account, RATE_LIMITS.loginFailuresPerAccount],
    ] as const) {
      const result = await this.rateLimit.peek(key, limit);
      if (!result.allowed) {
        throwTooManyRequests(response, result, AUTH_LIMIT_MESSAGE);
      }
    }
  }
}
