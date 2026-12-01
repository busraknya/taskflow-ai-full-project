import { Controller, Get, NotFoundException } from '@nestjs/common';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, isDemoMode } from './demo-mode';

/** Lets the sign-in page offer the demo accounts; 404 outside demo mode. */
@Controller('demo')
export class DemoController {
  @Get()
  info() {
    if (!isDemoMode()) throw new NotFoundException();
    return {
      accounts: DEMO_ACCOUNTS.map(({ role, email }) => ({
        role,
        email,
        password: DEMO_PASSWORD,
      })),
    };
  }
}
