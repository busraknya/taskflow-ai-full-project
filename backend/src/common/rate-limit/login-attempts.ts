import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { catchError, from, map, mergeMap, Observable, throwError } from 'rxjs';
import { RATE_LIMITS } from './rate-limit.policies';
import { RateLimitService } from './rate-limit.service';
import { clientIpHash, sha256Prefix } from './rate-limit.util';

/** Redis keys for failed-login counters; null when the body has no email. */
export function loginFailureKeys(
  request: Request,
): { source: string; account: string } | null {
  const email = (request.body as { email?: unknown } | undefined)?.email;
  if (typeof email !== 'string' || email.trim() === '') return null;
  const account = sha256Prefix(email.trim().toLowerCase());
  return {
    source: `rate-limit:login-fail:${clientIpHash(request)}:${account}`,
    account: `rate-limit:login-fail-account:${account}`,
  };
}

const isInvalidCredentials = (error: unknown) =>
  error instanceof HttpException &&
  (error.getResponse() as { code?: unknown }).code === 'INVALID_CREDENTIALS';

/**
 * Records failed logins for AuthRateLimitGuard. Only wrong credentials count;
 * a successful login clears this source's counter for the account.
 */
@Injectable()
export class LoginAttemptsInterceptor implements NestInterceptor {
  constructor(private readonly rateLimit: RateLimitService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const keys = loginFailureKeys(context.switchToHttp().getRequest<Request>());
    if (!keys) return next.handle();

    return next.handle().pipe(
      // Clear before answering, so the next attempt never sees a stale count.
      mergeMap((value: unknown) =>
        from(this.rateLimit.reset(keys.source)).pipe(map(() => value)),
      ),
      catchError((error: unknown) => {
        if (!isInvalidCredentials(error)) return throwError(() => error);
        const {
          loginFailuresPerSource: source,
          loginFailuresPerAccount: account,
        } = RATE_LIMITS;
        return from(
          Promise.all([
            this.rateLimit.consume(
              keys.source,
              source.limit,
              source.windowSeconds,
            ),
            this.rateLimit.consume(
              keys.account,
              account.limit,
              account.windowSeconds,
            ),
          ]),
        ).pipe(mergeMap(() => throwError(() => error)));
      }),
    );
  }
}
