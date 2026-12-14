import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsNewPassword } from '../../common/validation/password';

export class RegisterDto {
  @IsEmail({}, { message: 'Please enter a valid e-mail address.' })
  @MaxLength(254)
  email!: string;

  @IsNewPassword()
  password!: string;

  @IsString()
  @MinLength(1, { message: 'Please enter your name.' })
  @MaxLength(100)
  fullName!: string;

  /** From an invitation link; lets invited people sign up when REGISTRATION_MODE=invite. */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  invitationToken?: string;

  /** SETUP_CODE from the server's .env; only needed for the first account (invite mode). */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  setupCode?: string;
}
