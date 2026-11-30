/**
 * Public demo mode (`DEMO_MODE=true`), meant only for a live demo server.
 *
 * Visitors share the fixed accounts below, whose password is shown on the
 * sign-in page. Actions that would lock other visitors out or break the shared
 * demo for everyone are refused; everything else works normally. The data is
 * rebuilt with `npm run demo:reset` (run nightly from cron on the server).
 * Off by default: a normal installation never has these accounts.
 */
import {
  CanActivate,
  ForbiddenException,
  Injectable,
  UseGuards,
} from '@nestjs/common';

export const isDemoMode = () => process.env.DEMO_MODE?.trim() === 'true';

/** Public on purpose: the sign-in page lists it next to the accounts. */
export const DEMO_PASSWORD = 'demo1234';

/** `.test` is reserved and never routable, so no email can reach these. */
export const DEMO_ACCOUNTS = [
  { role: 'OWNER', email: 'owner@demo.test', fullName: 'Olivia Owner' },
  { role: 'MEMBER', email: 'member@demo.test', fullName: 'Marco Member' },
  { role: 'VIEWER', email: 'viewer@demo.test', fullName: 'Vera Viewer' },
] as const;

@Injectable()
export class DemoRestrictedGuard implements CanActivate {
  canActivate(): boolean {
    if (isDemoMode()) {
      throw new ForbiddenException({
        code: 'DEMO_RESTRICTED',
        message: 'This action is turned off in the live demo.',
      });
    }
    return true;
  }
}

/** Refuses the endpoint while demo mode is on. */
export const DemoRestricted = () => UseGuards(DemoRestrictedGuard);
