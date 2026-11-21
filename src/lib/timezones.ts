export interface TimezoneOption {
  id: string;
  label: string;
  offsetMinutes: number;
}

const FALLBACK_IANA_TIMEZONES: string[] = [
  'UTC',
  'Pacific/Midway',
  'Pacific/Honolulu',
  'America/Anchorage',
  'America/Los_Angeles',
  'America/Tijuana',
  'America/Phoenix',
  'America/Denver',
  'America/Chicago',
  'America/Mexico_City',
  'America/Regina',
  'America/Bogota',
  'America/Lima',
  'America/New_York',
  'America/Toronto',
  'America/Havana',
  'America/Caracas',
  'America/Halifax',
  'America/La_Paz',
  'America/Santiago',
  'America/St_Johns',
  'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires',
  'America/Montevideo',
  'America/Godthab',
  'Atlantic/South_Georgia',
  'Atlantic/Azores',
  'Atlantic/Cape_Verde',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Lisbon',
  'Africa/Casablanca',
  'Africa/Abidjan',
  'Africa/Accra',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Brussels',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Zurich',
  'Europe/Vienna',
  'Europe/Prague',
  'Europe/Warsaw',
  'Europe/Stockholm',
  'Europe/Oslo',
  'Europe/Copenhagen',
  'Africa/Lagos',
  'Africa/Algiers',
  'Africa/Tunis',
  'Europe/Athens',
  'Europe/Bucharest',
  'Europe/Helsinki',
  'Europe/Kiev',
  'Europe/Sofia',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Asia/Jerusalem',
  'Asia/Beirut',
  'Asia/Amman',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Europe/Minsk',
  'Asia/Riyadh',
  'Asia/Kuwait',
  'Asia/Baghdad',
  'Asia/Qatar',
  'Africa/Nairobi',
  'Africa/Addis_Ababa',
  'Asia/Tehran',
  'Asia/Dubai',
  'Asia/Muscat',
  'Asia/Baku',
  'Asia/Tbilisi',
  'Asia/Yerevan',
  'Asia/Kabul',
  'Asia/Karachi',
  'Asia/Tashkent',
  'Asia/Yekaterinburg',
  'Asia/Kolkata',
  'Asia/Colombo',
  'Asia/Kathmandu',
  'Asia/Dhaka',
  'Asia/Almaty',
  'Asia/Yangon',
  'Asia/Bangkok',
  'Asia/Ho_Chi_Minh',
  'Asia/Jakarta',
  'Asia/Pontianak',
  'Asia/Phnom_Penh',
  'Asia/Vientiane',
  'Asia/Novosibirsk',
  'Asia/Krasnoyarsk',
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Brunei',
  'Asia/Makassar',
  'Asia/Manila',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Ulaanbaatar',
  'Australia/Perth',
  'Asia/Jayapura',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Pyongyang',
  'Asia/Yakutsk',
  'Asia/Dili',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Hobart',
  'Pacific/Guam',
  'Pacific/Port_Moresby',
  'Asia/Vladivostok',
  'Pacific/Noumea',
  'Pacific/Guadalcanal',
  'Pacific/Auckland',
  'Pacific/Fiji',
  'Pacific/Tongatapu',
  'Pacific/Apia',
  'Pacific/Kiritimati',
];

function computeUtcOffset(tz: string, referenceDate: Date): { offsetStr: string; offsetMinutes: number } {
  if (tz === 'UTC' || tz === 'Etc/UTC' || tz === 'Etc/GMT') {
    return { offsetStr: 'UTC+00:00', offsetMinutes: 0 };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(referenceDate);
    const tzName = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
    if (tzName === 'GMT' || tzName === 'UTC') {
      return { offsetStr: 'UTC+00:00', offsetMinutes: 0 };
    }
    const match = tzName.match(/^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/);
    if (match) {
      const sign = match[1] === '-' ? -1 : 1;
      const hours = parseInt(match[2], 10);
      const mins = parseInt(match[3] || '0', 10);
      const offsetMinutes = sign * (hours * 60 + mins);
      const hh = String(hours).padStart(2, '0');
      const mm = String(mins).padStart(2, '0');
      return {
        offsetStr: `UTC${match[1]}${hh}:${mm}`,
        offsetMinutes,
      };
    }
  } catch {
    // Fallback below
  }
  return { offsetStr: 'UTC+00:00', offsetMinutes: 0 };
}

let cachedTimezones: TimezoneOption[] | null = null;

export function getAllTimezoneOptions(): TimezoneOption[] {
  if (cachedTimezones) return cachedTimezones;

  let supported: string[] = [];
  try {
    const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    if (typeof intlAny.supportedValuesOf === 'function') {
      supported = intlAny.supportedValuesOf('timeZone');
    }
  } catch {
    supported = [];
  }

  const uniqueSet = new Set<string>([
    'Asia/Jakarta',
    'Asia/Makassar',
    'Asia/Jayapura',
    'UTC',
    ...supported,
    ...FALLBACK_IANA_TIMEZONES,
  ]);

  const now = new Date();
  const options: TimezoneOption[] = Array.from(uniqueSet)
    .filter((tz) => Boolean(tz && tz.length <= 64))
    .map((tz) => {
      const { offsetStr, offsetMinutes } = computeUtcOffset(tz, now);
      return {
        id: tz,
        label: `${tz} (${offsetStr})`,
        offsetMinutes,
      };
    })
    .sort((a, b) => {
      if (a.offsetMinutes !== b.offsetMinutes) {
        return a.offsetMinutes - b.offsetMinutes;
      }
      return a.id.localeCompare(b.id);
    });

  cachedTimezones = options;
  return options;
}
