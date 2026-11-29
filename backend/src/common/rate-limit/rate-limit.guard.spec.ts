import {
  ExecutionContext,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthRateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

describe('AuthRateLimitGuard', () => {
  const rateLimit = { consume: jest.fn(), peek: jest.fn() };
  const guard = new AuthRateLimitGuard(
    rateLimit as unknown as RateLimitService,
  );
  const response = {
    setHeader: jest.fn(),
  };
  const request = {
    method: 'POST',
    baseUrl: '/api/v1/auth',
    route: { path: 'login' },
    path: '/api/v1/auth/login',
    ip: '203.0.113.10',
    socket: { remoteAddress: '203.0.113.10' },
  };

  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;

  beforeEach(() => jest.clearAllMocks());

  it('allows requests and emits quota headers', async () => {
    rateLimit.consume.mockResolvedValue({
      allowed: true,
      limit: 10,
      remaining: 8,
      retryAfterSeconds: 50,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    // Login allows 30 per IP (shared office addresses); see M-7.
    expect(rateLimit.consume).toHaveBeenCalledWith(
      expect.stringMatching(/^rate-limit:auth:[a-f0-9]{32}:POST:/),
      30,
      60,
    );
    expect(response.setHeader).toHaveBeenCalledWith('X-RateLimit-Limit', '10');
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-RateLimit-Remaining',
      '8',
    );
  });

  it('keeps 10 per minute per IP for other auth routes', async () => {
    request.route.path = 'register';
    rateLimit.consume.mockResolvedValue({
      allowed: true,
      limit: 10,
      remaining: 9,
      retryAfterSeconds: 60,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(rateLimit.consume).toHaveBeenCalledWith(expect.any(String), 10, 60);
    request.route.path = 'login';
  });

  it('uses a separate higher policy for refresh requests', async () => {
    request.route.path = 'mobile/refresh';
    rateLimit.consume.mockResolvedValue({
      allowed: true,
      limit: 30,
      remaining: 29,
      retryAfterSeconds: 60,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(rateLimit.consume).toHaveBeenCalledWith(expect.any(String), 30, 60);
    request.route.path = 'login';
  });

  it('rejects requests over the limit and emits Retry-After', async () => {
    rateLimit.consume.mockResolvedValue({
      allowed: false,
      limit: 10,
      remaining: 0,
      retryAfterSeconds: 17,
    });

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '17');
  });

  // ---------- H-4: failed-login limits ----------

  const allowed = {
    allowed: true,
    limit: 10,
    remaining: 9,
    retryAfterSeconds: 60,
  };

  function loginContext(ip: string, path: string, body: unknown) {
    const req = { ...request, ip, route: { path }, body };
    return {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
  }

  const peekedKeys = () =>
    rateLimit.peek.mock.calls.map((call: unknown[]) => call[0] as string);

  it('checks failure counters for the (IP, account) pair and the account without consuming them', async () => {
    rateLimit.consume.mockResolvedValue(allowed);
    rateLimit.peek.mockResolvedValue(allowed);

    await guard.canActivate(
      loginContext('198.51.100.1', 'login', { email: 'Victim@Example.com ' }),
    );

    const [source, account] = peekedKeys();
    expect(source).toMatch(/^rate-limit:login-fail:[a-f0-9]{32}:[a-f0-9]{32}$/);
    expect(account).toMatch(/^rate-limit:login-fail-account:[a-f0-9]{32}$/);
    expect(rateLimit.peek).toHaveBeenCalledWith(source, 10);
    expect(rateLimit.peek).toHaveBeenCalledWith(account, 100);
    // The raw email never appears in a Redis key.
    expect(`${source}${account}`).not.toContain('victim');
    // Only the per-IP route limit is consumed before the credentials are checked.
    expect(rateLimit.consume).toHaveBeenCalledTimes(1);
  });

  it('gives each source its own pair counter but shares the account counter', async () => {
    rateLimit.consume.mockResolvedValue(allowed);
    rateLimit.peek.mockResolvedValue(allowed);

    await guard.canActivate(
      loginContext('198.51.100.1', 'login', { email: 'victim@example.com' }),
    );
    await guard.canActivate(
      loginContext('198.51.100.2', 'mobile/login', {
        email: 'victim@example.com',
      }),
    );

    const [source1, account1, source2, account2] = peekedKeys();
    expect(source1).not.toBe(source2);
    expect(account1).toBe(account2);
  });

  it('rejects a login while the pair has too many failures', async () => {
    rateLimit.consume.mockResolvedValue(allowed);
    rateLimit.peek.mockResolvedValueOnce({
      allowed: false,
      limit: 10,
      remaining: 0,
      retryAfterSeconds: 300,
    });

    await expect(
      guard.canActivate(
        loginContext('198.51.100.9', 'login', { email: 'victim@example.com' }),
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '300');
  });

  it('rejects a login when the account ceiling is reached', async () => {
    rateLimit.consume.mockResolvedValue(allowed);
    rateLimit.peek.mockResolvedValueOnce(allowed).mockResolvedValueOnce({
      allowed: false,
      limit: 100,
      remaining: 0,
      retryAfterSeconds: 1200,
    });

    await expect(
      guard.canActivate(
        loginContext('198.51.100.9', 'login', { email: 'victim@example.com' }),
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
  });

  it('does not check failure counters when the IP is already blocked', async () => {
    rateLimit.consume.mockResolvedValueOnce({
      allowed: false,
      limit: 10,
      remaining: 0,
      retryAfterSeconds: 30,
    });

    await expect(
      guard.canActivate(
        loginContext('198.51.100.9', 'login', { email: 'victim@example.com' }),
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    expect(rateLimit.peek).not.toHaveBeenCalled();
  });

  it('only checks failure counters on login routes with a string email', async () => {
    rateLimit.consume.mockResolvedValue(allowed);
    rateLimit.peek.mockResolvedValue(allowed);

    await guard.canActivate(
      loginContext('198.51.100.1', 'register', { email: 'a@example.com' }),
    );
    await guard.canActivate(
      loginContext('198.51.100.1', 'mobile/refresh', { refreshToken: 'x' }),
    );
    await guard.canActivate(
      loginContext('198.51.100.1', 'login', { email: { $ne: null } }),
    );
    expect(rateLimit.peek).not.toHaveBeenCalled();
  });

  it('fails closed when the failure counters cannot be read', async () => {
    rateLimit.consume.mockResolvedValue(allowed);
    rateLimit.peek.mockRejectedValue(new ServiceUnavailableException('down'));

    await expect(
      guard.canActivate(
        loginContext('198.51.100.1', 'login', { email: 'victim@example.com' }),
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('returns a consistent RATE_LIMITED error body', async () => {
    rateLimit.consume.mockResolvedValue({
      allowed: false,
      limit: 10,
      remaining: 0,
      retryAfterSeconds: 5,
    });

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { code: 'RATE_LIMITED' },
    });
  });

  it('lets refresh and logout through while the limiter is unavailable (M-1)', async () => {
    rateLimit.consume.mockRejectedValue(
      new ServiceUnavailableException('down'),
    );

    for (const path of [
      'refresh',
      'mobile/refresh',
      'mobile/logout',
      'logout',
    ]) {
      await expect(
        guard.canActivate(loginContext('198.51.100.1', path, {})),
      ).resolves.toBe(true);
    }
  });

  it('fails closed when the limiter is unavailable', async () => {
    rateLimit.consume.mockRejectedValue(
      new ServiceUnavailableException('limiter down'),
    );

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
