import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { applySecurityHeaders } from './common/security/security-headers';
import cookieParser from 'cookie-parser';
import { sessionMaxAgeMs } from './auth/refresh-token.util';
import { registrationMode } from './auth/registration';
import type { Express } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Registered first so every response, including errors, carries them.
  applySecurityHeaders(app);

  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (
    !Number.isInteger(trustProxyHops) ||
    trustProxyHops < 0 ||
    trustProxyHops > 10
  ) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 10.');
  }
  (app.getHttpAdapter().getInstance() as Express).set(
    'trust proxy',
    trustProxyHops,
  );

  // Fail at startup, not on the first sign-in, if the setting is invalid.
  sessionMaxAgeMs();
  registrationMode();
  // Redis holds rate-limit counters and job data; never run it open in
  // production (go_live M-6).
  if (
    process.env.NODE_ENV === 'production' &&
    !process.env.REDIS_PASSWORD?.trim()
  ) {
    throw new Error('REDIS_PASSWORD must be set in production.');
  }

  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(cookieParser());

  const port = Number(process.env.PORT || 4000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
