/**
 * Public demo mode (`DEMO_MODE=true`), meant only for a live demo server.
 * Everything about it lives in this folder; with DEMO_MODE unset it does
 * nothing, and a normal installation needs no change.
 *
 * Visitors share the fixed accounts below, whose password is shown on the
 * sign-in page. The routes in DEMO_RESTRICTED_ROUTES would lock other
 * visitors out or break the shared demo for everyone, so they are refused;
 * everything else works normally. The data is rebuilt with
 * `npm run demo:reset -- --yes` (run nightly from cron on the server).
 */
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

export const isDemoMode = () => process.env.DEMO_MODE?.trim() === 'true';

/**
 * Public on purpose: the sign-in page uses it for the one-click buttons. It is
 * not a common password, so browsers do not warn visitors that it appeared in
 * a data breach.
 */
export const DEMO_PASSWORD = 'Sample-Team-Tour-26';

/** `.test` is reserved and never routable, so no email can reach these. */
export const DEMO_ACCOUNTS = [
  { role: 'OWNER', email: 'owner@demo.test', fullName: 'Olivia Owner' },
  { role: 'MEMBER', email: 'member@demo.test', fullName: 'Marco Member' },
  { role: 'VIEWER', email: 'viewer@demo.test', fullName: 'Vera Viewer' },
] as const;

/** "METHOD route" as declared in the controllers, without the /api/v1 prefix. */
export const DEMO_RESTRICTED_ROUTES: ReadonlySet<string> = new Set([
  'POST /auth/password-reset/request',
  'POST /auth/password-reset/confirm',
  'PATCH /users/me',
  'PATCH /users/me/password',
  'PATCH /workspaces/:workspaceId',
  'PATCH /workspaces/:workspaceId/members/:membershipId',
  'DELETE /workspaces/:workspaceId/members/:membershipId',
  'POST /workspaces/:workspaceId/members/:membershipId/transfer-ownership',
  'POST /workspaces/:workspaceId/leave',
  'DELETE /workspaces/:workspaceId',
  'DELETE /users/me',
  'DELETE /workspaces/:workspaceId/projects/:projectId',
  'PATCH /workspaces/:workspaceId/risk-model',
  'POST /workspaces/:workspaceId/risk-model/train',
  'POST /workspaces/:workspaceId/risk-model/rollback',
]);

/** Global guard: refuses DEMO_RESTRICTED_ROUTES while demo mode is on. */
@Injectable()
export class DemoRestrictedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!isDemoMode() || context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    const path = String((req.route as { path?: string } | undefined)?.path);
    const route = `${req.method} ${path.replace(/^\/api\/v1(?=\/)/, '')}`;
    if (DEMO_RESTRICTED_ROUTES.has(route)) {
      throw new ForbiddenException({
        code: 'DEMO_RESTRICTED',
        message: 'This action is turned off in the live demo.',
      });
    }
    return true;
  }
}
