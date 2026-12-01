// Local storage in the browser's built-in database (IndexedDB).
// Stores: "poems", "venues" (publishers), "packs" (one record each) and "meta" (small settings,
// such as when the last backup was downloaded).

const DB_NAME = 'poetry-organiser';
const DB_VERSION = 3; // 2 added venues, 3 added packs

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('poems')) db.createObjectStore('poems', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('venues')) db.createObjectStore('venues', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('packs')) db.createObjectStore('packs', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        // If a newer version of the app opens in another tab, step aside so it can upgrade.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error(
        'The app is open in another Firefox tab with an older version. Close the other tabs of this app, then reload this page.',
      ));
    });
  }
  return dbPromise;
}

// Runs fn inside one transaction and resolves once it has been committed,
// so "saved" really means saved.
async function run(storeName, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result;
    const req = fn(tx.objectStore(storeName));
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const getAllPoems = () => run('poems', 'readonly', (s) => s.getAll());
export const putPoem = (poem) => run('poems', 'readwrite', (s) => s.put(poem));
export const deletePoem = (id) => run('poems', 'readwrite', (s) => s.delete(id));

export const getAllVenues = () => run('venues', 'readonly', (s) => s.getAll());
export const putVenue = (venue) => run('venues', 'readwrite', (s) => s.put(venue));
export const deleteVenue = (id) => run('venues', 'readwrite', (s) => s.delete(id));

export const getAllPacks = () => run('packs', 'readonly', (s) => s.getAll());
export const putPack = (pack) => run('packs', 'readwrite', (s) => s.put(pack));
export const deletePack = (id) => run('packs', 'readwrite', (s) => s.delete(id));

// Used by restore: clears and refills poems, publishers and packs in a single
// transaction, so a failed restore leaves everything untouched.
export async function replaceAll({ poems, venues, packs }) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['poems', 'venues', 'packs'], 'readwrite');
    const stores = { poems: tx.objectStore('poems'), venues: tx.objectStore('venues'), packs: tx.objectStore('packs') };
    for (const [name, records] of Object.entries({ poems, venues, packs })) {
      stores[name].clear();
      for (const r of records) stores[name].put(r);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getMeta(key) {
  const row = await run('meta', 'readonly', (s) => s.get(key));
  return row ? row.value : undefined;
}
export const setMeta = (key, value) => run('meta', 'readwrite', (s) => s.put({ key, value }));
