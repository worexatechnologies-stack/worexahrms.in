import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { PayrollService } from '../../application/services/payroll.service';
import {
  BulkGeneratePayrollDto,
  CheckMonthlyDueQueryDto,
  CreatePayrollDto,
  EstimatePayrollQueryDto,
  ListPayrollQueryDto,
  PublishAllPayrollDto,
  UpdatePayrollDto,
} from '../../application/dto/payroll.dto';
import { EpfCalculationMode } from '../../algorithms/deductions.calculator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Payroll')
@ApiBearerAuth()
@Controller()
export class PayrollController {
  constructor(private readonly payrollService: PayrollService) {}

  @Get('payroll/check-monthly-due')
  @Roles('hr')
  async checkMonthlyDue(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: CheckMonthlyDueQueryDto,
  ) {
    return ok(await this.payrollService.checkMonthlyDue(user, query));
  }

  @Get('payroll/estimate')
  @Roles('hr')
  async estimate(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: EstimatePayrollQueryDto,
  ) {
    return ok(await this.payrollService.estimateStatutory(user, query));
  }

  @Get('payroll')
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPayrollQueryDto,
  ) {
    return ok(await this.payrollService.list(user, query));
  }

  @Post('payroll/bulk-generate')
  @Roles('hr')
  async bulkGenerate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: BulkGeneratePayrollDto,
  ) {
    const res = await this.payrollService.bulkGenerate(user, body);
    return ok(res.data, res.message);
  }

  @Post('payroll/publish-all')
  @Roles('hr')
  async publishAll(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: PublishAllPayrollDto,
  ) {
    const res = await this.payrollService.publishAll(user, body);
    return ok(
      res,
      `Published and sent ${res.published_count} payslip(s) to employees.`,
    );
  }

  @Post('payroll/:id/publish')
  @Roles('hr')
  async publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(
      await this.payrollService.publish(user, id),
      'Payslip sent to employee.',
    );
  }

  @Post('payroll')
  @Roles('hr')
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreatePayrollDto,
  ) {
    return ok(await this.payrollService.createSingle(user, body), 'Payroll generated.');
  }

  @Put('payroll/:id')
  @Roles('hr')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdatePayrollDto,
  ) {
    return ok(
      await this.payrollService.update(user, id, body),
      'Payroll record updated successfully.',
    );
  }

  @Delete('payroll/:id')
  @Roles('hr')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.payrollService.remove(user, id);
    return ok(null, 'Payroll and associated payslip deleted successfully.');
  }

  @Get('payslips/:id/html')
  async payslipHtml(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const html = await this.payrollService.renderPayslipHtml(user, id);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Frame-Options', 'DENY');
    res.send(html);
  }
}
