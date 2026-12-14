import { IsEmail, IsString, MaxLength } from 'class-validator';
import { PASSWORD_INPUT_MAX_LENGTH } from '../../common/validation/password';

export class LoginDto {
  @IsEmail({}, { message: 'Please enter a valid e-mail address.' })
  @MaxLength(254)
  email!: string;

  // Compared only, never stored: a generous bound keeps old long passwords working.
  @IsString()
  @MaxLength(PASSWORD_INPUT_MAX_LENGTH)
  password!: string;
}
