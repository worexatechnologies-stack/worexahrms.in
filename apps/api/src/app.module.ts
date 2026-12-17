import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { getSecurityConfig } from './config/security.config';
import { HrmsThrottlerGuard } from './core/guards/hrms-throttler.guard';
import { CsrfGuard } from './core/guards/csrf.guard';
import { LoggingInterceptor } from './core/interceptors/logging.interceptor';
import { RequestIdMiddleware } from './core/middleware/request-id.middleware';
import { DatabaseModule } from './infrastructure/database/database.module';
import { RedisModule } from './infrastructure/cache/redis.module';
import { RedisThrottlerStorage } from './infrastructure/cache/redis-throttler.storage';
import { FileStorageModule } from './infrastructure/storage/file-storage.module';
import { BullQueueModule } from './infrastructure/queue/bull-queue.module';
import { TypeormDatabaseModule } from './infrastructure/typeorm/typeorm.module';
import { AuditModule } from './infrastructure/logging/audit.module';
import { MailModule } from './infrastructure/mail/mail.module';
import { AllExceptionsFilter } from './core/filters/all-exceptions.filter';
import { RolesGuard } from './core/guards/roles.guard';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/presentation/guards/jwt-auth.guard';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { DepartmentsModule } from './modules/departments/departments.module';
import { HolidaysModule } from './modules/holidays/holidays.module';
import { LeaveManagementModule } from './modules/leave-management/leave-management.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { RecruitmentModule } from './modules/recruitment/recruitment.module';
import { PerformanceModule } from './modules/performance/performance.module';
import { HelpdeskModule } from './modules/helpdesk/helpdesk.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AttendanceSheetModule } from './modules/attendance-sheet/attendance-sheet.module';
import { ReportsModule } from './modules/reports/reports.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { HealthModule } from './modules/health/health.module';

const security = getSecurityConfig();

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', 'apps/api/.env', '../../.env'],
    }),
    ScheduleModule.forRoot(),
    FileStorageModule,
    RedisModule,
    BullQueueModule,
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [
          {
            name: 'default',
            ttl: security.throttleTtlMs,
            limit: security.throttleLimit,
            blockDuration: security.throttleBlockMs,
          },
          {
            name: 'short',
            ttl: security.throttleShortTtlMs,
            limit: security.throttleShortLimit,
          },
        ],
        storage,
      }),
    }),
    DatabaseModule,
    TypeormDatabaseModule,
    AuditModule,
    MailModule,
    NotificationsModule,
    AuthModule,
    EmployeesModule,
    DepartmentsModule,
    HolidaysModule,
    LeaveManagementModule,
    PayrollModule,
    RecruitmentModule,
    PerformanceModule,
    HelpdeskModule,
    AttendanceModule,
    AttendanceSheetModule,
    ReportsModule,
    DocumentsModule,
    OnboardingModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_GUARD,
      useClass: HrmsThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
