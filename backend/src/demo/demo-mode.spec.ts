import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DemoController } from './demo.controller';
import { DEMO_ACCOUNTS, DemoRestrictedGuard, isDemoMode } from './demo-mode';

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

  it('lets restricted endpoints run outside demo mode', () => {
    delete process.env.DEMO_MODE;
    expect(new DemoRestrictedGuard().canActivate()).toBe(true);
  });

  it('refuses restricted endpoints in demo mode with DEMO_RESTRICTED', () => {
    process.env.DEMO_MODE = 'true';
    try {
      new DemoRestrictedGuard().canActivate();
      throw new Error('expected a ForbiddenException');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'DEMO_RESTRICTED',
      });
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
