import {
  BadRequestException,
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import type { WorkspaceMemberRequest } from '../common/types/authenticated-request';
import { WorkspaceMemberGuard } from '../workspaces/guards/workspace-member.guard';
import { ImportsService } from './imports.service';

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;

@Controller('workspaces/:workspaceId/imports')
@UseGuards(AuthGuard('jwt'), WorkspaceMemberGuard)
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  /** multipart/form-data: `file` (CSV) and `projectId`; `?dryRun=true` previews. */
  @Post('tasks')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: IMPORT_MAX_BYTES, files: 1 },
    }),
  )
  async importTasks(
    @Param('workspaceId') workspaceId: string,
    @Body('projectId', new ParseUUIDPipe()) projectId: string,
    @Query('dryRun') dryRun: string | undefined,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Req() req: WorkspaceMemberRequest,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'IMPORT_FILE_INVALID',
        message: 'Choose a CSV file to import.',
      });
    }
    const csv = file.buffer.toString('utf8');
    if (csv.includes('\u0000')) {
      throw new BadRequestException({
        code: 'IMPORT_FILE_INVALID',
        message: 'The file is not a text CSV file.',
      });
    }
    return this.imports.importTasks({
      workspaceId,
      userId: req.user.id,
      role: req.membership.role,
      projectId,
      csv,
      dryRun: dryRun === 'true',
    });
  }
}
