import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuditModule } from '../common/audit/audit.module';
import { RISK_ASSESSMENT_QUEUE } from '../ai/risk-assessment.queue';
import { RISK_MODEL_QUEUE } from '../risk-model/risk-model.queue';
import { ExportsController } from './exports.controller';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [
    AuditModule,
    BullModule.registerQueue({ name: RISK_ASSESSMENT_QUEUE }),
    BullModule.registerQueue({ name: RISK_MODEL_QUEUE }),
  ],
  controllers: [ImportsController, ExportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
