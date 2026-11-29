import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PROJECT_NAME_MAX_LENGTH } from './create-project.dto';

export class UpdateProjectDto {
  @IsString()
  @IsOptional()
  @MinLength(2, { message: 'Project name must be at least 2 characters long.' })
  @MaxLength(PROJECT_NAME_MAX_LENGTH)
  name?: string;

  @IsString()
  @IsOptional()
  @MaxLength(2000)
  description?: string;
}
