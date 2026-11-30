import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DemoController } from './demo.controller';
import { DemoRestrictedGuard } from './demo-mode';

/** Public demo mode; inactive unless DEMO_MODE=true (see demo-mode.ts). */
@Module({
  controllers: [DemoController],
  providers: [{ provide: APP_GUARD, useClass: DemoRestrictedGuard }],
})
export class DemoModule {}
