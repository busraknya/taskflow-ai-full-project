/**
 * Most E2E suites create accounts freely through POST /auth/register. They run
 * with open sign-up; suites that test REGISTRATION_MODE=invite set it
 * themselves (see workspace-invitations.e2e-spec.ts).
 */
process.env.REGISTRATION_MODE ??= 'open';
