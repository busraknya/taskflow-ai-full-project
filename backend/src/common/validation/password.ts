import { applyDecorators } from '@nestjs/common';
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateBy,
} from 'class-validator';

/**
 * bcrypt uses only the first 72 bytes of a password and silently ignores the
 * rest, so two long passwords with the same start would be equal. New
 * passwords are therefore limited to 72 bytes (UTF-8): fewer characters when
 * they include letters such as "ğ" or emoji.
 */
export const PASSWORD_MAX_BYTES = 72;

/** Upper bound for any password field that is only compared (sign-in, current password). */
export const PASSWORD_INPUT_MAX_LENGTH = 256;

/** Rules for a password someone sets: 8+ characters, a digit, at most 72 bytes. */
export function IsNewPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MinLength(8, {
      message: 'The password must be at least 8 characters long.',
    }),
    Matches(/\d/, { message: 'The password must contain at least one digit.' }),
    MaxLength(PASSWORD_INPUT_MAX_LENGTH),
    ValidateBy({
      name: 'maxPasswordBytes',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_BYTES,
        defaultMessage: () =>
          `The password is too long: at most ${PASSWORD_MAX_BYTES} bytes (about ${PASSWORD_MAX_BYTES} letters without accents).`,
      },
    }),
  );
}
