import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { WorkspaceRole } from '@prisma/client';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  RISK_ASSESSMENT_QUEUE,
  RISK_RECOMPUTE_WORKSPACE_JOB,
} from '../ai/risk-assessment.queue';
import {
  RISK_MODEL_EVALUATE_JOB,
  RISK_MODEL_QUEUE,
} from '../risk-model/risk-model.queue';
import { parseCsv } from './csv';
import { planTaskImport, type ImportPlan } from './task-import';
import { writeTasksWithHistory } from './write-history';
import { tasksToCsv } from './task-export';

const JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 60_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600, count: 1000 },
};

export type ImportResult = Omit<ImportPlan, 'tasks'> & { imported: number };

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @InjectQueue(RISK_ASSESSMENT_QUEUE) private readonly assessments: Queue,
    @InjectQueue(RISK_MODEL_QUEUE) private readonly riskModel: Queue,
  ) {}

  /**
   * Checks a CSV file and, unless `dryRun`, imports its valid rows in one
   * transaction. The preview and the import run the same checks.
   */
  async importTasks(params: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
    projectId: string;
    csv: string;
    dryRun: boolean;
  }): Promise<ImportResult> {
    const { workspaceId, userId, projectId } = params;
    if (params.role !== 'OWNER' && params.role !== 'ADMIN') {
      throw new ForbiddenException(
        'Only workspace owners and admins can import tasks.',
      );
    }
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Project not found.');

    const members = await this.prisma.workspaceMembership.findMany({
      where: { workspaceId, status: 'ACTIVE', user: { deletedAt: null } },
      select: { userId: true, user: { select: { email: true } } },
    });
    const plan = planTaskImport(parseCsv(params.csv), {
      projectId,
      members: new Map(
        members.map((m) => [m.user.email.toLowerCase(), m.userId]),
      ),
      now: new Date(),
    });
    const { tasks, ...report } = plan;
    if (plan.fileError) {
      throw new BadRequestException({
        code: 'IMPORT_FILE_INVALID',
        message: plan.fileError,
      });
    }
    if (params.dryRun || tasks.length === 0) {
      return { ...report, imported: 0 };
    }

    await this.prisma.$transaction(
      async (tx) => {
        const last = await tx.task.aggregate({
          where: { workspaceId, projectId },
          _max: { position: true },
        });
        await writeTasksWithHistory(
          tx,
          workspaceId,
          userId,
          tasks,
          (last._max.position ?? -1) + 1,
        );
      },
      { timeout: 60_000 },
    );
    await this.audit.log({
      workspaceId,
      actorId: userId,
      entityType: 'PROJECT',
      entityId: projectId,
      action: 'TASKS_IMPORTED',
      metadata: { imported: tasks.length, skipped: report.summary.invalid },
    });
    // Warnings and predictions for the new tasks now, and readiness of the
    // risk model with the added history (both are no-ops when not needed).
    const stamp = Date.now();
    await this.assessments.add(
      RISK_RECOMPUTE_WORKSPACE_JOB,
      { workspaceId },
      { ...JOB_OPTIONS, jobId: `recompute-${workspaceId}-import-${stamp}` },
    );
    await this.riskModel.add(
      RISK_MODEL_EVALUATE_JOB,
      { workspaceId },
      {
        ...JOB_OPTIONS,
        attempts: 1,
        jobId: `evaluate-${workspaceId}-import-${stamp}`,
      },
    );
    return { ...report, imported: tasks.length };
  }

  /**
   * All live tasks of the workspace (or one project) as CSV, oldest first.
   * "Started" is the first time a task left "To do".
   */
  async exportTasks(workspaceId: string, projectId?: string): Promise<string> {
    const tasks = await this.prisma.task.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        project: { deletedAt: null },
        ...(projectId && { projectId }),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        dueDate: true,
        dueDateIsDateOnly: true,
        createdAt: true,
        completedAt: true,
        project: { select: { name: true } },
        assignee: { select: { email: true, deletedAt: true } },
      },
    });
    const started = new Map<string, Date>();
    const events = await this.prisma.taskEvent.findMany({
      where: {
        workspaceId,
        type: 'STATUS_CHANGED',
        taskId: { in: tasks.map((t) => t.id) },
      },
      orderBy: { seq: 'asc' },
      select: { taskId: true, newValue: true, occurredAt: true },
    });
    for (const event of events) {
      const status = (event.newValue as { status?: string } | null)?.status;
      if (status && status !== 'TODO' && !started.has(event.taskId)) {
        started.set(event.taskId, event.occurredAt);
      }
    }
    return tasksToCsv(
      tasks.map((t) => ({
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        assigneeEmail:
          t.assignee && !t.assignee.deletedAt ? t.assignee.email : null,
        dueDate: t.dueDate,
        dueDateIsDateOnly: t.dueDateIsDateOnly,
        createdAt: t.createdAt,
        startedAt: started.get(t.id) ?? null,
        completedAt: t.completedAt,
        projectName: t.project.name,
      })),
    );
  }
}
