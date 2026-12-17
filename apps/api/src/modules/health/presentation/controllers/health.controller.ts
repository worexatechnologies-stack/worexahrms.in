import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../../core/decorators/public.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';
import { HealthService } from '../../application/services/health.service';

@ApiTags('Health')
@Throttle({ default: { limit: 60, ttl: 60000 } })
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get()
  async check() {
    const status = await this.healthService.checkDatabaseHealth(false);
    return ok(status, 'HRMS API is healthy.');
  }

  @ApiBearerAuth()
  @Roles('hr')
  @Get('details')
  async details() {
    const status = await this.healthService.checkDatabaseHealth(true);
    return ok(status, 'HRMS API diagnostics fetched.');
  }
}
