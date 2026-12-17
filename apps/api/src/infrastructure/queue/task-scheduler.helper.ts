export interface ScheduledJobDescriptor {
  name: string;
  cronExpression: string;
  description: string;
}

export const REGISTERED_CRON_JOBS: ScheduledJobDescriptor[] = [
  {
    name: 'attendance-engine-maintenance',
    cronExpression: '*/5 * * * *',
    description: 'Evaluates auto-breaks, auto-resumes, shift closings, and overdue alerts',
  },
];
