import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateProfileDto {
  @IsString()
  @MinLength(1, { message: 'Your name cannot be empty.' })
  @MaxLength(100)
  fullName!: string;
}
