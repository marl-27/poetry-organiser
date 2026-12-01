// Page code: routing between the Poems grid, the poem card and the Backup page.
// Pages are addressed by the part of the URL after "#", e.g. #/poem/<id>.

import { el, plural } from './dom.js';
import * as db from './db.js';
import {
  newPoem, parseTags, parseLines, statusLine, allTags,
  filterAndSort, sortPoems, formatForCopy,
} from './poems.js';
import { makeBackupFile, parseBackup } from './backup.js';
import { TIERS, newVenue, windowStatus, venueFacts, filterVenues, linkHref, monthDay, MONTH_NAMES, daysInMonth } from './venues.js';
import { createAutosave, autoGrow } from './autosave.js';
import {
  OUTCOMES, newPack, isWaiting, expectedReply, packStatus, outCounts, poemHistory, filterPacks,
  withdrawalList, longDate as packDate,
} from './packs.js';
import { starDisplay, starRating, pillMenu, choiceGroup, searchIcon, plusIcon } from './components.js';

const main = document.getElementById('main');

// Poems are always listed newest first.
const DEFAULT_FILTERS = { query: '', stars: 0, tag: '', published: 'all', out: 'any', sort: 'added' };

// Publishers show only those open now, unless you choose otherwise.
const DEFAULT_VENUE_FILTERS = { query: '', tier: 0, window: 'open' };

const state = {
  poems: [],
  venues: [],
  packs: [],
  packFilter: 'waiting',           // Submissions page: 'waiting' (Active) | 'done' (Past) | 'all'
  newSubmissionPoemIds: null,      // poems for a new, not-yet-saved submission
  venueFilters: { ...DEFAULT_VENUE_FILTERS },
  selected: new Set(),             // ids of ticked cards; kept while moving between pages
  filters: { ...DEFAULT_FILTERS }, // kept while moving between pages
  flash: '',                       // one-off message shown at the top of the next page
  lastBackupAt: null,
};

let currentHash = null;
// Set by the poem page so changes are saved before leaving it.
let flushPending = async () => {};
let hasPending = () => false;
// Set by pages with an unsaved new card: returns false to stay on the page.
let confirmLeave = () => true;

const contents = (poems, venues, packs) => `${plural(poems.length, 'poem')}, ${plural(venues.length, 'publisher')} and ${plural(packs.length, 'submission')}`;
const longDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

init();

async function init() {
  document.querySelector('.skip-link').addEventListener('click', (e) => {
    e.preventDefault(); // the hash is used for pages, so move focus instead
    main.focus();
  });

  try {
    state.poems = await db.getAllPoems();
    state.venues = await db.getAllVenues();
    state.packs = await db.getAllPacks();
    state.lastBackupAt = (await db.getMeta('lastBackupAt')) ?? null;
  } catch (err) {
    main.replaceChildren(
      el('h1', {}, 'The app could not open its storage'),
      el('p', {}, 'Firefox may be in private browsing mode, or storage may be turned off for this site.'),
      el('p', { class: 'muted' }, `Details: ${err?.message || err}`),
    );
    return;
  }

  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('pagehide', () => { flushPending(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushPending(); });
  window.addEventListener('beforeunload', (e) => {
    if (hasPending()) { flushPending(); e.preventDefault(); }
  });
  render(false);
}

async function onHashChange() {
  const target = location.hash;
  if (!confirmLeave()) {
    history.replaceState(null, '', currentHash);
    return;
  }
  await flushPending({ leaving: true });
  if (location.hash !== target) history.replaceState(null, '', target);
  render(true);
}

function render(moveFocus) {
  flushPending = async () => {};
  hasPending = () => false;
  confirmLeave = () => true;
  document.documentElement.classList.remove('has-selection-bar');

  const hash = location.hash || '#/';
  currentHash = hash;

  let view;
  const poemMatch = hash.match(/^#\/poem\/([^/]+)$/);
  const venueMatch = hash.match(/^#\/publisher\/([^/]+)$/);
  const packMatch = hash.match(/^#\/submission\/([^/]+)$/);
  if (hash === '#/' || hash === '#') view = poemsView();
  else if (hash === '#/publishers') view = venuesView();
  else if (hash === '#/publisher/new') view = venueEditorView(null);
  else if (venueMatch) {
    const venue = state.venues.find((v) => v.id === decodeURIComponent(venueMatch[1]));
    view = venue ? venueEditorView(venue) : notFoundView('That publisher could not be found. It may have been deleted.');
  }
  else if (hash === '#/poem/new') view = editorView(null);
  else if (poemMatch) {
    const poem = state.poems.find((p) => p.id === decodeURIComponent(poemMatch[1]));
    view = poem ? editorView(poem) : notFoundView('That poem could not be found. It may have been deleted.');
  } else if (hash === '#/submissions') view = packsView();
  else if (hash === '#/submission/new') {
    view = state.newSubmissionPoemIds?.length
      ? packEditorView(null)
      : notFoundView('To start a submission, tick poems on the Poems page and choose Create submission.');
  } else if (packMatch) {
    const pack = state.packs.find((p) => p.id === decodeURIComponent(packMatch[1]));
    view = pack ? packEditorView(pack) : notFoundView('That submission could not be found. It may have been deleted.');
  } else if (hash === '#/backup') view = backupView();
  else view = notFoundView('That page does not exist.');

  main.replaceChildren(view.node);
  setPageTitle(view.title);
  updateNav(hash);
  view.afterRender?.();
  if (moveFocus) {
    (view.focusTarget ?? main.querySelector('h1'))?.focus();
    window.scrollTo(0, 0);
  }
}

function setPageTitle(title) {
  document.title = `${title} – Poetry Organiser`;
}

// Highlights the section you're in: poem pages count as Poems, publisher pages as Publishers.
function updateNav(hash) {
  const section = hash.startsWith('#/poem') ? '#/' : hash.startsWith('#/publisher') ? '#/publishers' : hash.startsWith('#/submission') ? '#/submissions' : hash;
  for (const a of document.querySelectorAll('[data-route]')) {
    if (a.dataset.route === hash) a.setAttribute('aria-current', 'page');
    else if (a.dataset.route === section) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
}

// The Save button for a new card. Once it's saved, the button goes and
// later edits save automatically.
function saveButton(onclick) {
  return el('button', { type: 'button', class: 'primary', onclick }, 'Save');
}

// Changes the address of the current page without reloading it,
// e.g. once a new poem has been saved and has an id.
function heading(text, extra = {}) {
  return el('h1', { tabindex: '-1', ...extra }, text);
}

function takeFlash() {
  if (!state.flash) return null;
  const p = el('p', { class: 'flash', role: 'status' }, state.flash);
  state.flash = '';
  return p;
}

function newPoemButton() {
  return el('a', { href: '#/poem/new', class: 'button primary' }, plusIcon(), 'New poem');
}

function notFoundView(message) {
  return {
    title: 'Not found',
    node: el('div', { class: 'panel' }, heading('Not found'), el('p', {}, message), el('p', {}, el('a', { href: '#/' }, 'Go to your poems'))),
  };
}

/* ---------------- Backup age ---------------- */

function daysSince(iso) {
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / 86_400_000);
}

function backupAgeText() {
  if (!state.lastBackupAt) return 'Last backup: never.';
  const d = daysSince(state.lastBackupAt);
  return `Last backup: ${d <= 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`}.`;
}

function backupOverdue() {
  if (state.poems.length === 0 && state.venues.length === 0 && state.packs.length === 0) return false;
  return !state.lastBackupAt || daysSince(state.lastBackupAt) > 7;
}

function backupNotice() {
  const overdue = backupOverdue();
  return el(
    'p',
    { class: overdue ? 'backup-note is-due' : 'backup-note' },
    overdue ? el('strong', {}, 'Backup due. ') : null,
    backupAgeText(), ' ',
    el('a', { href: '#/backup' }, overdue ? 'Download a backup' : 'Backup'),
  );
}

/* ---------------- Poems page (card grid) ---------------- */

function poemsView() {
  const f = state.filters;
  const node = el('div', { class: 'poems-page' },
    el('div', { class: 'page-head' }, heading('Poems'), state.poems.length ? newPoemButton() : null),
    takeFlash());

  if (state.poems.length === 0) {
    node.append(
      el('div', { class: 'empty' },
        el('p', { class: 'empty-title' }, 'No poems yet'),
        el('p', {}, 'Start by adding a poem, or ', el('a', { href: '#/backup' }, 'restore from a backup'), '.'),
        newPoemButton()),
    );
    return { title: 'Poems', node };
  }

  node.append(backupNotice());

  // Search: the main way in.
  const search = el('input', {
    type: 'search', id: 'f-search', class: 'search-input', value: f.query,
    placeholder: 'Search titles, tags and poems', 'aria-label': 'Search poems',
    autocomplete: 'off', spellcheck: 'false',
    oninput: (e) => { f.query = e.target.value; updateResults(); },
    onkeydown: (e) => {
      if (e.key === 'Escape' && search.value) {
        e.preventDefault();
        search.value = '';
        f.query = '';
        updateResults();
      }
    },
  });

  // Filters: small pills under the search.
  const tags = allTags(state.poems);
  if (f.tag && !tags.includes(f.tag)) f.tag = '';

  // Stars: click a star to show only poems with exactly that rating.
  const starFilter = starRating({
    value: f.stars,
    label: 'Show only poems with this rating',
    optionLabel: (n) => `Only ${n}-star poems`,
    onChange: (n) => { f.stars = n; updateResults(); },
  });
  const starFilterBox = el('div', { class: 'star-filter' }, starFilter);
  const tagPill = pillMenu({
    name: 'Tag', value: f.tag, defaultValue: '',
    options: [['', 'Any tag'], ...tags.map((t) => [t, t])],
    onChange: (v) => { f.tag = v; updateResults(); },
  });
  const publishedPill = pillMenu({
    name: 'Published', value: f.published, defaultValue: 'all',
    options: [['all', 'All'], ['unpublished', 'Unpublished'], ['published', 'Published']],
    onChange: (v) => { f.published = v; updateResults(); },
  });
  const outPill = pillMenu({
    name: 'Status', value: f.out, defaultValue: 'any',
    options: [['any', 'All'], ['out', 'Currently out'], ['in', 'Not out']],
    onChange: (v) => { f.out = v; updateResults(); },
  });
  const clearFilters = el('button', {
    type: 'button', class: 'text-button',
    onclick: () => {
      Object.assign(f, { query: '', stars: 0, tag: '', published: 'all', out: 'any' });
      search.value = '';
      starFilter.setValue(0); tagPill.setValue(''); publishedPill.setValue('all'); outPill.setValue('any');
      updateResults();
      search.focus();
    },
  }, 'Clear filters');
  const count = el('p', { class: 'result-count', role: 'status' });

  node.append(
    el('section', { class: 'finder', 'aria-label': 'Find poems' },
      el('div', { class: 'search', role: 'search' }, searchIcon(), search),
      el('div', { class: 'filter-row' },
        starFilterBox, tagPill, publishedPill, outPill, clearFilters,
        el('span', { class: 'spacer' }),
        count)),
  );

  // Selection bar: appears at the bottom of the window once a card is ticked.
  const selCount = el('p', { class: 'selection-count' });
  const copyStatus = el('div', { class: 'copy-status', role: 'status' });
  const packBtn = el('button', { type: 'button', class: 'primary', onclick: () => createSubmission() }, 'Create submission');
  const copyBtn = el('button', { type: 'button', onclick: () => copySelected() }, 'Copy poems');
  const clearSel = el('button', {
    type: 'button', class: 'text-button',
    onclick: () => {
      state.selected.clear();
      updateResults();
      search.focus();
    },
  }, 'Clear selection');
  const bar = el('section', { class: 'selection-bar', 'aria-label': 'Selected poems', hidden: true },
    el('div', { class: 'selection-row' }, selCount,
      el('div', { class: 'selection-actions' }, packBtn, copyBtn, clearSel)),
    copyStatus);

  // Results
  const grid = el('ul', { class: 'card-grid', 'aria-labelledby': 'results-heading' });
  const noMatches = el('p', { class: 'no-matches', hidden: true }, 'No poems match. Try another search, or clear the filters.');
  node.append(bar, el('h2', { id: 'results-heading', class: 'sr-only' }, 'Poems found'), grid, noMatches);

  let shownIds = new Set();
  const out = outCounts(state.packs);

  function updateResults() {
    const shown = filterAndSort(state.poems, f)
      .filter((p) => f.out === 'any' || (f.out === 'out') === out.has(p.id));
    shownIds = new Set(shown.map((p) => p.id));
    const total = state.poems.length;
    count.textContent = shown.length === total ? plural(total, 'poem') : `${shown.length} of ${total}`;
    grid.replaceChildren(...shown.map((p) => card(p, onToggle, out.get(p.id) ?? 0)));
    noMatches.hidden = shown.length > 0;
    clearFilters.hidden = !(f.query || f.stars || f.tag || f.published !== 'all' || f.out !== 'any');
    updateSelection();
  }

  function onToggle(id, checked, li) {
    if (checked) state.selected.add(id); else state.selected.delete(id);
    li.classList.toggle('is-selected', checked);
    copyStatus.replaceChildren();
    updateSelection();
  }

  function updateSelection() {
    const n = state.selected.size;
    const hidden = [...state.selected].filter((id) => !shownIds.has(id)).length;
    selCount.textContent = `${plural(n, 'poem')} selected${hidden ? ` (${hidden} hidden by filters)` : ''}`;
    bar.hidden = n === 0;
    document.documentElement.classList.toggle('has-selection-bar', n > 0);
  }

  // Selected poems in the current order, including any the filters are hiding.
  const selectedPoems = () => sortPoems(state.poems.filter((p) => state.selected.has(p.id)), f.sort);

  const copySelected = () => copyPoems(selectedPoems(), copyStatus);

  // Opens a new submission with the ticked poems; it's kept once you click Save there.
  function createSubmission() {
    state.newSubmissionPoemIds = selectedPoems().map((p) => p.id);
    location.hash = '#/submission/new';
  }

  updateResults();
  return { title: 'Poems', node };
}

// Copies poems as one plain-text block and says so in statusEl.
// If the browser blocks copying, shows the text selected, ready for Cmd+C.
async function copyPoems(poems, statusEl) {
  const text = formatForCopy(poems);
  try {
    await navigator.clipboard.writeText(text);
    statusEl.replaceChildren(el('p', {}, `Copied ${plural(poems.length, 'poem')}. Paste with Cmd+V.`));
  } catch {
    const area = el('textarea', { class: 'copy-fallback', rows: '6', readonly: true, 'aria-label': 'Poems as plain text' });
    area.value = text;
    statusEl.replaceChildren(
      el('p', {}, 'Firefox didn’t allow automatic copying. The text is selected below: press Cmd+C to copy it.'),
      area,
    );
    area.focus();
    area.select();
  }
}

function previewOf(text) {
  return text.replace(/^(?:[ \t]*\r?\n)+/, '').split(/\r?\n/).slice(0, 3).join('\n').replace(/\s+$/, '');
}

function card(poem, onToggle, outCount) {
  const title = poem.title || 'Untitled';
  const selected = state.selected.has(poem.id);
  const li = el('li', { class: selected ? 'card is-selected' : 'card' });
  const checkbox = el('input', {
    type: 'checkbox', class: 'card-check', checked: selected, 'aria-label': `Select “${title}”`,
    onchange: (e) => onToggle(poem.id, e.target.checked, li),
  });
  const preview = previewOf(poem.text);
  li.append(...[
    el('div', { class: 'card-head' },
      el('h3', {}, el('a', { class: 'card-link', href: `#/poem/${encodeURIComponent(poem.id)}` }, title)),
      checkbox),
    preview ? el('p', { class: 'card-preview' }, preview) : null,
    el('div', { class: 'card-foot' },
      starDisplay(poem.stars),
      poem.tags.length ? el('ul', { class: 'tags', 'aria-label': 'Tags' }, poem.tags.map((t) => el('li', {}, t))) : null,
      el('p', { class: 'card-status' }, statusLine(poem, outCount))),
  ].filter(Boolean));
  return li;
}

/* ---------------- Poem page: one large card, saved automatically ---------------- */

function editorView(existing) {
  const isNew = !existing;
  const draft = existing ? structuredClone(existing) : newPoem();
  const usedTags = allTags(state.poems);

  const h1 = heading(existing ? draft.title || 'Untitled' : 'New poem', { class: 'sr-only' });

  const title = el('input', {
    type: 'text', class: 'title-input', value: draft.title, placeholder: 'Untitled',
    'aria-label': 'Title', autocomplete: 'off',
  });

  const tags = el('input', {
    type: 'text', id: 'p-tags', class: 'prop-input', value: draft.tags.join(', '),
    placeholder: 'Empty', autocomplete: 'off', 'aria-describedby': 'p-tags-help',
  });
  const credits = el('textarea', { id: 'p-credits', class: 'prop-input', rows: '1', placeholder: 'Empty', 'aria-describedby': 'p-credits-help' });
  credits.value = draft.credits.join('\n');
  const notes = el('textarea', { id: 'p-notes', class: 'prop-input', rows: '1', placeholder: 'Empty' });
  notes.value = draft.notes;

  const text = el('textarea', {
    class: 'poem-text', rows: '8', wrap: 'off', spellcheck: 'true',
    placeholder: 'Write or paste your poem…', 'aria-label': 'Poem', 'aria-describedby': 'p-text-help',
  });
  text.value = draft.text;

  const stars = starRating({
    value: draft.stars,
    labelledBy: 'p-stars-label',
    note: (n) => (n ? null : { text: 'Not rated yet' }),
    onChange: () => scheduleSave(0),
  });

  const addedRow = el('div', { class: 'prop', hidden: isNew },
    el('span', { class: 'prop-label' }, 'Added'),
    el('span', { class: 'prop-value prop-static' }, longDate(draft.createdAt)));

  const saveStatus = el('p', { class: 'save-status' }, existing ? 'All changes saved' : '');
  const saveError = el('p', { class: 'save-error', role: 'alert' });
  const deleteBtn = el('button', { type: 'button', class: 'text-button danger', hidden: isNew, onclick: onDelete }, 'Delete poem');
  const saveBtn = saveButton(async () => {
    if (!title.value.trim()) {
      saveError.textContent = 'Give the poem a title first.';
      title.focus();
      return;
    }
    await autosave.save({ force: true });
  });
  saveBtn.hidden = !isNew;

  const prop = (labelNode, control, help) =>
    el('div', { class: 'prop' }, labelNode, el('div', { class: 'prop-value' }, control, help));

  const cardNode = el('article', { class: 'poem-card', 'aria-labelledby': 'poem-h1' },
    title,
    el('div', { class: 'props' },
      prop(el('span', { class: 'prop-label', id: 'p-stars-label' }, 'Stars'), stars),
      prop(el('label', { class: 'prop-label', for: 'p-tags' }, 'Tags'), tags,
        el('p', { class: 'prop-help', id: 'p-tags-help' },
          'Separate tags with commas.', usedTags.length ? ` Your tags: ${usedTags.join(', ')}.` : '')),
      prop(el('label', { class: 'prop-label', for: 'p-credits' }, 'Published in'), credits,
        el('p', { class: 'prop-help', id: 'p-credits-help' },
          'One credit per line, e.g. “The Rialto, issue 98, 2025”. Leave empty if never published.')),
      prop(el('label', { class: 'prop-label', for: 'p-notes' }, 'Notes'), notes),
      addedRow),
    text,
    el('div', { class: 'poem-card-foot' },
      el('p', { class: 'muted small', id: 'p-text-help' },
        'Line breaks and spacing are kept exactly as typed. Tab moves to the next field, so indent with spaces.'),
      el('div', { class: 'foot-row' }, saveBtn, saveStatus, deleteBtn),
      saveError),
  );
  h1.id = 'poem-h1';

  const growers = [credits, notes, text].map(autoGrow);

  function hasContent() {
    return Boolean(title.value.trim() || text.value.trim() || tags.value.trim() || credits.value.trim() || notes.value.trim() || stars.value());
  }

  const autosave = createAutosave({
    isNew,
    manualFirstSave: true,
    hasContent,
    collect: () => {
      Object.assign(draft, {
        title: title.value.trim(),
        text: text.value, // exactly as typed
        stars: stars.value(),
        tags: parseTags(tags.value),
        credits: parseLines(credits.value),
        notes: notes.value,
        updatedAt: new Date().toISOString(),
      });
      return structuredClone(draft);
    },
    write: (poem) => db.putPoem(poem),
    remove: async () => {
      // A poem emptied of everything isn't worth keeping as a blank card.
      await db.deletePoem(draft.id);
      state.poems = state.poems.filter((p) => p.id !== draft.id);
      state.selected.delete(draft.id);
    },
    onSaved: (poem, { wasNew, leaving }) => {
      const i = state.poems.findIndex((p) => p.id === poem.id);
      if (i === -1) state.poems.push(poem); else state.poems[i] = poem;
      saveError.textContent = '';
      h1.textContent = poem.title || 'Untitled';
      setPageTitle(poem.title || 'Untitled');
      if (wasNew) {
        saveBtn.hidden = true;
        deleteBtn.hidden = false;
        addedRow.hidden = false;
        // Saving a new poem takes you back to the Poems page, unless you're already leaving.
        if (!leaving) {
          state.flash = `Saved “${poem.title || 'Untitled'}”.`;
          location.replace('#/');
        }
      }
      requestPersistenceOnce();
    },
    onStatus: (t) => { saveStatus.textContent = t; },
    onError: (err) => { saveError.textContent = `Couldn’t save: ${err?.message || err}. Your text is still here; try again in a moment.`; },
  });
  const scheduleSave = (ms) => autosave.schedule(ms);

  for (const input of [title, tags, credits, notes, text]) {
    input.addEventListener('input', () => scheduleSave());
    input.addEventListener('blur', () => { if (autosave.hasPending()) autosave.save(); });
  }
  // Enter in the title moves on to the poem, as in a document.
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); text.focus(); }
  });

  flushPending = (opts) => autosave.flush(opts);
  hasPending = () => autosave.hasPending();
  confirmLeave = () => !(autosave.isNew() && hasContent())
    || confirm('Leave without saving? This new poem won’t be kept.');

  async function onDelete() {
    const name = draft.title || 'Untitled';
    const inPacks = poemHistory(draft.id, state.packs).length;
    const packNote = inPacks ? ` It’s in ${plural(inPacks, 'submission')}, which will show it as a deleted poem.` : '';
    if (!confirm(`Delete “${name}”?${packNote} This can’t be undone, except by restoring a backup that includes it.`)) return;
    await autosave.cancel();
    try {
      await db.deletePoem(draft.id);
    } catch (err) {
      saveError.textContent = `Couldn’t delete: ${err?.message || err}`;
      return;
    }
    state.poems = state.poems.filter((p) => p.id !== draft.id);
    state.selected.delete(draft.id);
    state.flash = `Deleted “${name}”.`;
    location.hash = '#/';
  }

  const node = el('div', { class: 'poem-page' },
    el('div', { class: 'poem-page-head' },
      el('a', { href: '#/', class: 'back-link' }, '← Poems'),
      newPoemButton()),
    takeFlash(),
    h1,
    cardNode,
    existing ? submissionHistory(draft.id) : null);

  return {
    title: existing ? draft.title || 'Untitled' : 'New poem',
    node,
    afterRender: () => growers.forEach((fit) => fit()),
    focusTarget: existing ? h1 : title,
  };
}

/* ---------------- Publishers page (one line per publisher) ---------------- */

function newVenueButton() {
  return el('a', { href: '#/publisher/new', class: 'button primary' }, plusIcon(), 'New publisher');
}

// Difficulty colour always comes with its text label, so colour is never the only clue.
function tierBadge(tier) {
  const t = TIERS.find((x) => x.value === tier);
  if (!t) return el('span', { class: 'tier-badge tier-none' }, 'Not set', el('span', { class: 'sr-only' }, ' difficulty'));
  return el('span', { class: `tier-badge tier-${t.value}` }, t.label, el('span', { class: 'sr-only' }, ' difficulty'));
}

function venuesView() {
  const f = state.venueFilters;
  const node = el('div', { class: 'venues-page' },
    el('div', { class: 'page-head' }, heading('Publishers'), state.venues.length ? newVenueButton() : null),
    takeFlash());

  if (state.venues.length === 0) {
    node.append(
      el('div', { class: 'empty' },
        el('p', { class: 'empty-title' }, 'No publishers yet'),
        el('p', {}, 'Add the journals you submit to, with their difficulty, response time and submission window.'),
        newVenueButton()),
    );
    return { title: 'Publishers', node };
  }

  const search = el('input', {
    type: 'search', class: 'search-input', value: f.query,
    placeholder: 'Search publishers', 'aria-label': 'Search publishers', autocomplete: 'off', spellcheck: 'false',
    oninput: (e) => { f.query = e.target.value; update(); },
    onkeydown: (e) => {
      if (e.key === 'Escape' && search.value) {
        e.preventDefault();
        search.value = '';
        f.query = '';
        update();
      }
    },
  });
  const tierPill = pillMenu({
    name: 'Difficulty', value: String(f.tier), defaultValue: '0',
    options: [['0', 'Any'], ...TIERS.map((t) => [String(t.value), t.label])],
    onChange: (v) => { f.tier = Number(v); update(); },
  });
  const windowPill = pillMenu({
    name: 'Window', value: f.window, defaultValue: 'open', valueOnly: true,
    options: [['open', 'Open now'], ['soon', 'Opening soon'], ['closed', 'Closed'], ['any', 'All']],
    onChange: (v) => { f.window = v; update(); },
  });
  const clearFilters = el('button', {
    type: 'button', class: 'text-button',
    onclick: () => {
      Object.assign(f, DEFAULT_VENUE_FILTERS);
      search.value = '';
      tierPill.setValue('0');
      windowPill.setValue('open');
      update();
      search.focus();
    },
  }, 'Clear filters');
  const count = el('p', { class: 'result-count', role: 'status' });

  const list = el('ul', { class: 'venue-list', 'aria-labelledby': 'venue-results' });
  const noMatches = el('p', { class: 'no-matches', hidden: true }, 'No publishers match. Try another search, or clear the filters.');

  node.append(
    el('section', { class: 'finder', 'aria-label': 'Find publishers' },
      el('div', { class: 'search', role: 'search' }, searchIcon(), search),
      el('div', { class: 'filter-row' }, tierPill, windowPill, clearFilters, el('span', { class: 'spacer' }), count)),
    el('h2', { id: 'venue-results', class: 'sr-only' }, 'Publishers found'),
    list, noMatches,
  );

  function update() {
    const shown = filterVenues(state.venues, f);
    const total = state.venues.length;
    count.textContent = shown.length === total ? plural(total, 'publisher') : `${shown.length} of ${total}`;
    const active = activeVenueIds();
    list.replaceChildren(...shown.map((v) => venueRow(v, active.has(v.id))));
    list.hidden = shown.length === 0;
    noMatches.hidden = shown.length > 0;
    clearFilters.hidden = !(f.query || f.tier || f.window !== 'open');
  }

  update();
  return { title: 'Publishers', node };
}

function venueRow(venue, submitted) {
  const status = windowStatus(venue);
  const [windowText, ...rest] = venueFacts(venue);
  return el('li', { class: 'venue-row' },
    tierBadge(venue.tier),
    el('span', { class: 'venue-name' },
      el('a', { class: 'venue-link', href: `#/publisher/${encodeURIComponent(venue.id)}` }, venue.name || 'Unnamed publisher'),
      submitted ? submittedPill() : null),
    el('span', { class: 'venue-facts' },
      el('span', { class: `window-text is-${status.state}` }, windowText),
      rest.map((fact) => [el('span', { class: 'dot', 'aria-hidden': 'true' }, ' · '), fact])));
}

/* ---------------- Publisher page: one large card, saved automatically ---------------- */

// Two small dropdowns (day, month) for a date that repeats every year.
// value() is 'MM-DD', or '' until both are chosen.
function dayMonthPicker(idPrefix, word, value) {
  const [m0, d0] = value ? value.split('-').map(Number) : [0, 0];
  const day = el('select', { id: `${idPrefix}-day`, class: 'prop-input dm-select', 'aria-label': `${word} day` },
    el('option', { value: '' }, 'Day'),
    Array.from({ length: 31 }, (_, i) => el('option', { value: String(i + 1) }, String(i + 1))));
  const month = el('select', { id: `${idPrefix}-month`, class: 'prop-input dm-select', 'aria-label': `${word} month` },
    el('option', { value: '' }, 'Month'),
    MONTH_NAMES.map((n, i) => el('option', { value: String(i + 1) }, n)));
  day.value = d0 ? String(d0) : '';
  month.value = m0 ? String(m0) : '';

  // Only offer days that exist in the chosen month.
  const fitDays = () => {
    const max = daysInMonth(Number(month.value) || 1);
    for (const opt of day.options) if (opt.value) opt.disabled = Number(opt.value) > max;
    if (Number(day.value) > max) day.value = String(max);
  };
  month.addEventListener('change', fitDays);
  fitDays();

  const pad = (n) => String(n).padStart(2, '0');
  return {
    node: el('span', { class: 'dm-picker' }, day, month),
    selects: [day, month],
    value: () => (day.value && month.value ? `${pad(month.value)}-${pad(day.value)}` : ''),
    partial: () => Boolean(day.value) !== Boolean(month.value),
    touched: () => Boolean(day.value || month.value),
    clear: () => { day.value = ''; month.value = ''; fitDays(); },
  };
}

function venueEditorView(existing) {
  const isNew = !existing;
  const draft = existing ? structuredClone(existing) : newVenue();
  const displayName = (v) => v.name || 'Unnamed publisher';

  const h1 = heading(existing ? displayName(draft) : 'New publisher', { class: 'sr-only', id: 'venue-h1' });
  const name = el('input', {
    type: 'text', class: 'title-input', value: draft.name, placeholder: 'Publisher name',
    'aria-label': 'Publisher name', autocomplete: 'off',
  });

  const link = el('input', {
    type: 'text', id: 'v-link', class: 'prop-input', value: draft.link, placeholder: 'Empty',
    autocomplete: 'off', spellcheck: 'false', inputmode: 'url',
  });
  const openLink = el('a', { class: 'open-link', target: '_blank', rel: 'noopener noreferrer' },
    'Open', el('span', { 'aria-hidden': 'true' }, ' ↗'), el('span', { class: 'sr-only' }, ' (opens in a new tab)'));
  const refreshLink = () => {
    const href = linkHref(link.value);
    openLink.hidden = !href;
    if (href) openLink.href = href;
  };
  refreshLink();

  const tier = choiceGroup({
    value: draft.tier || null,
    labelledBy: 'v-tier-label',
    options: TIERS.map((t) => ({
      value: t.value, label: t.label, className: `tier-${t.value}`,
      ariaLabel: `${t.label}: ${t.description.toLowerCase()}`,
    })),
    onChange: () => autosave.schedule(0),
  });

  const response = el('input', {
    type: 'number', id: 'v-response', class: 'prop-input days-input', min: '0', step: '1', inputmode: 'numeric',
    placeholder: 'Empty', value: draft.responseDays ?? '',
  });

  // Window: a day and month for opening and closing, repeating every year.
  // "Always open" is stored as 1 Jan – 31 Dec. While it's ticked the dates are hidden but kept,
  // so unticking brings them back.
  const wasAlwaysOpen = draft.windowOpen === '01-01' && draft.windowClose === '12-31';
  const opens = dayMonthPicker('v-open', 'Opening', wasAlwaysOpen ? '' : monthDay(draft.windowOpen));
  const closes = dayMonthPicker('v-close', 'Closing', wasAlwaysOpen ? '' : monthDay(draft.windowClose));
  const alwaysOpen = el('input', {
    type: 'checkbox', id: 'v-always', class: 'prop-check', checked: wasAlwaysOpen,
    onchange: () => { refreshWindow(); autosave.schedule(0); },
  });
  const windowValue = () => (alwaysOpen.checked
    ? { windowOpen: '01-01', windowClose: '12-31' }
    : { windowOpen: opens.value(), windowClose: closes.value() });
  const dateFields = el('div', { class: 'window-fields' },
    el('span', { class: 'sub-label', 'aria-hidden': 'true' }, 'Opens'), opens.node,
    el('span', { class: 'sub-label', 'aria-hidden': 'true' }, 'Closes'), closes.node);
  const windowNote = el('p', { class: 'window-note', id: 'v-window-note' });
  const clearWindow = el('button', {
    type: 'button', class: 'text-button clear-window', 'aria-label': 'Clear submission window',
    onclick: () => {
      opens.clear();
      closes.clear();
      refreshWindow();
      autosave.schedule(0);
      opens.selects[0].focus();
    },
  }, 'Clear');
  dateFields.append(clearWindow);
  const refreshWindow = () => {
    dateFields.hidden = alwaysOpen.checked;
    clearWindow.hidden = !(opens.touched() || closes.touched());
    if (alwaysOpen.checked) {
      windowNote.textContent = 'Open all year';
      windowNote.className = 'window-note is-open';
      return;
    }
    if (opens.partial() || closes.partial() || Boolean(opens.value()) !== Boolean(closes.value())) {
      windowNote.textContent = 'Choose a day and month for both opening and closing.';
      windowNote.className = 'window-note is-warning';
      return;
    }
    const status = windowStatus(windowValue());
    windowNote.textContent = status.text;
    windowNote.className = `window-note is-${status.state}`;
  };
  refreshWindow();

  // Ticked = yes, unticked = no.
  const checkbox = (id, checked) => el('input', {
    type: 'checkbox', id, class: 'prop-check', checked,
    onchange: () => autosave.schedule(0),
  });
  const simultaneous = checkbox('v-sim', draft.simultaneous === true);
  const reprints = checkbox('v-reprints', draft.reprints === true);

  const notes = el('textarea', { id: 'v-notes', class: 'prop-input', rows: '1', placeholder: 'Empty' });
  notes.value = draft.notes;

  const addedRow = el('div', { class: 'prop', hidden: isNew },
    el('span', { class: 'prop-label' }, 'Added'),
    el('span', { class: 'prop-value prop-static' }, longDate(draft.createdAt)));

  const saveStatus = el('p', { class: 'save-status' }, existing ? 'All changes saved' : '');
  const saveError = el('p', { class: 'save-error', role: 'alert' });
  const deleteBtn = el('button', { type: 'button', class: 'text-button danger', hidden: isNew, onclick: onDelete }, 'Delete publisher');
  const saveBtn = saveButton(async () => {
    if (!name.value.trim()) {
      saveError.textContent = 'Give the publisher a name first.';
      name.focus();
      return;
    }
    await autosave.save({ force: true });
  });
  saveBtn.hidden = !isNew;

  const prop = (labelNode, ...value) => el('div', { class: 'prop' }, labelNode, el('div', { class: 'prop-value' }, ...value));
  const label = (forId, text) => el('label', { class: 'prop-label', for: forId }, text);
  const labelSpan = (id, text) => el('span', { class: 'prop-label', id }, text);

  const submitted = existing && activeVenueIds().has(draft.id); // has an active submission
  const cardNode = el('article', { class: 'poem-card venue-card', 'aria-labelledby': 'venue-h1' },
    el('div', { class: 'title-row' }, name, submitted ? submittedPill() : null),
    el('div', { class: 'props' },
      prop(label('v-link', 'Link'), el('div', { class: 'inline-field' }, link, openLink)),
      prop(labelSpan('v-tier-label', 'Difficulty'), tier),
      prop(label('v-response', 'Response time'), el('div', { class: 'inline-field' }, response, el('span', { class: 'muted' }, 'days'))),
      prop(labelSpan('v-window-label', 'Submission window'),
        el('div', { class: 'window-group', role: 'group', 'aria-labelledby': 'v-window-label', 'aria-describedby': 'v-window-note' },
          el('label', { class: 'always-open' }, alwaysOpen, 'Always open'),
          dateFields),
        windowNote),
      prop(label('v-sim', 'Simultaneous submissions?'), simultaneous),
      prop(label('v-reprints', 'Previously published?'), reprints),
      prop(label('v-notes', 'Notes'), notes),
      addedRow),
    el('div', { class: 'poem-card-foot' },
      el('div', { class: 'foot-row' }, saveBtn, saveStatus, deleteBtn),
      saveError),
  );

  const growers = [notes].map(autoGrow);

  // With the Submitted pill, the name box fits its text so the pill sits right after the name.
  const fitName = () => {
    if (!submitted) return;
    const ctx = (fitName.canvas ??= document.createElement('canvas')).getContext('2d');
    const cs = getComputedStyle(name);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const text = name.value || name.placeholder;
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 4;
    name.style.width = `${Math.ceil(ctx.measureText(text).width + pad)}px`;
  };
  name.addEventListener('input', fitName);
  growers.push(fitName);

  function readDays() {
    if (response.value.trim() === '') return null;
    const n = Math.round(Number(response.value));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function hasContent() {
    return Boolean(
      name.value.trim() || link.value.trim() || notes.value.trim() || response.value.trim()
      || opens.value() || closes.value() || alwaysOpen.checked || tier.value() || simultaneous.checked || reprints.checked,
    );
  }

  const autosave = createAutosave({
    isNew,
    manualFirstSave: true,
    hasContent,
    collect: () => {
      Object.assign(draft, {
        name: name.value.trim(),
        link: link.value.trim(),
        tier: tier.value() ?? 0,
        responseDays: readDays(),
        ...windowValue(),
        simultaneous: simultaneous.checked,
        reprints: reprints.checked,
        notes: notes.value,
        updatedAt: new Date().toISOString(),
      });
      return structuredClone(draft);
    },
    write: (venue) => db.putVenue(venue),
    remove: async () => {
      await db.deleteVenue(draft.id);
      state.venues = state.venues.filter((v) => v.id !== draft.id);
    },
    onSaved: (venue, { wasNew, leaving }) => {
      const i = state.venues.findIndex((v) => v.id === venue.id);
      if (i === -1) state.venues.push(venue); else state.venues[i] = venue;
      saveError.textContent = '';
      h1.textContent = displayName(venue);
      setPageTitle(displayName(venue));
      if (wasNew) {
        saveBtn.hidden = true;
        deleteBtn.hidden = false;
        addedRow.hidden = false;
        // Saving a new publisher takes you back to the Publishers page.
        if (!leaving) {
          state.flash = `Saved “${displayName(venue)}”.`;
          location.replace('#/publishers');
        }
      }
      requestPersistenceOnce();
    },
    onStatus: (t) => { saveStatus.textContent = t; },
    onError: (err) => { saveError.textContent = `Couldn’t save: ${err?.message || err}. Your changes are still here; try again in a moment.`; },
  });

  for (const input of [name, link, response, ...opens.selects, ...closes.selects, notes]) {
    input.addEventListener('input', () => autosave.schedule());
    input.addEventListener('change', () => autosave.schedule());
    input.addEventListener('blur', () => { if (autosave.hasPending()) autosave.save(); });
  }
  link.addEventListener('input', refreshLink);
  for (const select of [...opens.selects, ...closes.selects]) select.addEventListener('change', refreshWindow);
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); link.focus(); }
  });

  flushPending = (opts) => autosave.flush(opts);
  hasPending = () => autosave.hasPending();
  confirmLeave = () => !(autosave.isNew() && hasContent())
    || confirm('Leave without saving? This new publisher won’t be kept.');

  async function onDelete() {
    const label = displayName(draft);
    const inPacks = state.packs.filter((p) => p.venueId === draft.id).length;
    const packNote = inPacks ? ` It’s used in ${plural(inPacks, 'submission')}, which will show “Deleted publisher”.` : '';
    if (!confirm(`Delete “${label}”?${packNote} This can’t be undone, except by restoring a backup that includes it.`)) return;
    await autosave.cancel();
    try {
      await db.deleteVenue(draft.id);
    } catch (err) {
      saveError.textContent = `Couldn’t delete: ${err?.message || err}`;
      return;
    }
    state.venues = state.venues.filter((v) => v.id !== draft.id);
    state.flash = `Deleted “${label}”.`;
    location.hash = '#/publishers';
  }

  const node = el('div', { class: 'poem-page' },
    el('div', { class: 'poem-page-head' },
      el('a', { href: '#/publishers', class: 'back-link' }, '← Publishers'),
      newVenueButton()),
    takeFlash(),
    h1,
    cardNode,
    existing ? publisherSubmissions(draft.id) : null);

  return {
    title: existing ? displayName(draft) : 'New publisher',
    node,
    afterRender: () => growers.forEach((fit) => fit()),
    focusTarget: existing ? h1 : name,
  };
}

/* ---------------- Submissions: shared helpers ----------------
   (A submission is called a "pack" in the code and stored data.) */

const venueById = (id) => state.venues.find((v) => v.id === id);
const poemById = (id) => state.poems.find((p) => p.id === id);
const outcomeLabel = (value) => OUTCOMES.find((o) => o.value === value)?.label ?? value;

function packPublisherName(pack) {
  if (!pack.venueId) return 'No publisher chosen';
  const venue = venueById(pack.venueId);
  return venue ? venue.name || 'Unnamed publisher' : 'Deleted publisher';
}

// Publishers with a submission still waiting for a reply.
const activeVenueIds = () => new Set(state.packs.filter(isWaiting).map((p) => p.venueId));

// A small green "Submitted" mark for publishers with an active submission.
function submittedPill() {
  return el('span', { class: 'submitted-pill' }, el('span', { 'aria-hidden': 'true' }, '✓ '), 'Submitted');
}

// Sets one poem's outcome in a saved submission (not the one open on the page).
async function setPoemOutcome(packId, poemId, outcome) {
  const i = state.packs.findIndex((p) => p.id === packId);
  if (i === -1) throw new Error('That submission could not be found');
  const pack = structuredClone(state.packs[i]);
  const entry = pack.poems.find((e) => e.poemId === poemId);
  if (!entry) throw new Error('That poem is no longer in the submission');
  entry.outcome = outcome;
  pack.updatedAt = new Date().toISOString();
  await db.putPack(pack);
  state.packs[i] = pack;
}

// When a poem is accepted, the publisher's name goes into its "Published in";
// if the acceptance is undone, that exact credit comes out again.
async function updateAcceptedCredit(poemId, venueId, accepted) {
  const name = venueById(venueId)?.name?.trim();
  const current = poemById(poemId);
  if (!name || !current || current.credits.includes(name) === accepted) return;
  const poem = structuredClone(current);
  poem.credits = accepted ? [...poem.credits, name] : poem.credits.filter((c) => c !== name);
  poem.updatedAt = new Date().toISOString();
  await db.putPoem(poem);
  state.poems[state.poems.indexOf(current)] = poem;
}

// After an acceptance: tick each other submission once the poem is withdrawn from it.
// Ticking sets the poem to Withdrawn there; unticking puts it back to Pending.
let withdrawCount = 0;
function withdrawChecklist(poemId, labelText, exceptPackId, onChange) {
  const labelId = `withdraw-${++withdrawCount}`;
  const error = el('p', { class: 'save-error', role: 'alert' });
  const items = withdrawalList(poemId, state.packs, exceptPackId).map(({ pack, outcome }) => {
    const box = el('input', { type: 'checkbox', class: 'prop-check', checked: outcome === 'withdrawn' });
    box.addEventListener('change', async () => {
      try {
        await setPoemOutcome(pack.id, poemId, box.checked ? 'withdrawn' : 'pending');
        error.textContent = '';
        onChange?.();
      } catch (err) {
        box.checked = !box.checked;
        error.textContent = `Couldn’t save: ${err?.message || err}. Try again in a moment.`;
      }
    });
    return el('li', {}, el('label', { class: 'withdraw-item' }, box,
      el('span', {}, packPublisherName(pack), el('span', { class: 'muted' }, ` · sent ${packDate(pack.sentDate)}`))));
  });
  return el('div', { class: 'withdraw', role: 'group', 'aria-labelledby': labelId },
    el('p', { class: 'withdraw-label', id: labelId }, labelText),
    el('ul', { class: 'withdraw-list' }, items),
    error);
}

// Under a poem's card: every submission it has been in, with its outcome.
function submissionHistory(poemId) {
  const section = el('section', { class: 'history', 'aria-labelledby': 'history-heading' },
    el('h2', { id: 'history-heading' }, 'Submissions'));
  const history = poemHistory(poemId, state.packs);
  if (history.length === 0) {
    section.append(el('p', { class: 'muted' }, 'Not sent anywhere yet.'));
    return section;
  }

  const list = el('ul', { class: 'venue-list history-list' });
  const fillList = () => list.replaceChildren(...poemHistory(poemId, state.packs).map(({ pack, outcome }) =>
    el('li', { class: 'venue-row history-row' },
      el('span', { class: `outcome-tag is-${outcome}` }, outcomeLabel(outcome)),
      el('a', { class: 'venue-link', href: `#/submission/${encodeURIComponent(pack.id)}` }, packPublisherName(pack)),
      el('span', { class: 'venue-facts' }, `Sent ${packDate(pack.sentDate)}`))));
  fillList();

  // Accepted somewhere but still waiting elsewhere: show what to withdraw.
  // Once every one is ticked, the list is gone the next time the page opens.
  const acceptedBy = [...new Set(history.filter((h) => h.outcome === 'accepted').map((h) => packPublisherName(h.pack)))];
  const stillOut = withdrawalList(poemId, state.packs).some((h) => h.outcome === 'pending');
  if (acceptedBy.length && stillOut) {
    const names = acceptedBy.length === 1 ? acceptedBy[0] : `${acceptedBy.slice(0, -1).join(', ')} and ${acceptedBy.at(-1)}`;
    section.append(withdrawChecklist(poemId, `Accepted by ${names}. Withdraw it from:`, null, fillList));
  }
  section.append(list);
  return section;
}

// Under a publisher's card: every submission sent there, newest first.
function publisherSubmissions(venueId) {
  const section = el('section', { class: 'history', 'aria-labelledby': 'history-heading' },
    el('h2', { id: 'history-heading' }, 'Submissions'));
  const venue = venueById(venueId);
  const packs = filterPacks(state.packs, 'all').filter((p) => p.venueId === venueId);
  if (packs.length === 0) {
    section.append(el('p', { class: 'muted' }, 'Nothing sent here yet.'));
    return section;
  }
  section.append(el('ul', { class: 'venue-list' }, packs.map((pack) => {
    const status = packStatus(pack, venue);
    return el('li', { class: 'venue-row publisher-pack-row' },
      el('a', { class: 'venue-link', href: `#/submission/${encodeURIComponent(pack.id)}` }, `Sent ${packDate(pack.sentDate)}`),
      el('span', { class: 'venue-facts' },
        plural(pack.poems.length, 'poem'),
        el('span', { class: 'dot', 'aria-hidden': 'true' }, ' · '),
        el('span', { class: `pack-state is-${status.state}` }, status.text)));
  })));
  return section;
}

/* ---------------- Submissions page (one line per submission) ---------------- */

function packsView() {
  const node = el('div', { class: 'packs-page' },
    el('div', { class: 'page-head' }, heading('Submissions')),
    takeFlash());

  if (state.packs.length === 0) {
    node.append(el('div', { class: 'empty' },
      el('p', { class: 'empty-title' }, 'No submissions yet'),
      el('p', {}, 'A submission is the poems you send to one publisher, and what happens to each.'),
      el('p', {}, 'Tick poems on the ', el('a', { href: '#/' }, 'Poems'), ' page, then choose Create submission.')));
    return { title: 'Submissions', node };
  }

  const hint = el('p', { class: 'backup-note' }, 'To make a submission, tick poems on the ', el('a', { href: '#/' }, 'Poems'), ' page and choose Create submission.');
  const showPill = pillMenu({
    name: 'Show', value: state.packFilter, defaultValue: 'waiting', valueOnly: true,
    options: [['waiting', 'Active'], ['done', 'Past'], ['all', 'All']],
    onChange: (v) => { state.packFilter = v; update(); },
  });
  const count = el('p', { class: 'result-count', role: 'status' });
  const list = el('ul', { class: 'venue-list', 'aria-labelledby': 'packs-found' });
  const none = el('p', { class: 'no-matches', hidden: true });

  node.append(
    hint,
    el('div', { class: 'filter-row finder' }, showPill, el('span', { class: 'spacer' }), count),
    el('h2', { id: 'packs-found', class: 'sr-only' }, 'Submissions found'),
    list, none,
  );

  function update() {
    const shown = filterPacks(state.packs, state.packFilter);
    count.textContent = shown.length === state.packs.length ? plural(shown.length, 'submission') : `${shown.length} of ${state.packs.length}`;
    list.replaceChildren(...shown.map(packRow));
    list.hidden = shown.length === 0;
    none.hidden = shown.length > 0;
    none.textContent = { waiting: 'No active submissions.', done: 'No past submissions.' }[state.packFilter] ?? 'No submissions here.';
  }

  update();
  return { title: 'Submissions', node };
}

function packRow(pack) {
  const venue = venueById(pack.venueId);
  const status = packStatus(pack, venue);
  return el('li', { class: 'venue-row' },
    tierBadge(venue?.tier ?? 0),
    el('a', { class: 'venue-link', href: `#/submission/${encodeURIComponent(pack.id)}` }, packPublisherName(pack)),
    el('span', { class: 'venue-facts' },
      `Sent ${packDate(pack.sentDate)}`,
      el('span', { class: 'dot', 'aria-hidden': 'true' }, ' · '), plural(pack.poems.length, 'poem'),
      el('span', { class: 'dot', 'aria-hidden': 'true' }, ' · '),
      el('span', { class: `pack-state is-${status.state}` }, status.text)));
}

/* ---------------- Submission page: one large card ----------------
   A new submission is kept only once you click Save; after that, edits save automatically. */

function packEditorView(existing) {
  const isNew = !existing;
  const draft = existing ? structuredClone(existing) : newPack(state.newSubmissionPoemIds ?? []);

  const h1 = heading('', { class: 'pack-title' });
  const sub = el('p', { class: 'pack-sub' });

  // Publisher
  const venues = [...state.venues].sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
  const publisher = el('select', { id: 'pk-venue', class: 'prop-input pack-select' },
    el('option', { value: '' }, 'Choose a publisher…'),
    venues.map((v) => {
      const tier = TIERS.find((t) => t.value === v.tier);
      return el('option', { value: v.id }, (v.name || 'Unnamed publisher') + (tier ? ` (${tier.label})` : ''));
    }),
    draft.venueId && !venueById(draft.venueId) ? el('option', { value: draft.venueId }, 'Deleted publisher') : null);
  publisher.value = draft.venueId;
  const openPublisher = el('a', { class: 'open-link' }, 'Open publisher');
  const noPublishers = venues.length === 0
    ? el('p', { class: 'prop-note' }, 'No publishers yet. ', el('a', { href: '#/publisher/new' }, 'Add a publisher'), ' first.')
    : null;

  const sent = el('input', { type: 'date', id: 'pk-date', class: 'prop-input pack-date', value: draft.sentDate });
  const expected = el('span', { class: 'prop-value prop-static' });

  function refreshHeader() {
    const venue = venueById(publisher.value);
    openPublisher.hidden = !venue;
    if (venue) openPublisher.href = `#/publisher/${encodeURIComponent(venue.id)}`;
    h1.textContent = publisher.value ? packPublisherName({ venueId: publisher.value }) : 'New submission';
    sub.replaceChildren(...[
      venue ? tierBadge(venue.tier) : null,
      plural(draft.poems.length, 'poem') + (sent.value ? ` · sent ${packDate(sent.value)}` : ''),
    ].filter(Boolean));
    const due = expectedReply({ sentDate: sent.value }, venue);
    if (!venue) expected.textContent = 'Choose a publisher to see this.';
    else if (due) expected.textContent = `${packDate(due)} (${venue.responseDays} days after sending)`;
    else expected.replaceChildren('No response time for this publisher. ',
      el('a', { href: `#/publisher/${encodeURIComponent(venue.id)}` }, 'Add one'));
    setPageTitle(h1.textContent);
  }

  // Poems in the submission, each with its own outcome
  const poemList = el('ul', { class: 'pack-poems', 'aria-labelledby': 'pk-poems-heading' });
  // An accepted poem shows the other submissions to withdraw it from. Once shown, the list
  // stays while you're on the page, so ticked items don't vanish.
  const withdrawShown = new Set();
  function fillWithdraw(slot, entry, poem) {
    const list = poem && entry.outcome === 'accepted' ? withdrawalList(entry.poemId, state.packs, draft.id) : [];
    const show = list.length > 0 && (withdrawShown.has(entry.poemId) || list.some((h) => h.outcome === 'pending'));
    if (show) withdrawShown.add(entry.poemId);
    slot.replaceChildren(...(show ? [withdrawChecklist(entry.poemId, `Withdraw “${poem.title || 'Untitled'}” from:`, draft.id)] : []));
    slot.hidden = !show;
  }
  function renderPoems() {
    poemList.replaceChildren(...draft.poems.map((entry, i) => {
      const poem = poemById(entry.poemId);
      const labelId = `pk-poem-${i}`;
      const withdrawSlot = el('div', { class: 'withdraw-slot' });
      fillWithdraw(withdrawSlot, entry, poem);
      const outcome = choiceGroup({
        value: entry.outcome,
        labelledBy: labelId,
        allowClear: false,
        options: OUTCOMES.map((o) => ({ value: o.value, label: o.label, className: `outcome-${o.value}` })),
        onChange: (v) => {
          const wasAccepted = entry.outcome === 'accepted';
          entry.outcome = v;
          autosave.schedule(0);
          fillWithdraw(withdrawSlot, entry, poem);
          if (wasAccepted !== (v === 'accepted')) {
            updateAcceptedCredit(entry.poemId, publisher.value, v === 'accepted')
              .catch((err) => { saveError.textContent = `Couldn’t update “Published in”: ${err?.message || err}`; });
          }
        },
      });
      const remove = draft.poems.length > 1
        ? el('button', {
          type: 'button', class: 'text-button small-button', 'aria-label': `Remove “${poem?.title || 'Deleted poem'}” from this submission`,
          onclick: () => {
            draft.poems.splice(i, 1);
            renderPoems();
            refreshHeader();
            autosave.schedule(0);
            poemList.querySelector('.choice-group [tabindex="0"]')?.focus();
          },
        }, 'Remove')
        : null;
      return el('li', { class: 'pack-poem' },
        poem
          ? el('a', { id: labelId, class: 'pack-poem-title', href: `#/poem/${encodeURIComponent(poem.id)}` }, poem.title || 'Untitled')
          : el('span', { id: labelId, class: 'pack-poem-title muted' }, 'Deleted poem'),
        outcome, remove, withdrawSlot);
    }));
  }
  renderPoems();

  // Copy all poems
  const copyStatus = el('div', { class: 'copy-status pack-copy-status', role: 'status' });
  const copyAll = el('button', {
    type: 'button',
    onclick: () => copyPoems(draft.poems.map((e) => poemById(e.poemId)).filter(Boolean), copyStatus),
  }, 'Copy all poems');

  const notes = el('textarea', { id: 'pk-notes', class: 'prop-input', rows: '1', placeholder: 'Empty' });
  notes.value = draft.notes;

  const saveStatus = el('p', { class: 'save-status' }, isNew ? '' : 'All changes saved');
  const saveError = el('p', { class: 'save-error', role: 'alert' });
  const deleteBtn = el('button', { type: 'button', class: 'text-button danger', hidden: isNew, onclick: onDelete }, 'Delete submission');
  const saveBtn = saveButton(async () => {
    if (!publisher.value) {
      saveError.textContent = 'Choose a publisher first.';
      publisher.focus();
      return;
    }
    await autosave.save({ force: true });
  });
  saveBtn.hidden = !isNew;

  const prop = (labelNode, ...value) => el('div', { class: 'prop' }, labelNode, el('div', { class: 'prop-value' }, ...value));
  const label = (forId, text) => el('label', { class: 'prop-label', for: forId }, text);

  const cardNode = el('article', { class: 'poem-card pack-card', 'aria-labelledby': 'pack-h1' },
    h1, sub,
    el('div', { class: 'props' },
      prop(label('pk-venue', 'Publisher'), el('div', { class: 'inline-field' }, publisher, openPublisher), noPublishers),
      prop(label('pk-date', 'Date sent'), sent),
      prop(el('span', { class: 'prop-label' }, 'Reply expected'), expected),
      prop(label('pk-notes', 'Notes'), notes)),
    el('div', { class: 'pack-poems-head' },
      el('h2', { id: 'pk-poems-heading' }, 'Poems'),
      copyAll),
    copyStatus,
    poemList,
    el('div', { class: 'poem-card-foot' },
      el('div', { class: 'foot-row' }, saveBtn, saveStatus, deleteBtn),
      saveError),
  );
  h1.id = 'pack-h1';

  const growers = [notes].map(autoGrow);

  const autosave = createAutosave({
    isNew,
    manualFirstSave: true,
    hasContent: () => true,
    collect: () => {
      Object.assign(draft, {
        venueId: publisher.value,
        sentDate: sent.value || draft.sentDate,
        notes: notes.value,
        updatedAt: new Date().toISOString(),
      });
      return structuredClone(draft);
    },
    write: (pack) => db.putPack(pack),
    remove: async () => {},
    onSaved: (pack, { wasNew }) => {
      const i = state.packs.findIndex((p) => p.id === pack.id);
      if (i === -1) state.packs.push(pack); else state.packs[i] = pack;
      saveError.textContent = '';
      if (wasNew) {
        // The ticked poems have done their job.
        state.selected.clear();
        state.newSubmissionPoemIds = null;
        saveBtn.hidden = true;
        deleteBtn.hidden = false;
        // Saving a new submission takes you back to the Submissions page.
        state.flash = `Saved the submission to ${packPublisherName(pack)}.`;
        location.replace('#/submissions');
      }
      requestPersistenceOnce();
    },
    onStatus: (t) => { saveStatus.textContent = t; },
    onError: (err) => { saveError.textContent = `Couldn’t save: ${err?.message || err}. Try again in a moment.`; },
  });

  publisher.addEventListener('change', () => { refreshHeader(); saveError.textContent = ''; autosave.schedule(0); });
  sent.addEventListener('change', () => { refreshHeader(); autosave.schedule(); });
  notes.addEventListener('input', () => autosave.schedule());
  notes.addEventListener('blur', () => { if (autosave.hasPending()) autosave.save(); });

  flushPending = (opts) => autosave.flush(opts);
  hasPending = () => autosave.hasPending();
  // Leaving a new, unsaved submission: the poems stay ticked on the Poems page.
  confirmLeave = () => !autosave.isNew()
    || confirm('Leave without saving? This new submission won’t be kept. Your poems will still be ticked.');

  async function onDelete() {
    if (!confirm(`Delete this submission (${packPublisherName(draft)}, ${plural(draft.poems.length, 'poem')})? This can’t be undone, except by restoring a backup that includes it.`)) return;
    await autosave.cancel();
    try {
      await db.deletePack(draft.id);
    } catch (err) {
      saveError.textContent = `Couldn’t delete: ${err?.message || err}`;
      return;
    }
    state.packs = state.packs.filter((p) => p.id !== draft.id);
    state.flash = 'Submission deleted.';
    location.hash = '#/submissions';
  }

  refreshHeader();

  const node = el('div', { class: 'poem-page' },
    el('div', { class: 'poem-page-head' },
      isNew
        ? el('a', { href: '#/', class: 'back-link' }, '← Poems')
        : el('a', { href: '#/submissions', class: 'back-link' }, '← Submissions')),
    takeFlash(),
    cardNode);

  return {
    title: h1.textContent,
    node,
    afterRender: () => growers.forEach((fit) => fit()),
    focusTarget: isNew ? publisher : h1,
  };
}

/* ---------------- Backup page ---------------- */

async function requestPersistenceOnce() {
  try {
    if (!navigator.storage?.persist) return;
    if (await navigator.storage.persisted()) return;
    if (await db.getMeta('persistRequested')) return;
    await db.setMeta('persistRequested', true);
    await navigator.storage.persist();
  } catch {
    // Not critical: the Backup page shows the storage status and lets you ask again.
  }
}

function backupView() {
  const lastBackup = el('p');
  const refreshLastBackup = () => {
    lastBackup.className = backupOverdue() ? 'backup-note is-due' : 'backup-note';
    lastBackup.replaceChildren(backupOverdue() ? el('strong', {}, 'Backup due. ') : '', backupAgeText());
  };
  refreshLastBackup();

  // Download
  const downloadStatus = el('p', { role: 'status', class: 'small' });
  const downloadBtn = el('button', { type: 'button', class: 'primary', onclick: onDownload }, 'Download backup');

  async function onDownload() {
    const { filename, blob } = makeBackupFile({ poems: state.poems, venues: state.venues, packs: state.packs });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);

    state.lastBackupAt = new Date().toISOString();
    await db.setMeta('lastBackupAt', state.lastBackupAt);
    refreshLastBackup();
    downloadStatus.textContent = `Downloaded ${filename} with ${contents(state.poems, state.venues, state.packs)}. Keep a copy somewhere outside this browser, such as iCloud Drive.`;
  }

  // Restore
  const restoreStatus = el('p', { role: 'status', class: 'small' });
  const fileInput = el('input', { type: 'file', id: 'restore-file', class: 'sr-only', accept: '.json,application/json', onchange: onRestore });
  const fileLabel = el('label', { for: 'restore-file', class: 'button file-button' }, 'Choose backup file…');

  async function onRestore() {
    const file = fileInput.files[0];
    if (!file) return;
    restoreStatus.textContent = '';
    try {
      const { poems, venues, packs, exportedAt } = parseBackup(await file.text());
      const made = exportedAt ? ` made on ${longDate(exportedAt)}` : '';
      const hasData = state.poems.length > 0 || state.venues.length > 0 || state.packs.length > 0;
      if (hasData && !confirm(
        `Replace everything in the app (${contents(state.poems, state.venues, state.packs)}) with this backup${made} (${contents(poems, venues, packs)})?\n\nAnything that isn’t in the backup will be lost.`,
      )) {
        restoreStatus.textContent = 'Restore cancelled. Nothing was changed.';
        return;
      }
      await db.replaceAll({ poems, venues, packs });
      state.poems = poems;
      state.venues = venues;
      state.packs = packs;
      state.selected.clear();
      refreshLastBackup();
      restoreStatus.replaceChildren(`Restored ${contents(poems, venues, packs)}. `, el('a', { href: '#/' }, 'Go to your poems'));
    } catch (err) {
      restoreStatus.textContent = `Nothing was restored. ${err?.message || err}`;
    } finally {
      fileInput.value = '';
    }
  }

  // Storage protection
  const storageStatus = el('p');
  const persistBtn = el('button', { type: 'button', hidden: true, onclick: onPersist }, 'Ask Firefox to keep this data');

  async function refreshStorage() {
    if (!navigator.storage?.persisted) {
      storageStatus.textContent = 'This browser can’t report whether it will keep the data, so regular backups are important.';
      return;
    }
    const persisted = await navigator.storage.persisted();
    storageStatus.textContent = persisted
      ? 'Protected: Firefox has agreed not to clear this app’s data, even when disk space runs low.'
      : 'Not protected yet: Firefox may clear this app’s data if your disk gets very full.';
    persistBtn.hidden = persisted;
  }

  async function onPersist() {
    await db.setMeta('persistRequested', true);
    const granted = await navigator.storage.persist();
    await refreshStorage();
    if (!granted) storageStatus.textContent += ' Firefox said no, or the question was dismissed. You can try again, or allow it in the site settings (padlock icon in the address bar).';
  }
  refreshStorage();

  const node = el('div', { class: 'backup-page' },
    el('div', { class: 'page-head' }, heading('Backup')),
    lastBackup,
    el('section', { class: 'panel', 'aria-labelledby': 'dl-heading' },
      el('h2', { id: 'dl-heading' }, 'Download a backup'),
      el('p', {}, 'Saves every poem, publisher and submission in a single file. Do this at least once a week, and keep the file somewhere outside this browser.'),
      downloadBtn, downloadStatus),
    el('section', { class: 'panel', 'aria-labelledby': 'rs-heading' },
      el('h2', { id: 'rs-heading' }, 'Restore from a backup'),
      el('p', {}, 'Replaces all the poems, publishers and submissions in the app with the ones in a backup file. If there’s anything you want to keep, download a backup first.'),
      fileInput, fileLabel, restoreStatus),
    el('section', { class: 'panel', 'aria-labelledby': 'st-heading' },
      el('h2', { id: 'st-heading' }, 'Storage protection'),
      storageStatus, persistBtn),
  );
  return { title: 'Backup', node };
}

