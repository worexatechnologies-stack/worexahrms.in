import {
  BadRequestException,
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
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { OnboardingService } from '../../application/services/onboarding.service';
import { sanitizeStructuredPayload } from '../../../../core/utils/payload-sanitizer.util';
import {
  ApproveOnboardingDto,
  ClaimInviteDto,
  CompletePasswordSetupDto,
  EssOnboardingPayloadDto,
  GenerateInviteLinkDto,
  InitiateOnboardingDto,
  OnboardingTokenQueryDto,
  RejectOnboardingDto,
  ResendWelcomeDto,
  SendInviteEmailDto,
  SendOnboardingLinkEmailDto,
  UploadEssDocumentDto,
} from '../../application/dto/onboarding.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Public } from '../../../../core/decorators/public.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Onboarding')
@ApiBearerAuth()
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  // ── PUBLIC TOKEN ENDPOINTS (Stage 7: Employee sets password) ───────────────

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('invite')
  async validateInvite(@Query() query: OnboardingTokenQueryDto) {
    return ok(await this.onboardingService.validateInviteToken(query.token || ''));
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Post('claim-invite')
  @UseInterceptors(
    AnyFilesInterceptor({ limits: { fileSize: 2 * 1024 * 1024, files: 10 } }),
  )
  @HttpCode(200)
  async claimInvite(
    @Body() body: ClaimInviteDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    let parsedBody: Record<string, any> = body || {};
    if (typeof parsedBody.payload === 'string') {
      try {
        const jsonPayload = sanitizeStructuredPayload(JSON.parse(parsedBody.payload), {
          maxDepth: 5,
          maxKeys: 80,
          maxArrayLength: 25,
          maxStringLength: 1000,
        });
        if (jsonPayload && typeof jsonPayload === 'object' && !Array.isArray(jsonPayload)) {
          parsedBody = { ...parsedBody, ...jsonPayload };
        }
      } catch {
        throw new BadRequestException('Invalid onboarding payload format.');
      }
    }
    return ok(await this.onboardingService.claimOnboardingInvite(parsedBody, files));
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('setup-token')
  async validateSetupToken(@Query() query: OnboardingTokenQueryDto) {
    return ok(await this.onboardingService.validateSetupToken(query.token || ''));
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Post('complete-password-setup')
  @HttpCode(200)
  async completePasswordSetup(@Body() body: CompletePasswordSetupDto) {
    return ok(
      await this.onboardingService.completePasswordSetup(body.token, body.password),
    );
  }

  // ── HR ADMIN WORKFLOW ENDPOINTS ────────────────────────────────────────────

  @Get()
  @Roles('hr')
  async getHrDashboard(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.onboardingService.getHrDashboard(user));
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('generate-invite-link')
  @Roles('hr')
  async generateInviteLink(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: GenerateInviteLinkDto,
  ) {
    return ok(await this.onboardingService.generateOpenInviteLink(user, body));
  }

  @Post('invites/:id/send-email')
  @Roles('hr')
  @HttpCode(200)
  async sendInviteEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: SendInviteEmailDto,
  ) {
    return ok(
      await this.onboardingService.sendInviteEmail(
        user,
        id,
        body?.email,
        body?.setup_url,
      ),
    );
  }

  @Post('initiate')
  @Roles('hr')
  async initiate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InitiateOnboardingDto,
  ) {
    return ok(await this.onboardingService.initiateOnboarding(user, body));
  }

  @Post('generate-link')
  @Roles('hr')
  async generateLink(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InitiateOnboardingDto,
  ) {
    return ok(await this.onboardingService.generateOnboardingLink(user, body));
  }

  @Post(':id/send-link-email')
  @Roles('hr')
  @HttpCode(200)
  async sendLinkEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: SendOnboardingLinkEmailDto,
  ) {
    return ok(
      await this.onboardingService.sendLinkToEmail(
        user,
        id,
        body?.email,
        body?.setup_url,
      ),
    );
  }

  @Post(':id/resend-welcome')
  @Roles('hr')
  @HttpCode(200)
  async resendWelcome(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body?: ResendWelcomeDto,
  ) {
    return ok(await this.onboardingService.resendWelcomeEmail(user, id, body?.email));
  }

  @Post(':id/reject')
  @Roles('hr')
  @HttpCode(200)
  async reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: RejectOnboardingDto,
  ) {
    return ok(await this.onboardingService.rejectOnboarding(user, id, body));
  }

  @Post(':id/approve')
  @Roles('hr')
  @HttpCode(200)
  async approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: ApproveOnboardingDto,
  ) {
    return ok(await this.onboardingService.approveAndVerifyOnboarding(user, id, body));
  }

  // ── ESS EMPLOYEE PORTAL ENDPOINTS ──────────────────────────────────────────

  @Get('ess/me')
  async getEssMe(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.onboardingService.getEssOnboarding(user));
  }

  @Put('ess/draft')
  async saveEssDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: EssOnboardingPayloadDto,
  ) {
    return ok(await this.onboardingService.saveEssDraft(user, body));
  }

  @Post('ess/upload-document')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }),
  )
  @ApiConsumes('multipart/form-data')
  async uploadEssDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UploadEssDocumentDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return ok(await this.onboardingService.uploadEssDocument(user, body.doc_type || '', file));
  }

  @Delete('ess/documents/:docId')
  async removeEssDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('docId') docId: string,
  ) {
    return ok(await this.onboardingService.removeEssDocument(user, docId));
  }

  @Post('ess/submit')
  @HttpCode(200)
  async submitEss(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: EssOnboardingPayloadDto,
  ) {
    return ok(await this.onboardingService.submitEssOnboarding(user, body));
  }

  // ── DOCUMENT DOWNLOAD / PREVIEW ────────────────────────────────────────────

  @Get(':id/documents/:docId')
  async downloadDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Res() res: Response,
  ) {
    const doc = await this.onboardingService.downloadDocument(user, id, docId);
    const asciiName = doc.fileName.replace(/[^\x20-\x7e]/g, '_');
    res.setHeader('Content-Type', doc.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
    );
    res.setHeader('Content-Length', String(doc.bytes.length));
    res.send(doc.bytes);
  }
}
