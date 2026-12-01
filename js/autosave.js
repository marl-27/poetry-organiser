// Saves a record a moment after you stop editing, one save at a time.
// Used by the poem, publisher and submission pages.
// With manualFirstSave, a new record is only stored when save({ force: true })
// is called (the Save button); after that, edits save automatically.
//
//   isNew        true for a record that isn't in storage yet
//   hasContent() false while the record is still completely empty
//   collect()    reads the fields and returns the record to save (a copy)
//   write(rec)   stores it (returns a promise)
//   remove()     deletes it (used when you leave a record you've emptied)
//   onSaved(rec, { wasNew, leaving })   after each successful save
//   onStatus(text) / onError(err)      for the small status line

export function createAutosave({ isNew, hasContent, collect, write, remove, onSaved, onStatus, onError, delay = 700, manualFirstSave = false }) {
  let fresh = isNew;
  let timer = null;
  let pending = false;
  let leaving = false;
  let chain = Promise.resolve();

  function schedule(ms = delay) {
    pending = true;
    clearTimeout(timer);
    if (fresh && manualFirstSave) return; // waits for the Save button
    if (!fresh || hasContent()) onStatus('Editing…');
    timer = setTimeout(save, ms);
  }

  function save({ force = false } = {}) {
    clearTimeout(timer);
    timer = null;
    if (fresh && manualFirstSave && !force) return chain; // not until Save is clicked
    if (!pending && !force) return chain;
    pending = false;
    if (fresh && !hasContent()) return chain; // don't create empty records

    const wasNew = fresh;
    fresh = false;
    const record = collect();
    onStatus('Saving…');
    chain = chain
      .then(() => write(record))
      .then(() => {
        if (!pending) onStatus('All changes saved');
        onSaved(record, { wasNew, leaving });
      })
      .catch((err) => {
        pending = true;
        onStatus('');
        onError(err);
      });
    return chain;
  }

  // Called before leaving the page (and when the window is hidden).
  async function flush(opts) {
    if (opts?.leaving) leaving = true;
    if (fresh && manualFirstSave) return; // an unsaved new record isn't kept
    await save();
    if (leaving && !fresh && !hasContent()) await remove();
  }

  // Stops any pending save, e.g. before deleting.
  function cancel() {
    clearTimeout(timer);
    pending = false;
    return chain;
  }

  return { schedule, save, flush, cancel, hasPending: () => pending, isNew: () => fresh };
}

// Text boxes grow to fit their contents, like a page.
export function autoGrow(textarea) {
  const fit = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
  };
  textarea.addEventListener('input', fit);
  return fit;
}
