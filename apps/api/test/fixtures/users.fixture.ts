import { AuthenticatedUser } from '../../src/core/decorators/current-user.decorator';

export const FIXTURE_HR_USER: AuthenticatedUser = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'HR Admin',
  email: 'hr@worexa.local',
  role: 'hr',
  companyId: '00000000-0000-4000-8000-000000000010',
  companyName: 'Worexa',
  companySlug: 'worexa',
  companyDb: 'hrms',
  soundEnabled: true,
  voiceEnabled: false,
  voiceVolume: 0.8,
  selectedVoice: '',
};

export const FIXTURE_EMPLOYEE_USER: AuthenticatedUser = {
  ...FIXTURE_HR_USER,
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Alice Employee',
  email: 'alice@worexa.local',
  role: 'employee',
};
