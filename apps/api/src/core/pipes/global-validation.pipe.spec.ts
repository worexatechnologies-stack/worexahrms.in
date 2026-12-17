import { BadRequestException, ArgumentMetadata } from '@nestjs/common';
import { createGlobalValidationPipe } from './global-validation.pipe';
import { getValidationPipeOptions } from '../../config/validation.config';
import {
  UpsertEmployeeDto,
  UploadEmployeePhotoQueryDto,
} from '../../modules/employees/application/dto/employees.dto';
import {
  ListNotificationsQueryDto,
  NotificationSummaryQueryDto,
  PurgeNotificationsQueryDto,
} from '../../modules/notifications/application/dto/notifications.dto';
import {
  OnboardingTokenQueryDto,
  UploadEssDocumentDto,
} from '../../modules/onboarding/application/dto/onboarding.dto';
import { ListReviewsQueryDto } from '../../modules/performance/application/dto/performance.dto';
import { GoogleCallbackQueryDto } from '../../modules/auth/application/dto/auth.dto';
import { UpdateHrLetterDto } from '../../modules/documents/application/dto/documents.dto';
import { CreateCandidateDto } from '../../modules/recruitment/application/dto/recruitment.dto';
import { CreateHelpdeskTicketDto } from '../../modules/helpdesk/application/dto/helpdesk.dto';

describe('Global ValidationPipe Strictness', () => {
  const pipe = createGlobalValidationPipe();

  const meta = (
    metatype: ArgumentMetadata['metatype'],
    type: ArgumentMetadata['type'] = 'body',
  ): ArgumentMetadata => ({
    type,
    metatype,
  });

  it('enables whitelist and forbidNonWhitelisted without implicit conversion', () => {
    const opts = getValidationPipeOptions();
    expect(opts.whitelist).toBe(true);
    expect(opts.forbidNonWhitelisted).toBe(true);
    expect(opts.transform).toBe(true);
    expect(opts.transformOptions?.enableImplicitConversion).toBe(false);
  });

  describe('UpsertEmployeeDto', () => {
    it('accepts FormData-style JSON stringified nested sections, numeric strings, and remove_profile_image flag', async () => {
      const payload = {
        employee_code: 'WRX-042',
        name: 'Aarav Sharma',
        email: 'aarav@worexa.com',
        joining_date: '2026-01-15',
        basic_salary: '65000',
        remove_profile_image: '1',
        _method: 'PUT',
        personal_profile: JSON.stringify({
          city: 'Bengaluru',
          personal_email: 'aarav.personal@example.com',
        }),
        emergency_contact: JSON.stringify({
          name: 'Meera Sharma',
          relationship: 'Mother',
          phone: '+919999999999',
        }),
        employment_details: JSON.stringify({
          team: 'Platform',
          work_mode: 'hybrid',
          notice_period_days: '30',
        }),
        compensation_details: JSON.stringify({
          currency: 'INR',
          variable_pay: '12500.5',
        }),
        it_profile: JSON.stringify({
          github: 'https://github.com/aarav',
          laptop_asset_tag: 'WRX-MBP-09',
        }),
      };

      const result = (await pipe.transform(
        payload,
        meta(UpsertEmployeeDto, 'body'),
      )) as UpsertEmployeeDto;

      expect(result.basic_salary).toBe(65000);
      expect(result.remove_profile_image).toBe(true);
      expect(result.personal_profile?.city).toBe('Bengaluru');
      expect(result.emergency_contact?.relationship).toBe('Mother');
      expect(result.employment_details?.notice_period_days).toBe(30);
      expect(result.compensation_details?.variable_pay).toBe(12500.5);
      expect(result.it_profile?.laptop_asset_tag).toBe('WRX-MBP-09');
    });

    it('accepts plain object JSON payloads and empty optional numeric strings', async () => {
      const payload = {
        name: 'Diya Nair',
        basic_salary: '',
        remove_profile_image: false,
        personal_profile: { city: 'Chennai' },
        employment_details: { work_mode: 'remote', notice_period_days: '' },
        compensation_details: { variable_pay: '' },
      };

      const result = (await pipe.transform(
        payload,
        meta(UpsertEmployeeDto, 'body'),
      )) as UpsertEmployeeDto;

      expect(result.basic_salary).toBeUndefined();
      expect(result.remove_profile_image).toBe(false);
      expect(result.personal_profile?.city).toBe('Chennai');
      expect(result.employment_details?.notice_period_days).toBeUndefined();
      expect(result.compensation_details?.variable_pay).toBeUndefined();
    });

    it('rejects unknown top-level properties with BadRequestException', async () => {
      await expect(
        pipe.transform(
          { name: 'Test User', unexpected_admin_flag: true },
          meta(UpsertEmployeeDto, 'body'),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects unknown nested properties inside JSON-stringified or object profiles', async () => {
      await expect(
        pipe.transform(
          {
            personal_profile: JSON.stringify({ city: 'Pune', hacked_role: 'ceo' }),
          },
          meta(UpsertEmployeeDto, 'body'),
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            employment_details: { team: 'Core', extra_prop: 123 },
          },
          meta(UpsertEmployeeDto, 'body'),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid basic_salary, malformed JSON nested fields, and invalid booleans', async () => {
      await expect(
        pipe.transform({ basic_salary: 'not-a-number' }, meta(UpsertEmployeeDto, 'body')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ basic_salary: true }, meta(UpsertEmployeeDto, 'body')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ basic_salary: -500 }, meta(UpsertEmployeeDto, 'body')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ personal_profile: '{broken-json' }, meta(UpsertEmployeeDto, 'body')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ remove_profile_image: 'maybe' }, meta(UpsertEmployeeDto, 'body')),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Controller Query & Multipart Body DTOs', () => {
    it('validates notification query DTOs and rejects unknown params', async () => {
      const sum = (await pipe.transform(
        { after: '55c647e3-6ab4-4390-9610-d108d30b383b' },
        meta(NotificationSummaryQueryDto, 'query'),
      )) as NotificationSummaryQueryDto;
      expect(sum.after).toBe('55c647e3-6ab4-4390-9610-d108d30b383b');

      const list = (await pipe.transform(
        { limit: '25', summary: 'true' },
        meta(ListNotificationsQueryDto, 'query'),
      )) as ListNotificationsQueryDto;
      expect(list.limit).toBe(25);
      expect(list.summary).toBe('true');

      const purgeDefault = (await pipe.transform(
        { days: '' },
        meta(PurgeNotificationsQueryDto, 'query'),
      )) as PurgeNotificationsQueryDto;
      expect(purgeDefault.days).toBeUndefined();

      const purge = (await pipe.transform(
        { days: '45' },
        meta(PurgeNotificationsQueryDto, 'query'),
      )) as PurgeNotificationsQueryDto;
      expect(purge.days).toBe(45);

      await expect(
        pipe.transform({ limit: 'abc' }, meta(ListNotificationsQueryDto, 'query')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ days: '9999' }, meta(PurgeNotificationsQueryDto, 'query')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ evil: '1' }, meta(ListNotificationsQueryDto, 'query')),
      ).rejects.toThrow(BadRequestException);
    });

    it('validates employee photo, onboarding, performance, and Google callback query DTOs', async () => {
      const photoQuery = (await pipe.transform(
        { id: ' 0dfe21ed-53b5-476e-a5c0-9565b4ce1381 ' },
        meta(UploadEmployeePhotoQueryDto, 'query'),
      )) as UploadEmployeePhotoQueryDto;
      expect(photoQuery.id).toBe('0dfe21ed-53b5-476e-a5c0-9565b4ce1381');

      const tokenQuery = (await pipe.transform(
        { token: 'abc123' },
        meta(OnboardingTokenQueryDto, 'query'),
      )) as OnboardingTokenQueryDto;
      expect(tokenQuery.token).toBe('abc123');

      const uploadDoc = (await pipe.transform(
        { doc_type: 'PAN Card' },
        meta(UploadEssDocumentDto, 'body'),
      )) as UploadEssDocumentDto;
      expect(uploadDoc.doc_type).toBe('PAN Card');

      const reviewQuery = (await pipe.transform(
        { cycle_id: 'Q4-2026' },
        meta(ListReviewsQueryDto, 'query'),
      )) as ListReviewsQueryDto;
      expect(reviewQuery.cycle_id).toBe('Q4-2026');

      const oauth = (await pipe.transform(
        {
          code: '4/0A...code',
          state: 'signed_state',
          scope: 'email profile openid',
          authuser: '0',
          prompt: 'consent',
          hd: 'worexatechnologies.com',
          iss: 'https://accounts.google.com',
        },
        meta(GoogleCallbackQueryDto, 'query'),
      )) as GoogleCallbackQueryDto;
      expect(oauth.code).toBe('4/0A...code');
      expect(oauth.hd).toBe('worexatechnologies.com');

      await expect(
        pipe.transform({ id: '123', extra: 'nope' }, meta(UploadEmployeePhotoQueryDto, 'query')),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform({ unknown_param: '1' }, meta(GoogleCallbackQueryDto, 'query')),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('UI-to-API payload compatibility regressions', () => {
    it('accepts onboarding-persisted profile keys in UpsertEmployeeDto while still rejecting unknown keys', async () => {
      const result = (await pipe.transform(
        {
          name: 'Aarav Sharma',
          personal_profile: {
            work_email: 'aarav@worexa.com',
            aadhaar_number: '1234-5678-9012',
            present_address_line_1: '101 Tech Park',
            present_city: 'Bengaluru',
            present_state: 'Karnataka',
            present_postal_code: '560001',
            present_country: 'India',
            same_as_present: true,
            permanent_address_line_1: '101 Tech Park',
            permanent_city: 'Bengaluru',
            permanent_state: 'Karnataka',
            permanent_postal_code: '560001',
            permanent_country: 'India',
            family_members_count: 3,
          },
          employment_details: {
            onb_offer_signed: true,
            onb_docs_verified: true,
            onb_bank_tax: true,
            onb_it_provisioning: true,
            onb_policy_orientation: true,
            onb_manager_probation: true,
          },
          compensation_details: {
            aadhaar_number: '1234-5678-9012',
            bank_name: 'HDFC Bank',
            pf_nominee_name: 'Priya Sharma',
          },
        },
        meta(UpsertEmployeeDto),
      )) as UpsertEmployeeDto;

      expect(result.personal_profile?.work_email).toBe('aarav@worexa.com');
      expect(result.personal_profile?.same_as_present).toBe(true);
      expect(result.employment_details?.onb_offer_signed).toBe(true);
      expect(result.compensation_details?.bank_name).toBe('HDFC Bank');

      await expect(
        pipe.transform(
          {
            name: 'Aarav Sharma',
            personal_profile: { unexpected_rogue_key: 'bad' },
          },
          meta(UpsertEmployeeDto),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts optional UI fields in UpdateHrLetterDto, CreateCandidateDto, and CreateHelpdeskTicketDto', async () => {
      const letterDto = (await pipe.transform(
        {
          employee_id: '11111111-1111-4111-8111-111111111111',
          template_type: 'increment',
          subject: 'Annual Increment Letter',
          letter_date: '2026-12-16',
          status: 'draft',
          form_values: { revised_ctc: '1200000' },
        },
        meta(UpdateHrLetterDto),
      )) as UpdateHrLetterDto;
      expect(letterDto.employee_id).toBe('11111111-1111-4111-8111-111111111111');
      expect(letterDto.template_type).toBe('increment');

      const candidateDto = (await pipe.transform(
        {
          candidate_name: 'Meera Nair',
          position: 'Senior Backend Engineer',
          email: 'meera@example.com',
          stage: 'applied',
        },
        meta(CreateCandidateDto),
      )) as CreateCandidateDto;
      expect(candidateDto.stage).toBe('applied');

      const ticketDto = (await pipe.transform(
        {
          subject: 'Laptop Charger Replacement',
          category: 'it_support',
          priority: 'medium',
          description: 'Need a spare USB-C charger.',
          status: 'open',
        },
        meta(CreateHelpdeskTicketDto),
      )) as CreateHelpdeskTicketDto;
      expect(ticketDto.status).toBe('open');
    });
  });
});
