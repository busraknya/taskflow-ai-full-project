import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { RegisterDto } from '../../auth/dto/register.dto';
import { LoginDto } from '../../auth/dto/login.dto';
import { ConfirmPasswordResetDto } from '../../auth/dto/password-reset.dto';
import { ChangePasswordDto } from '../../users/dto/change-password.dto';
import { CreateWorkspaceDto } from '../../workspaces/dto/create-workspace.dto';
import { InviteMemberDto } from '../../workspaces/dto/invite-member.dto';
import { PASSWORD_MAX_BYTES } from './password';

// Same options as the global pipe in main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

async function errors(
  metatype: Type<unknown>,
  body: Record<string, unknown>,
): Promise<string> {
  try {
    await pipe.transform(body, { type: 'body', metatype });
    return '';
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    return JSON.stringify(error.getResponse());
  }
}

// 70 ASCII bytes + "1" + one more byte = 72 bytes; "ğ" is 2 bytes in UTF-8.
const atLimit = 'a'.repeat(PASSWORD_MAX_BYTES - 1) + '1';
const overLimit = atLimit + 'b';
const overLimitByBytes = 'ğ'.repeat(36) + '1'; // 37 characters, 73 bytes

describe('new password rules', () => {
  const register = (password: string) =>
    errors(RegisterDto, {
      email: 'a@example.test',
      fullName: 'Ann',
      password,
    });

  it('accepts 72 bytes and refuses 73, counting bytes not characters', async () => {
    expect(await register(atLimit)).toBe('');
    expect(await register(overLimit)).toContain('too long');
    expect(overLimitByBytes.length).toBeLessThan(PASSWORD_MAX_BYTES);
    expect(await register(overLimitByBytes)).toContain('too long');
  });

  it('keeps the minimum length and the digit rule', async () => {
    expect(await register('short1')).toContain('at least 8');
    expect(await register('nodigitshere')).toContain('digit');
  });

  it('applies the same rules to password reset and password change', async () => {
    expect(
      await errors(ConfirmPasswordResetDto, {
        token: 't',
        newPassword: overLimit,
      }),
    ).toContain('too long');
    expect(
      await errors(ChangePasswordDto, {
        currentPassword: 'whatever1',
        newPassword: overLimit,
      }),
    ).toContain('too long');
  });

  it('still lets an older, longer password sign in', async () => {
    expect(
      await errors(LoginDto, { email: 'a@example.test', password: overLimit }),
    ).toBe('');
    expect(
      await errors(LoginDto, {
        email: 'a@example.test',
        password: 'x'.repeat(257),
      }),
    ).not.toBe('');
  });
});

describe('other input limits', () => {
  it('limits names and addresses', async () => {
    expect(
      await errors(RegisterDto, {
        email: 'a@example.test',
        fullName: 'x'.repeat(101),
        password: 'Password1',
      }),
    ).toContain('fullName');
    expect(
      await errors(RegisterDto, {
        email: 'a@example.test',
        fullName: '',
        password: 'Password1',
      }),
    ).toContain('name');
    expect(
      await errors(InviteMemberDto, {
        email: `${'x'.repeat(250)}@example.test`,
        role: 'MEMBER',
      }),
    ).toContain('email');
    expect(
      await errors(CreateWorkspaceDto, { name: 'x'.repeat(101), slug: 'team' }),
    ).toContain('name');
    expect(
      await errors(CreateWorkspaceDto, { name: 'Team', slug: 'a'.repeat(61) }),
    ).toContain('slug');
    expect(
      await errors(CreateWorkspaceDto, { name: 'Team', slug: 'team' }),
    ).toBe('');
  });
});
