import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { hashToken } from '../workspaces/invitations.service';
import {
  assertRegistrationAllowed,
  registrationMode,
  registrationStatus,
} from './registration';

const HOUR = 60 * 60 * 1000;

function fakeTx(
  users: number,
  invitation: Record<string, unknown> | null = null,
) {
  const count = jest.fn().mockResolvedValue(users);
  const findUnique = jest.fn().mockResolvedValue(invitation);
  const executeRaw = jest.fn().mockResolvedValue(1);
  const tx = {
    user: { count },
    workspaceInvitation: { findUnique },
    $executeRaw: executeRaw,
  } as unknown as Prisma.TransactionClient;
  return Object.assign(tx, { mocks: { count, findUnique, executeRaw } });
}

const pending = (overrides: Record<string, unknown> = {}) => ({
  email: 'ann@example.test',
  acceptedAt: null,
  revokedAt: null,
  expiresAt: new Date(Date.now() + HOUR),
  workspace: { deletedAt: null },
  ...overrides,
});

describe('registration mode', () => {
  const original = process.env.REGISTRATION_MODE;
  afterEach(() => {
    if (original === undefined) delete process.env.REGISTRATION_MODE;
    else process.env.REGISTRATION_MODE = original;
  });

  it('defaults to invite and rejects unknown values', () => {
    delete process.env.REGISTRATION_MODE;
    expect(registrationMode()).toBe('invite');
    process.env.REGISTRATION_MODE = '';
    expect(registrationMode()).toBe('invite');
    process.env.REGISTRATION_MODE = ' Open ';
    expect(registrationMode()).toBe('open');
    process.env.REGISTRATION_MODE = 'closed';
    expect(() => registrationMode()).toThrow('REGISTRATION_MODE');
  });

  it('open mode allows anyone without touching the database', async () => {
    process.env.REGISTRATION_MODE = 'open';
    const tx = fakeTx(5);
    await expect(
      assertRegistrationAllowed(tx, 'x@example.test'),
    ).resolves.toBeUndefined();
    expect(tx.mocks.count).not.toHaveBeenCalled();
  });

  describe('invite mode', () => {
    beforeEach(() => {
      process.env.REGISTRATION_MODE = 'invite';
    });

    it('lets the first account register on an empty server, under the lock', async () => {
      const tx = fakeTx(0);
      await expect(
        assertRegistrationAllowed(tx, 'owner@example.test'),
      ).resolves.toBeUndefined();
      expect(tx.mocks.executeRaw).toHaveBeenCalled();
    });

    it('refuses strangers once an account exists', async () => {
      await expect(
        assertRegistrationAllowed(fakeTx(1), 'x@example.test'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('accepts a pending invitation for the same address, ignoring case', async () => {
      const tx = fakeTx(3, pending());
      await expect(
        assertRegistrationAllowed(tx, ' Ann@Example.test', 'tok'),
      ).resolves.toBeUndefined();
      expect(tx.mocks.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: hashToken('tok') } }),
      );
    });

    it.each([
      ['another address', pending({ email: 'bob@example.test' })],
      ['an accepted invitation', pending({ acceptedAt: new Date() })],
      ['a revoked invitation', pending({ revokedAt: new Date() })],
      [
        'an expired invitation',
        pending({ expiresAt: new Date(Date.now() - 1) }),
      ],
      [
        'a deleted workspace',
        pending({ workspace: { deletedAt: new Date() } }),
      ],
      ['an unknown token', null],
    ])('refuses %s', async (_label, invitation) => {
      await expect(
        assertRegistrationAllowed(
          fakeTx(3, invitation),
          'ann@example.test',
          'tok',
        ),
      ).rejects.toMatchObject({ response: { code: 'REGISTRATION_CLOSED' } });
    });

    it('tells clients whether the sign-up form is available', async () => {
      await expect(registrationStatus(fakeTx(0))).resolves.toEqual({
        mode: 'invite',
        open: true,
      });
      await expect(registrationStatus(fakeTx(2))).resolves.toEqual({
        mode: 'invite',
        open: false,
      });
    });
  });
});
