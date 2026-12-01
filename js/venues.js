// Publisher data: creating, cleaning up, describing and filtering.
// (Called "venues" in the code and stored data, "publishers" on screen.)
// No browser storage or page code here, so it is easy to test.

// Difficulty of getting in (stored as 1–3; 1 = Hard, the most prestigious).
export const TIERS = [
  { value: 1, label: 'Hard', description: 'Hardest to get into, most prestigious' },
  { value: 2, label: 'Medium', description: 'Medium difficulty and prestige' },
  { value: 3, label: 'Easy', description: 'Easier to get into, less prestigious' },
];

export function newVenue() {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: '',
    link: '',
    tier: 0,              // difficulty: 0 = not set, else 1–3 (1 = Hard)
    responseDays: null,   // stated response time in days, or null
    windowOpen: '',       // 'MM-DD', repeating every year; '' = not set
    windowClose: '',      // (no window = Closed)
    simultaneous: false,  // accepts simultaneous submissions
    reprints: false,      // accepts previously published work
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

// Today's date as 'YYYY-MM-DD' in local time, so string comparison works.
export const todayISO = (d = new Date()) => d.toLocaleDateString('en-CA');

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// Feb allows 29 so a leap-day date can be entered; it's treated as 28 Feb in other years.
export const daysInMonth = (month) => [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

// Window dates are a day and month that repeat every year: 'MM-DD'.
// Older records stored a full 'YYYY-MM-DD'; only the day and month are kept.
export function monthDay(value) {
  const m = /^(?:\d{4}-)?(\d{2})-(\d{2})$/.exec(value || '');
  if (!m) return '';
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(month)) return '';
  return `${m[1]}-${m[2]}`;
}

// 'MM-DD' -> "1 Jul"
export function formatMonthDay(md) {
  const [month, day] = md.split('-').map(Number);
  return `${day} ${MONTH_NAMES[month - 1].slice(0, 3)}`;
}

// Same day N calendar months later, e.g. 2026-12-01 + 1 -> 2027-01-01.
// If that month is shorter (31 Jan + 1), it lands on the month's last day (28/29 Feb).
export function addMonths(iso, n) {
  const [y, m, day] = iso.split('-').map(Number);
  const target = new Date(y, m - 1 + n, 1, 12);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return todayISO(target);
}

// A window opening within this many months counts as "Opening soon".
export const SOON_MONTHS = 1;

// Where the publisher's submission window stands today. Windows repeat every
// year and may run across New Year (e.g. 15 Nov – 15 Jan).
// state: 'open'   – open today
//        'soon'   – opens within the next month
//        'closed' – no window entered, or it opens more than a month away
//                   (its opening date is still shown, e.g. "Opens 1 Jul")
export function windowStatus(venue, today = todayISO()) {
  const open = monthDay(venue.windowOpen);
  const close = monthDay(venue.windowClose);
  if (!open || !close) return { state: 'closed', text: 'Closed' };
  if (open === '01-01' && close === '12-31') return { state: 'open', text: 'Open all year' };

  const year = Number(today.slice(0, 4));
  const now = today.slice(5); // 'MM-DD'
  const isOpen = close >= open
    ? now >= open && now <= close
    : now >= open || now <= close; // runs across New Year
  if (isOpen) return { state: 'open', text: `Open until ${formatMonthDay(close)}` };

  const nextOpen = `${open > now ? year : year + 1}-${open}`;
  const state = nextOpen <= addMonths(today, SOON_MONTHS) ? 'soon' : 'closed';
  return { state, text: `Opens ${formatMonthDay(open)}` };
}

// The short facts shown on one line in the list, in words.
export function venueFacts(venue, today = todayISO()) {
  const facts = [windowStatus(venue, today).text];
  if (venue.responseDays != null) facts.push(`Replies in ~${venue.responseDays} days`);
  facts.push(venue.simultaneous ? 'Simultaneous OK' : 'No simultaneous');
  facts.push(venue.reprints ? 'Previously published OK' : 'No previously published');
  return facts;
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// filters: { query, tier (difficulty, 0 = any), window: 'open' | 'soon' | 'closed' | 'any' }
// Sorted by difficulty (Hard first, not set last), then name.
export function filterVenues(venues, filters, today = todayISO()) {
  const terms = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  return venues
    .filter((v) => {
      if (filters.tier && v.tier !== filters.tier) return false;
      if (filters.window !== 'any' && windowStatus(v, today).state !== filters.window) return false;
      if (terms.length) {
        const haystack = [v.name, v.link, v.notes].join('\n').toLowerCase();
        if (!terms.every((t) => haystack.includes(t))) return false;
      }
      return true;
    })
    .sort((a, b) => (a.tier || 9) - (b.tier || 9) || collator.compare(a.name, b.name));
}

// "journal.org/submit" -> "https://journal.org/submit", for opening the link.
export function linkHref(link) {
  const t = link.trim();
  if (!t) return '';
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
}

// Cleans up a venue read from a backup file.
export function normaliseVenue(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('A publisher in the file is not in the expected format.');
  const str = (v) => (typeof v === 'string' ? v : '');
  const yesNo = (v) => v === true; // unticked or unknown counts as no
  const now = new Date().toISOString();
  const days = Number(raw.responseDays);
  return {
    id: str(raw.id) || crypto.randomUUID(),
    name: str(raw.name).trim(),
    link: str(raw.link).trim(),
    tier: [1, 2, 3].includes(raw.tier) ? raw.tier : 0,
    responseDays: raw.responseDays != null && Number.isInteger(days) && days >= 0 ? days : null,
    windowOpen: monthDay(str(raw.windowOpen)),
    windowClose: monthDay(str(raw.windowClose)),
    simultaneous: yesNo(raw.simultaneous),
    reprints: yesNo(raw.reprints),
    notes: str(raw.notes),
    createdAt: str(raw.createdAt) || now,
    updatedAt: str(raw.updatedAt) || now,
  };
}
