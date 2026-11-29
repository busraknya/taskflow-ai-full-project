import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RequestPasswordResetDto {
  @IsEmail({}, { message: 'Please enter a valid e-mail address.' })
  @MaxLength(254)
  email!: string;
}

export class ConfirmPasswordResetDto {
  @IsString()
  @MaxLength(128)
  token!: string;

  @IsString()
  @MinLength(8, { message: 'The password must be at least 8 characters long.' })
  @MaxLength(128)
  @Matches(/\d/, { message: 'The password must contain at least one digit.' })
  newPassword!: string;
}
