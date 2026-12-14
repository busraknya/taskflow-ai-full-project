import { IsEmail, IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from '../../common/validation/password';

export class RequestPasswordResetDto {
  @IsEmail({}, { message: 'Please enter a valid e-mail address.' })
  @MaxLength(254)
  email!: string;
}

export class ConfirmPasswordResetDto {
  @IsString()
  @MaxLength(128)
  token!: string;

  @IsNewPassword()
  newPassword!: string;
}
