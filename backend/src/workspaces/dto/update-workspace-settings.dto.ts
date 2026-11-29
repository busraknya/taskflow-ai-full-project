import {
  IsOptional,
  IsString,
  IsTimeZone,
  MaxLength,
  MinLength,
} from 'class-validator';

export const WORKSPACE_NAME_MAX_LENGTH = 100;

export class UpdateWorkspaceSettingsDto {
  @IsString()
  @IsOptional()
  @MinLength(2, {
    message: 'The workspace name must be at least 2 characters long.',
  })
  @MaxLength(WORKSPACE_NAME_MAX_LENGTH)
  name?: string;

  /** IANA time zone; date-only due dates end at midnight in this zone. */
  @IsTimeZone()
  @IsOptional()
  timezone?: string;
}
