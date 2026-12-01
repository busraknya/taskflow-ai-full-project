import {
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DemoController } from './demo.controller';
import {
  DEMO_ACCOUNTS,
  DEMO_RESTRICTED_ROUTES,
  DemoRestrictedGuard,
  isDemoMode,
} from './demo-mode';

describe('demo mode', () => {
  const original = process.env.DEMO_MODE;
  afterEach(() => {
    if (original === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = original;
  });

  it('is off unless DEMO_MODE is exactly "true"', () => {
    for (const value of [undefined, '', 'false', '1', 'yes', 'TRUE']) {
      if (value === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = value;
      expect(isDemoMode()).toBe(false);
    }
    process.env.DEMO_MODE = ' true ';
    expect(isDemoMode()).toBe(true);
  });

  const context = (method: string, path: string) =>
    ({
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({ method, route: { path } }),
      }),
    }) as unknown as ExecutionContext;
  const guard = new DemoRestrictedGuard();
  const PASSWORD = '/api/v1/users/me/password';

  it('lets every request through outside demo mode', () => {
    delete process.env.DEMO_MODE;
    expect(guard.canActivate(context('PATCH', PASSWORD))).toBe(true);
  });

  it('refuses restricted routes in demo mode with DEMO_RESTRICTED', () => {
    process.env.DEMO_MODE = 'true';
    try {
      guard.canActivate(context('PATCH', PASSWORD));
      throw new Error('expected a ForbiddenException');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'DEMO_RESTRICTED',
      });
    }
  });

  it('matches method and route exactly in demo mode', () => {
    process.env.DEMO_MODE = 'true';
    // Same path, other method; reads; similar but different routes.
    expect(guard.canActivate(context('GET', '/api/v1/users/me'))).toBe(true);
    expect(
      guard.canActivate(
        context('POST', '/api/v1/workspaces/:workspaceId/tasks'),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        context('PATCH', '/api/v1/workspaces/:workspaceId/projects/:projectId'),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        context(
          'DELETE',
          '/api/v1/workspaces/:workspaceId/projects/:projectId',
        ),
      ),
    ).toThrow(ForbiddenException);
  });

  it('lists every restricted route as "METHOD /path"', () => {
    for (const route of DEMO_RESTRICTED_ROUTES) {
      expect(route).toMatch(/^(POST|PATCH|PUT|DELETE) \/[a-z]/);
    }
  });

  it('hides the demo accounts outside demo mode', () => {
    delete process.env.DEMO_MODE;
    expect(() => new DemoController().info()).toThrow(NotFoundException);
  });

  it('lists the demo accounts in demo mode', () => {
    process.env.DEMO_MODE = 'true';
    const { accounts } = new DemoController().info();
    expect(accounts.map((a) => a.role)).toEqual(['OWNER', 'MEMBER', 'VIEWER']);
    for (const account of accounts) {
      // Reserved TLD: no real mailbox can ever receive mail for these.
      expect(account.email.endsWith('.test')).toBe(true);
      expect(account.password.length).toBeGreaterThanOrEqual(8);
    }
    expect(accounts).toHaveLength(DEMO_ACCOUNTS.length);
  });
});
