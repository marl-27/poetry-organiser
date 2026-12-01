// Poem data: creating, cleaning up, searching, sorting and copying.
// No browser storage or page code here, so it is easy to test.

export function newPoem() {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: '',
    text: '',
    stars: 0, // 0 = not rated yet, otherwise 1–5
    tags: [],
    notes: '',
    credits: [], // publication credits; any credit means "published"
    createdAt: now,
    updatedAt: now,
  };
}

// "Environmental,  grief , environmental" -> ["environmental", "grief"]
export function parseTags(input) {
  const tags = input
    .split(',')
    .map((t) => t.trim().toLowerCase().replace(/\s+/g, ' '))
    .filter(Boolean);
  return [...new Set(tags)];
}

// One credit per line, blank lines ignored.
export function parseLines(input) {
  return input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

export const isPublished = (poem) => poem.credits.length > 0;

// e.g. "Out ×3 · Never published". outCount = how many waiting packs it's in.
export function statusLine(poem, outCount = 0) {
  const n = poem.credits.length;
  const published = n === 0 ? 'Never published' : n === 1 ? 'Published (1 credit)' : `Published (${n} credits)`;
  return outCount ? `Out ×${outCount} · ${published}` : published;
}

export function allTags(poems) {
  const set = new Set(poems.flatMap((p) => p.tags));
  return [...set].sort(collator.compare);
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function sortPoems(poems, sort) {
  const byTitle = (a, b) => collator.compare(a.title, b.title);
  const compare =
    sort === 'title'
      ? byTitle
      : sort === 'added'
        ? (a, b) => b.createdAt.localeCompare(a.createdAt) || byTitle(a, b)
        : (a, b) => b.stars - a.stars || byTitle(a, b); // 'stars', highest first
  return [...poems].sort(compare);
}

// filters: { query, stars (0 = any, else exactly that rating), tag, published: 'all' | 'published' | 'unpublished', sort }
// Search matches title, tags and poem text. Several words must all appear.
export function filterAndSort(poems, filters) {
  const terms = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = poems.filter((p) => {
    if (filters.stars && p.stars !== filters.stars) return false;
    if (filters.tag && !p.tags.includes(filters.tag)) return false;
    if (filters.published === 'published' && !isPublished(p)) return false;
    if (filters.published === 'unpublished' && isPublished(p)) return false;
    if (terms.length) {
      const haystack = [p.title, p.tags.join(' '), p.text].join('\n').toLowerCase();
      if (!terms.every((t) => haystack.includes(t))) return false;
    }
    return true;
  });
  return sortPoems(matching, filters.sort);
}

// One plain-text block: title, blank line, poem; two blank lines between poems.
// Only blank lines at the very start and the end of each poem are trimmed;
// indentation and spacing inside the poem are left exactly as typed.
export function formatForCopy(poems) {
  return poems
    .map((p) => {
      const body = p.text.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/\s+$/, '');
      return `${p.title}\n\n${body}`;
    })
    .join('\n\n\n');
}

// Cleans up a poem read from a backup file, so a damaged or hand-edited
// file can't put bad data into the app.
export function normalisePoem(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('A poem in the file is not in the expected format.');
  const str = (v) => (typeof v === 'string' ? v : '');
  const now = new Date().toISOString();
  return {
    id: str(raw.id) || crypto.randomUUID(),
    title: str(raw.title).trim() || 'Untitled',
    text: str(raw.text),
    stars: Number.isInteger(raw.stars) && raw.stars >= 0 && raw.stars <= 5 ? raw.stars : 0,
    tags: Array.isArray(raw.tags) ? parseTags(raw.tags.filter((t) => typeof t === 'string').join(',')) : [],
    notes: str(raw.notes),
    credits: Array.isArray(raw.credits)
      ? raw.credits.filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim())
      : [],
    createdAt: str(raw.createdAt) || now,
    updatedAt: str(raw.updatedAt) || now,
  };
}
