import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @IsEmail({}, { message: 'Please enter a valid e-mail address.' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'The password must be at least 8 characters long.' })
  @Matches(/\d/, { message: 'The password must contain at least one digit.' })
  password!: string;

  @IsString()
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
