// Submission data (called "packs" in the code): the poems sent to one publisher.
// No browser storage or page code here, so it is easy to test.

import { todayISO } from './venues.js';

export const OUTCOMES = [
  { value: 'pending', label: 'Pending' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

export function newPack(poemIds) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    venueId: '',            // the publisher
    sentDate: todayISO(),   // 'YYYY-MM-DD'
    poems: poemIds.map((poemId) => ({ poemId, outcome: 'pending' })),
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

// A pack is "waiting" while any of its poems is still pending.
export const isWaiting = (pack) => pack.poems.some((p) => p.outcome === 'pending');

export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return todayISO(d);
}

// When a reply is expected: date sent + the publisher's stated response time.
export function expectedReply(pack, venue) {
  if (!pack.sentDate || !venue || venue.responseDays == null) return null;
  return addDays(pack.sentDate, venue.responseDays);
}

export function longDate(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// How the pack stands, in words, for its line in the Packs list.
export function packStatus(pack, venue, today = todayISO()) {
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o.value, 0]));
  for (const p of pack.poems) counts[p.outcome] += 1;
  if (!isWaiting(pack)) {
    const parts = [];
    if (counts.accepted) parts.push(`${counts.accepted} accepted`);
    if (counts.declined) parts.push(`${counts.declined} declined`);
    if (counts.withdrawn) parts.push(`${counts.withdrawn} withdrawn`);
    return { state: 'done', text: parts.length ? `Done: ${parts.join(', ')}` : 'Done' };
  }
  const due = expectedReply(pack, venue);
  if (due && due < today) return { state: 'overdue', text: `Reply was due ${longDate(due)}` };
  if (due) return { state: 'waiting', text: `Waiting · reply expected ${longDate(due)}` };
  return { state: 'waiting', text: 'Waiting' };
}

// How many waiting packs each poem is in: Map(poemId -> count).
export function outCounts(packs) {
  const counts = new Map();
  for (const pack of packs) {
    for (const p of pack.poems) {
      if (p.outcome === 'pending') counts.set(p.poemId, (counts.get(p.poemId) ?? 0) + 1);
    }
  }
  return counts;
}

// Every pack a poem has been in, newest first, with that poem's outcome.
export function poemHistory(poemId, packs) {
  return packs
    .filter((pack) => pack.poems.some((p) => p.poemId === poemId))
    .map((pack) => ({ pack, outcome: pack.poems.find((p) => p.poemId === poemId).outcome }))
    .sort((a, b) => b.pack.sentDate.localeCompare(a.pack.sentDate));
}

// After an acceptance: the poem's other submissions to withdraw it from, newest first.
// Pending ones still need doing; withdrawn ones are already done. Accepted and declined are left out.
export function withdrawalList(poemId, packs, exceptPackId = null) {
  return poemHistory(poemId, packs)
    .filter(({ pack, outcome }) => pack.id !== exceptPackId && (outcome === 'pending' || outcome === 'withdrawn'));
}

// Packs list: waiting packs, done packs, or all; newest first.
export function filterPacks(packs, show) {
  return packs
    .filter((pack) => show === 'all' || (show === 'waiting') === isWaiting(pack))
    .sort((a, b) => b.sentDate.localeCompare(a.sentDate) || b.createdAt.localeCompare(a.createdAt));
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OUTCOME_VALUES = OUTCOMES.map((o) => o.value);

// Cleans up a pack read from a backup file.
export function normalisePack(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('A submission in the file is not in the expected format.');
  const str = (v) => (typeof v === 'string' ? v : '');
  const now = new Date().toISOString();
  return {
    id: str(raw.id) || crypto.randomUUID(),
    venueId: str(raw.venueId),
    sentDate: DATE_RE.test(str(raw.sentDate)) ? raw.sentDate : todayISO(),
    poems: Array.isArray(raw.poems)
      ? raw.poems
        .filter((p) => p && typeof p.poemId === 'string')
        .map((p) => ({ poemId: p.poemId, outcome: OUTCOME_VALUES.includes(p.outcome) ? p.outcome : 'pending' }))
      : [],
    notes: str(raw.notes),
    createdAt: str(raw.createdAt) || now,
    updatedAt: str(raw.updatedAt) || now,
  };
}
