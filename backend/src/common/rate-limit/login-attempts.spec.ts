import {
  CallHandler,
  ExecutionContext,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { LoginAttemptsInterceptor } from './login-attempts';
import { RateLimitService } from './rate-limit.service';

describe('LoginAttemptsInterceptor', () => {
  const rateLimit = { consume: jest.fn(), reset: jest.fn() };
  const interceptor = new LoginAttemptsInterceptor(
    rateLimit as unknown as RateLimitService,
  );
  const context = (body: unknown) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ ip: '198.51.100.7', body }),
      }),
    }) as unknown as ExecutionContext;
  const handler = (
    result: () => ReturnType<CallHandler['handle']>,
  ): CallHandler => ({ handle: result });

  beforeEach(() => {
    jest.clearAllMocks();
    rateLimit.consume.mockResolvedValue({ allowed: true });
    rateLimit.reset.mockResolvedValue(undefined);
  });

  it('records a failure for the pair and the account on wrong credentials', async () => {
    const error = new UnauthorizedException({
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    });
    await expect(
      lastValueFrom(
        interceptor.intercept(
          context({ email: 'Victim@Example.com' }),
          handler(() => throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);

    const keys = rateLimit.consume.mock.calls.map(
      (call: unknown[]) => call[0] as string,
    );
    expect(keys).toEqual([
      expect.stringMatching(/^rate-limit:login-fail:/),
      expect.stringMatching(/^rate-limit:login-fail-account:/),
    ]);
    expect(rateLimit.consume).toHaveBeenCalledWith(keys[0], 10, 900);
    expect(rateLimit.consume).toHaveBeenCalledWith(keys[1], 100, 3600);
  });

  it('does not count other errors', async () => {
    const error = new NotFoundException();
    await expect(
      lastValueFrom(
        interceptor.intercept(
          context({ email: 'a@example.com' }),
          handler(() => throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  it('clears the pair counter after a successful login', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(
          context({ email: 'a@example.com' }),
          handler(() => of({ ok: true })),
        ),
      ),
    ).resolves.toEqual({ ok: true });
    expect(rateLimit.reset).toHaveBeenCalledWith(
      expect.stringMatching(/^rate-limit:login-fail:/),
    );
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  it('passes requests without an email straight through', async () => {
    await lastValueFrom(
      interceptor.intercept(
        context({}),
        handler(() => of(1)),
      ),
    );
    expect(rateLimit.reset).not.toHaveBeenCalled();
  });
});
