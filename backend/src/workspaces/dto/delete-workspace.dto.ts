import { IsString, MaxLength } from 'class-validator';
import { WORKSPACE_NAME_MAX_LENGTH } from './update-workspace-settings.dto';

export class DeleteWorkspaceDto {
  /** The workspace name, typed by the owner to confirm. */
  @IsString()
  @MaxLength(WORKSPACE_NAME_MAX_LENGTH)
  confirmName!: string;
}
