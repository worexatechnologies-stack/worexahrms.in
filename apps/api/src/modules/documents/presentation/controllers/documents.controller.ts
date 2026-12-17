import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../../core/decorators/roles.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { ok } from '../../../../shared/utils/response.util';
import {
  CreateHrLetterDto,
  ListHrLettersQueryDto,
  UpdateHrLetterDto,
} from '../../application/dto/documents.dto';
import { DocumentsService } from '../../application/services/documents.service';

@ApiTags('Documents')
@ApiBearerAuth()
@Roles('hr')
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Get('templates')
  getTemplates(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      this.documentsService.getLetterTemplates(user),
      'Document templates fetched.',
    );
  }

  @Get('letters')
  async listLetters(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListHrLettersQueryDto,
  ) {
    return ok(
      await this.documentsService.listLetters(user, query),
      'HR letters fetched.',
    );
  }

  @Get('letters/:id')
  async getLetter(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(
      await this.documentsService.getLetter(user, id),
      'HR letter fetched.',
    );
  }

  @Post('letters')
  async createLetter(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateHrLetterDto,
  ) {
    return ok(
      await this.documentsService.createLetter(user, body),
      'HR letter saved successfully.',
    );
  }

  @Put('letters/:id')
  async updateLetter(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateHrLetterDto,
  ) {
    return ok(
      await this.documentsService.updateLetter(user, id, body),
      'HR letter updated successfully.',
    );
  }

  @Delete('letters/:id')
  async deleteLetter(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(
      await this.documentsService.deleteLetter(user, id),
      'HR letter deleted successfully.',
    );
  }
}
