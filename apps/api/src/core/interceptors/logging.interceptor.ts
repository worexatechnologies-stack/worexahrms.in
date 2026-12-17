import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    const method = req?.method || 'UNKNOWN';
    const rawUrl = String(req?.url || '');
    const safePath = rawUrl.split('?')[0];
    const started = Date.now();
    return next.handle().pipe(
      tap(() => {
        const elapsed = Date.now() - started;
        if (elapsed > 1000) {
          this.logger.warn(`${method} ${safePath} slow response (${elapsed}ms)`);
        }
      }),
    );
  }
}
