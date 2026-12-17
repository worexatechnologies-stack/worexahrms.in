import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected server error occurred. Please try again.';
    let errors: Record<string, string[]> = {};

    const rawCode =
      exception && typeof exception === 'object'
        ? String((exception as { code?: unknown }).code || '')
        : '';
    const safeUrl = String(request.url || '').split('?')[0];

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        if (Array.isArray(body.message)) {
          message = body.message.join('; ');
          errors = { validation: body.message.map(String) };
        } else if (typeof body.message === 'string') {
          message = body.message;
        }
        if (body.errors && typeof body.errors === 'object') {
          errors = body.errors as Record<string, string[]>;
        }
      }
    } else if (['P1001', 'P1002', 'P1017', 'P2024'].includes(rawCode)) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = 'Database connection is temporarily busy or unavailable. Please try again.';
      this.logger.warn(
        `Transient DB error (${rawCode}) on ${request.method} ${safeUrl}`,
      );
    } else if (rawCode === 'P2002') {
      status = HttpStatus.CONFLICT;
      message = 'A conflicting record already exists.';
    } else if (rawCode === 'P2023' || rawCode === 'P2000') {
      status = HttpStatus.BAD_REQUEST;
      message = 'Invalid identifier or input exceeds maximum allowed length.';
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled error on ${request.method} ${safeUrl}: ${exception.message}`,
        exception.stack,
      );
    }

    response.status(status).json({
      success: false,
      message:
        status === HttpStatus.TOO_MANY_REQUESTS
          ? message.replace(/^ThrottlerException:\s*/i, '') ||
            'Too many requests. Please slow down and try again shortly.'
          : message,
      errors,
      data: null,
    });
  }
}
