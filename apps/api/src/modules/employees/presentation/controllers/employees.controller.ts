import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import * as crypto from 'crypto';
import { EmployeesService } from '../../application/services/employees.service';
import {
  ListEmployeesQueryDto,
  UploadEmployeePhotoQueryDto,
  UpsertEmployeeDto,
} from '../../application/dto/employees.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Employees')
@ApiBearerAuth()
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Get('departments')
  async departments(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.employeesService.getDepartmentNames(user));
  }

  @Get('hierarchy')
  async hierarchy(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.employeesService.getOrgHierarchy(user));
  }

  @Get(':id/avatar')
  async avatar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.employeesService.getAvatar(user.companyId, id);
    if (!result) throw new NotFoundException('Avatar not found.');

    const etag = `"${crypto.createHash('md5').update(result.bytes).digest('hex')}"`;
    res.setHeader('Content-Type', result.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Cache-Control', 'private, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('Vary', 'Authorization, Cookie');
    res.setHeader('ETag', etag);

    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Length', String(result.bytes.length));
    res.send(result.bytes);
  }

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListEmployeesQueryDto,
  ) {
    return ok(await this.employeesService.list(user, query));
  }

  @Get(':id')
  async getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(await this.employeesService.getOne(user, id));
  }

  @Post('upload-photo')
  @UseInterceptors(
    FileInterceptor('profile_image', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @ApiConsumes('multipart/form-data')
  async uploadPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: UploadEmployeePhotoQueryDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return ok(
      await this.employeesService.uploadPhoto(user, query.id, file),
      'Profile photo updated successfully.',
    );
  }

  @Post()
  @Roles('hr')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('profile_image', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @ApiConsumes('multipart/form-data')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpsertEmployeeDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return ok(
      await this.employeesService.create(user, body || {}, file),
      'Employee created successfully.',
    );
  }

  @Put(':id')
  @Roles('hr')
  @UseInterceptors(
    FileInterceptor('profile_image', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @ApiConsumes('multipart/form-data')
  async updatePut(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpsertEmployeeDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return ok(
      await this.employeesService.update(user, id, body || {}, file),
      'Employee updated successfully.',
    );
  }

  @Post(':id')
  @Roles('hr')
  @UseInterceptors(
    FileInterceptor('profile_image', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @ApiConsumes('multipart/form-data')
  async updatePostOverride(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpsertEmployeeDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return ok(
      await this.employeesService.update(user, id, body || {}, file),
      'Employee updated successfully.',
    );
  }

  @Delete(':id')
  @Roles('hr')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.employeesService.remove(user, id);
    return ok(null, 'Employee deleted successfully.');
  }
}
