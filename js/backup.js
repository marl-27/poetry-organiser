// Backup file format: a single JSON file holding every poem, publisher ("venue") and pack.
// Older files (version 1: poems only; version 2: no packs) still restore.

import { normalisePoem } from './poems.js';
import { normaliseVenue } from './venues.js';
import { normalisePack } from './packs.js';

const FORMAT = 'poetry-organiser-backup';
const VERSION = 3;

export function makeBackupFile({ poems, venues, packs }) {
  const data = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), poems, venues, packs };
  const date = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD
  return {
    filename: `poems-backup-${date}.json`,
    blob: new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  };
}

// Returns { poems, venues, packs, exportedAt } or throws an Error with a plain-English message.
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file couldn't be read. It doesn't look like a backup from this app.");
  }
  if (!data || data.format !== FORMAT || !Array.isArray(data.poems)) {
    throw new Error("This file isn't a backup from this app.");
  }
  if (data.version > VERSION) {
    throw new Error('This backup was made by a newer version of the app and can’t be restored here.');
  }
  return {
    poems: data.poems.map(normalisePoem),
    venues: Array.isArray(data.venues) ? data.venues.map(normaliseVenue) : [],
    packs: Array.isArray(data.packs) ? data.packs.map(normalisePack) : [],
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null,
  };
}
