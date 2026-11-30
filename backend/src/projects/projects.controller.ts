import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
} from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import type { WorkspaceMemberRequest } from '../common/types/authenticated-request';
import { AuthGuard } from '@nestjs/passport';
import { WorkspaceMemberGuard } from '../workspaces/guards/workspace-member.guard';
import { DemoRestricted } from '../demo/demo-mode';

@Controller('workspaces/:workspaceId/projects')
@UseGuards(AuthGuard('jwt'), WorkspaceMemberGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceMemberRequest,
    @Body() dto: CreateProjectDto,
  ) {
    return this.projectsService.create(workspaceId, req.user.id, dto);
  }

  @Get()
  async findAll(@Param('workspaceId') workspaceId: string) {
    return this.projectsService.findAllInWorkspace(workspaceId);
  }

  @Patch(':projectId')
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Req() req: WorkspaceMemberRequest,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(
      workspaceId,
      req.user.id,
      projectId,
      dto,
    );
  }

  @Delete(':projectId')
  @DemoRestricted()
  async remove(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Req() req: WorkspaceMemberRequest,
  ) {
    return this.projectsService.remove(workspaceId, req.user.id, projectId);
  }
}
