import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { WorkspaceMemberGuard } from '../workspaces/guards/workspace-member.guard';
import { ImportsService } from './imports.service';

@Controller('workspaces/:workspaceId/exports')
@UseGuards(AuthGuard('jwt'), WorkspaceMemberGuard)
export class ExportsController {
  constructor(private readonly imports: ImportsService) {}

  /**
   * CSV of the workspace's tasks, or of one project with `?projectId=`. Every
   * member can export what they can already read on the board.
   */
  @Get('tasks')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async exportTasks(
    @Param('workspaceId') workspaceId: string,
    @Query('projectId', new ParseUUIDPipe({ optional: true }))
    projectId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="taskflow-tasks-${date}.csv"`,
    );
    return this.imports.exportTasks(workspaceId, projectId);
  }
}
