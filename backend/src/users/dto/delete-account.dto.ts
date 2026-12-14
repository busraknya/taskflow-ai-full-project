import { IsString, MaxLength } from 'class-validator';
import { PASSWORD_INPUT_MAX_LENGTH } from '../../common/validation/password';

export class DeleteAccountDto {
  /** The current password, to confirm. */
  @IsString()
  @MaxLength(PASSWORD_INPUT_MAX_LENGTH)
  password!: string;
}
