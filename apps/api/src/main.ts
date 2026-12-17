import { Logger, ShutdownSignal } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getAppConfig } from './config/app.config';
import { getSecurityConfig, isCorsOriginAllowed } from './config/security.config';
import { createGlobalValidationPipe } from './core/pipes/global-validation.pipe';
import { assertProductionSecrets } from './shared/utils/crypto-token.util';

async function bootstrap() {
  assertProductionSecrets();
  const logger = new Logger('Bootstrap');
  const appConfig = getAppConfig();
  const securityConfig = getSecurityConfig();
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks([ShutdownSignal.SIGTERM, ShutdownSignal.SIGINT]);
  const httpInstance = app.getHttpAdapter().getInstance();
  if (typeof httpInstance?.set === 'function') {
    httpInstance.set('trust proxy', securityConfig.trustProxy);
  }
  if (typeof httpInstance?.disable === 'function') {
    httpInstance.disable('x-powered-by');
  }

  app.use(
    helmet({
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
    }),
  );
  app.use(json({ limit: '512kb' }));
  app.use(urlencoded({ extended: true, limit: '512kb' }));
  app.use(cookieParser());

  app.enableCors({
    origin: (origin, callback) => {
      if (isCorsOriginAllowed(origin, securityConfig.allowedOrigins)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-CSRF-Token'],
  });

  app.setGlobalPrefix(appConfig.apiPrefix);
  app.useGlobalPipes(createGlobalValidationPipe());

  if (appConfig.swaggerEnabled) {
    app.use(
      `/${appConfig.swaggerPath}`,
      helmet({
        frameguard: { action: 'deny' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:'],
            frameAncestors: ["'none'"],
            baseUri: ["'self'"],
          },
        },
      }),
    );
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Worexa HRMS API')
      .setDescription('Multi-tenant HRMS REST API (NestJS + Prisma + PostgreSQL)')
      .setVersion('1.0.0')
      .addBearerAuth()
      .addCookieAuth('hrms_access_token')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(appConfig.swaggerPath, app, document);
  }

  const server = await app.listen(appConfig.port);
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  logger.log(
    `HRMS API listening on http://localhost:${appConfig.port}/${appConfig.apiPrefix}${appConfig.swaggerEnabled ? ` (Swagger: /${appConfig.swaggerPath})` : ''}`,
  );
}

bootstrap();
