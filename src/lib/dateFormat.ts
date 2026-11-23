export type PreferredDateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
export type PreferredTimeFormat = '24h' | '12h';

export interface UserDateTimePrefs {
  timezone?: string;
  preferredDateFormat?: PreferredDateFormat;
  preferredTimeFormat?: PreferredTimeFormat;
  language?: string;
}

const PREFS_STORAGE_KEY = 'shortlinku_datetime_prefs_v1';

export function saveLocalDateTimePrefs(prefs: UserDateTimePrefs) {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalDateTimePrefs(): UserDateTimePrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function formatUserDateTime(
  value: string | number | Date | undefined | null,
  prefs?: UserDateTimePrefs,
  opts?: { dateOnly?: boolean }
): string {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);

  const local = loadLocalDateTimePrefs();
  const tz = prefs?.timezone || local.timezone || 'Asia/Jakarta';
  const dateFmt = prefs?.preferredDateFormat || local.preferredDateFormat || 'DD/MM/YYYY';
  const timeFmt = prefs?.preferredTimeFormat || local.preferredTimeFormat || '24h';

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: timeFmt === '12h',
    }).formatToParts(d);

    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const day = get('day');
    const month = get('month');
    const year = get('year');
    const hour = get('hour');
    const minute = get('minute');
    const dayPeriod = get('dayPeriod');

    let dateStr = `${day}/${month}/${year}`;
    if (dateFmt === 'MM/DD/YYYY') dateStr = `${month}/${day}/${year}`;
    else if (dateFmt === 'YYYY-MM-DD') dateStr = `${year}-${month}-${day}`;
    else if (dateFmt === 'DD MMM YYYY') {
      const monthName = new Intl.DateTimeFormat('id-ID', {
        timeZone: tz,
        month: 'short',
      }).format(d);
      dateStr = `${day} ${monthName} ${year}`;
    }

    if (opts?.dateOnly) return dateStr;
    const timeStr = timeFmt === '12h' && dayPeriod ? `${hour}:${minute} ${dayPeriod.toUpperCase()}` : `${hour}:${minute}`;
    return `${dateStr} ${timeStr}`;
  } catch {
    return opts?.dateOnly ? d.toLocaleDateString('id-ID') : d.toLocaleString('id-ID');
  }
}
