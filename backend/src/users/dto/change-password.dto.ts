import { IsString, MaxLength } from 'class-validator';
import {
  IsNewPassword,
  PASSWORD_INPUT_MAX_LENGTH,
} from '../../common/validation/password';

export class ChangePasswordDto {
  @IsString()
  @MaxLength(PASSWORD_INPUT_MAX_LENGTH)
  currentPassword!: string;

  @IsNewPassword()
  newPassword!: string;
}
