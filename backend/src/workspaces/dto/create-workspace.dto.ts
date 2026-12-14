import {
  IsOptional,
  IsString,
  IsTimeZone,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { WORKSPACE_NAME_MAX_LENGTH } from './update-workspace-settings.dto';

export const WORKSPACE_SLUG_MAX_LENGTH = 60;

export class CreateWorkspaceDto {
  @IsString()
  @MinLength(2, {
    message: 'The workspace name must be at least 2 characters long.',
  })
  @MaxLength(WORKSPACE_NAME_MAX_LENGTH)
  name!: string;

  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message:
      'The slug can only contain lowercase letters, numbers, and hyphens (-).',
  })
  @MaxLength(WORKSPACE_SLUG_MAX_LENGTH)
  slug!: string;

  /** IANA time zone; defaults to UTC. */
  @IsTimeZone()
  @IsOptional()
  timezone?: string;
}
