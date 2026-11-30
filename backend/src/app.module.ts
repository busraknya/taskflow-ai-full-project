import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { RiskModelModule } from './risk-model/risk-model.module';
import { ImportsModule } from './imports/imports.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { ProjectsModule } from './projects/projects.module';
import { TasksModule } from './tasks/tasks.module';
import { AuditModule } from './common/audit/audit.module';
import { AiModule } from './ai/ai.module';
import { UsersModule } from './users/users.module';
import { CommentsModule } from './comments/comments.module';
import { NotificationsModule } from './notifications/notifications.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { DemoController } from './demo/demo.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    EventEmitterModule.forRoot(),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const host = configService.get<string>('REDIS_HOST');
        const port = configService.get<string>('REDIS_PORT');

        if (!host || !port) {
          throw new Error(
            'FATAL: REDIS_HOST or REDIS_PORT is missing in environment variables!',
          );
        }

        const password = configService.get<string>('REDIS_PASSWORD');
        return {
          connection: {
            host,
            port: Number(port),
            ...(password ? { password } : {}),
            protocol: 'resp2',
          },
        };
      },
      inject: [ConfigService],
    }),
    PrismaModule,
    AuditModule,
    AuthModule,
    WorkspacesModule,
    ProjectsModule,
    TasksModule,
    AiModule,
    RiskModelModule,
    ImportsModule,
    UsersModule,
    CommentsModule,
    NotificationsModule,
    RateLimitModule,
  ],
  controllers: [AppController, DemoController],
  providers: [AppService],
})
export class AppModule {}
