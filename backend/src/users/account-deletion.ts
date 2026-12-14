import { ConflictException } from '@nestjs/common';
import { MembershipStatus, WorkspaceRole } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import { unassignOpenTasks } from '../workspaces/membership-cleanup';

/** Name shown for the comments of a deleted account. */
export const DELETED_USER_NAME = 'Deleted user';

/**
 * Deletes an account (GDPR "right to erasure"): the person leaves every
 * workspace (their open tasks become unassigned), all sessions end, and the
 * name and email address are replaced, so no personal data is left. The row
 * stays, anonymised, so comments keep a valid author ("Deleted user").
 *
 * Refused while the person is the only owner of a workspace: they must
 * transfer ownership or delete that workspace first, or the team would be
 * left without an owner.
 */
export async function deleteAccount(
  prisma: PrismaService,
  userId: string,
): Promise<void> {
  const owned = await prisma.workspaceMembership.findMany({
    where: {
      userId,
      role: WorkspaceRole.OWNER,
      status: MembershipStatus.ACTIVE,
      workspace: { deletedAt: null },
    },
    select: { workspaceId: true, workspace: { select: { name: true } } },
  });
  const soleOwnerOf: string[] = [];
  for (const membership of owned) {
    const owners = await prisma.workspaceMembership.count({
      where: {
        workspaceId: membership.workspaceId,
        role: WorkspaceRole.OWNER,
        status: MembershipStatus.ACTIVE,
      },
    });
    if (owners <= 1) soleOwnerOf.push(membership.workspace.name);
  }
  if (soleOwnerOf.length > 0) {
    throw new ConflictException({
      code: 'SOLE_OWNER',
      message: `You are the only owner of ${soleOwnerOf.join(', ')}. Transfer ownership or delete ${soleOwnerOf.length === 1 ? 'that workspace' : 'those workspaces'} first.`,
      details: { workspaces: soleOwnerOf },
    });
  }

  await prisma.$transaction(
    async (tx) => {
      const memberships = await tx.workspaceMembership.findMany({
        where: { userId },
        select: { id: true, workspaceId: true },
      });
      for (const membership of memberships) {
        await unassignOpenTasks(tx, membership.workspaceId, userId, userId);
      }
      await tx.workspaceMembership.deleteMany({ where: { userId } });
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      const now = new Date();
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `deleted-${userId}@deleted.invalid`,
          fullName: DELETED_USER_NAME,
          avatarUrl: null,
          // Not a valid bcrypt hash, so no password can ever match.
          passwordHash: `deleted:${randomBytes(16).toString('hex')}`,
          deletedAt: now,
          // Access tokens issued before this instant stop working at once.
          passwordChangedAt: now,
        },
      });
    },
    { timeout: 60_000 },
  );
}
