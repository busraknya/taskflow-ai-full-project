import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Injectable()
export class ProjectsService {
  constructor(private prisma: PrismaService) {}

  async create(workspaceId: string, userId: string, dto: CreateProjectDto) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });

    if (
      !membership ||
      (membership.role !== 'OWNER' && membership.role !== 'ADMIN')
    ) {
      throw new ForbiddenException(
        'You do not have permission to create projects in this workspace.',
      );
    }

    return this.prisma.project.create({
      data: {
        workspaceId,
        name: dto.name,
        description: dto.description,
      },
    });
  }

  async findAllInWorkspace(workspaceId: string) {
    return this.prisma.project.findMany({
      where: {
        workspaceId,
        deletedAt: null,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async update(
    workspaceId: string,
    userId: string,
    projectId: string,
    dto: UpdateProjectDto,
  ) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (
      !membership ||
      (membership.role !== 'OWNER' && membership.role !== 'ADMIN')
    ) {
      throw new ForbiddenException(
        'You do not have permission to change this project.',
      );
    }
    const result = await this.prisma.project.updateMany({
      where: { id: projectId, workspaceId, deletedAt: null },
      data: { name: dto.name?.trim(), description: dto.description },
    });
    if (result.count !== 1) throw new NotFoundException('Project not found.');
    return this.prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  }

  async remove(workspaceId: string, userId: string, projectId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });

    if (
      !membership ||
      (membership.role !== 'OWNER' && membership.role !== 'ADMIN')
    ) {
      throw new ForbiddenException(
        'You do not have permission to delete this project.',
      );
    }

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, workspaceId, deletedAt: null },
    });

    if (!project) {
      throw new NotFoundException('Project not found.');
    }

    // The project's tasks go with it: otherwise they stay reachable by id and
    // in workspace-wide task lists although their board is gone.
    const deletedAt = new Date();
    const [deleted] = await this.prisma.$transaction([
      this.prisma.project.update({
        where: { id: projectId },
        data: { deletedAt },
      }),
      this.prisma.task.updateMany({
        where: { projectId, workspaceId, deletedAt: null },
        data: { deletedAt, version: { increment: 1 } },
      }),
    ]);
    return deleted;
  }
}
