export const DEFAULT_OFFICE_LOCATION = {
  name: 'Gopalan Workspace - Banashankari',
  lat: 12.9264217,
  lng: 77.5510417,
} as const;

export const DEFAULT_GEOFENCE_RADIUS_METERS = 50;

export const DEFAULT_ATTENDANCE_SETTINGS = {
  checkin_open: '09:00',
  checkin_close: '09:40',
  late_after: '09:40',
  checkout_open: '18:30',
  checkout_close: '19:00',
  lunch_start: '13:30',
  lunch_end: '14:30',
  lunch_duration_min: 60,
  evening_start: '16:30',
  evening_end: '17:00',
  evening_duration_min: 30,
  absence_mark_after: '13:00',
  auto_presence_pause_enabled: true,
  geofence_radius_meters: DEFAULT_GEOFENCE_RADIUS_METERS,
  office_locations: [{ ...DEFAULT_OFFICE_LOCATION }] as Array<{
    name: string;
    lat: number;
    lng: number;
  }>,
  devices: [] as Array<{ name: string }>,
};

export const ALLOWED_BREAK_MINUTES = [10, 15, 20, 30, 45, 50, 60] as const;

export const ALLOWED_ATTENDANCE_STATUSES = [
  'present',
  'absent',
  'late',
  'early_checkout',
  'half_day',
] as const;

export const DEFAULT_REQUIRED_WORK_SECONDS = 28800; // 8 hours
export const IST_TIMEZONE = 'Asia/Kolkata';
export const MAX_MONTHLY_LATE_CHECKIN_REQUESTS: number | null = null;
