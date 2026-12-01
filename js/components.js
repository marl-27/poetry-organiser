// Reusable interface pieces: icons, the star rating, and the small pill menus
// used for filters. All of them work with the keyboard and screen readers.

import { el } from './dom.js';

/* ---------------- Icons ---------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function icon(pathData, className) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', className);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

const STAR = 'M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z';
export const starIcon = () => icon(STAR, 'star');
export const chevronIcon = () => icon('M7 10l5 5 5-5', 'chevron');
export const searchIcon = () => icon('M10.5 3.5a7 7 0 015.53 11.3l4.34 4.33-1.24 1.24-4.33-4.34A7 7 0 1110.5 3.5zm0 1.75a5.25 5.25 0 100 10.5 5.25 5.25 0 000-10.5z', 'search-icon');
export const plusIcon = () => icon('M11.1 4.5h1.8v6.6h6.6v1.8h-6.6v6.6h-1.8v-6.6H4.5v-1.8h6.6z', 'plus-icon');

/* ---------------- Stars (display only, for cards) ---------------- */

export function starDisplay(n) {
  if (!n) return el('p', { class: 'stars-display is-unrated' }, 'Unrated');
  const p = el('p', { class: 'stars-display', role: 'img', 'aria-label': `${n} of 5 stars` });
  for (let i = 1; i <= 5; i++) {
    const s = starIcon();
    if (i <= n) s.classList.add('is-filled');
    p.append(s);
  }
  return p;
}

/* ---------------- Star rating (interactive) ----------------
   Used for rating a poem and for the star filter.
   Click a star to fill up to it; click the selected star again to clear.
   Keyboard: arrows change it, 1–5 set it, 0 / Backspace / Delete clear it.
   Options:
     label / labelledBy  name of the whole group for screen readers
     optionLabel(n)      name of each star, e.g. "3 stars"
     note(n)             optional { text, emphasis } shown after the stars */

let ratingCount = 0;

export function starRating({ value = 0, label, labelledBy, optionLabel, note, onChange }) {
  let current = value;
  const noteId = `rating-note-${++ratingCount}`;
  const nameFor = optionLabel ?? ((n) => (n === 1 ? '1 star' : `${n} stars`));
  const group = el('div', {
    class: 'star-rating', role: 'radiogroup',
    'aria-label': label, 'aria-labelledby': labelledBy, 'aria-describedby': note ? noteId : null,
  });

  const stars = [1, 2, 3, 4, 5].map((n) => {
    const star = el('span', { role: 'radio', class: 'star-option', 'data-n': n, 'aria-label': nameFor(n) });
    star.append(starIcon());
    star.addEventListener('click', () => set(current === n ? 0 : n, true));
    star.addEventListener('pointerenter', () => preview(n));
    return star;
  });
  group.append(...stars);
  group.addEventListener('pointerleave', () => preview(0));

  const noteEl = note ? el('span', { class: 'rating-note', id: noteId }) : null;
  const wrap = el('div', { class: 'star-rating-wrap' }, group, noteEl);

  group.addEventListener('keydown', (e) => {
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(5, current + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(0, current - 1);
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = 5;
    else if (/^[0-5]$/.test(e.key)) next = Number(e.key);
    else if (e.key === 'Backspace' || e.key === 'Delete') next = 0;
    else if (e.key === ' ' || e.key === 'Enter') {
      const n = Number(document.activeElement?.dataset?.n);
      if (n) next = current === n ? 0 : n;
    }
    if (next === null) return;
    e.preventDefault();
    set(next, true);
  });

  function preview(upTo) {
    stars.forEach((s, i) => s.classList.toggle('is-preview', upTo > 0 && i < upTo));
  }

  function paint() {
    stars.forEach((s, i) => {
      const n = i + 1;
      s.classList.toggle('is-filled', n <= current);
      s.setAttribute('aria-checked', String(n === current));
      // Only one star is in the Tab order: the selected one, or the first.
      s.tabIndex = (current ? n === current : n === 1) ? 0 : -1;
    });
    wrap.classList.toggle('is-set', current > 0);
    refreshNote();
  }

  function refreshNote() {
    if (!noteEl) return;
    const { text = '', emphasis = false } = note(current) ?? {};
    noteEl.textContent = text;
    noteEl.classList.toggle('is-emphasis', emphasis);
  }

  function set(n, keepFocus) {
    const changed = n !== current;
    current = n;
    paint();
    if (keepFocus && group.contains(document.activeElement)) stars[Math.max(0, current - 1)].focus();
    if (changed) onChange(current);
  }

  paint();
  wrap.value = () => current;
  wrap.setValue = (n) => { current = n; paint(); };
  wrap.refreshNote = refreshNote;
  return wrap;
}

/* ---------------- Pill menu (for filters and sort) ----------------
   A small rounded button that opens a short list of choices.
   options: [[value, label, shortLabel?], …]
   Shows just the name ("Tag") until a non-default choice is made,
   then the choice ("Tag: grief"). With valueOnly, it always shows just
   the current choice ("Open now"); screen readers still hear the name. */

let menuCount = 0;

export function pillMenu({ name, options, value, defaultValue, alwaysShowValue = false, valueOnly = false, align = 'left', onChange }) {
  const id = `menu-${++menuCount}`;
  let current = String(value);

  const label = el('span');
  const button = el('button', {
    type: 'button', class: 'pill', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': id,
  }, label, chevronIcon());
  const items = options.map(([v, text]) =>
    el('li', { role: 'menuitemradio', tabindex: '-1', 'data-value': v }, el('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'), text));
  const menu = el('ul', { role: 'menu', id, class: `menu menu-${align}`, 'aria-label': name, hidden: true }, items);
  const wrap = el('div', { class: 'pill-menu' }, button, menu);

  function paint() {
    const opt = options.find((o) => o[0] === current) ?? options[0];
    const isDefault = current === defaultValue;
    const choice = opt[2] ?? opt[1];
    if (valueOnly) {
      label.textContent = choice;
      button.setAttribute('aria-label', `${name}: ${choice}`);
    } else {
      label.textContent = alwaysShowValue || !isDefault ? `${name}: ${choice}` : name;
    }
    button.classList.toggle('is-active', !alwaysShowValue && !isDefault);
    for (const li of items) li.setAttribute('aria-checked', String(li.dataset.value === current));
  }

  const isOpen = () => !menu.hidden;

  function open(which) {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const checked = items.findIndex((li) => li.dataset.value === current);
    items[which === 'last' ? items.length - 1 : Math.max(0, checked)].focus();
    document.addEventListener('pointerdown', onOutside, true);
  }

  function close(returnFocus) {
    if (!isOpen()) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    if (returnFocus) button.focus();
  }

  function onOutside(e) {
    if (!wrap.contains(e.target)) close(false);
  }

  function choose(v) {
    const changed = v !== current;
    current = v;
    paint();
    close(true);
    if (changed) onChange(v);
  }

  button.addEventListener('click', () => (isOpen() ? close(true) : open()));
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); open(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); open('last'); }
  });
  menu.addEventListener('click', (e) => {
    const li = e.target.closest('li[role="menuitemradio"]');
    if (li) choose(li.dataset.value);
  });
  menu.addEventListener('keydown', (e) => {
    const i = items.indexOf(document.activeElement);
    const focusAt = (j) => { e.preventDefault(); items[(j + items.length) % items.length].focus(); };
    switch (e.key) {
      case 'ArrowDown': focusAt(i + 1); break;
      case 'ArrowUp': focusAt(i - 1); break;
      case 'Home': focusAt(0); break;
      case 'End': focusAt(items.length - 1); break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (i >= 0) choose(items[i].dataset.value);
        break;
      case 'Escape': e.preventDefault(); close(true); break;
      case 'Tab': close(false); break;
      default: break;
    }
  });

  paint();
  wrap.setValue = (v) => { current = String(v); paint(); };
  return wrap;
}

/* ---------------- Choice group (tier, yes/no) ----------------
   A row of small buttons where one can be chosen; clicking the chosen
   one again clears it. Keyboard: arrows move and choose, Backspace clears.
   options: [{ value, label, ariaLabel?, className? }] */

export function choiceGroup({ value = null, labelledBy, options, onChange, allowClear = true }) {
  let current = value;
  const group = el('div', { class: 'choice-group', role: 'radiogroup', 'aria-labelledby': labelledBy });
  const buttons = options.map((opt) => {
    const b = el('span', {
      role: 'radio', class: `choice ${opt.className ?? ''}`, 'aria-label': opt.ariaLabel ?? null,
    }, opt.label);
    b.addEventListener('click', () => set(current === opt.value && allowClear ? null : opt.value, true));
    return b;
  });
  group.append(...buttons);

  group.addEventListener('keydown', (e) => {
    const i = options.findIndex((o) => o.value === current);
    let next;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = options[Math.min(options.length - 1, i + 1)].value;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = i <= 0 ? options[0].value : options[i - 1].value;
    else if ((e.key === 'Backspace' || e.key === 'Delete') && allowClear) next = null;
    else if (e.key === ' ' || e.key === 'Enter') {
      const j = buttons.indexOf(document.activeElement);
      if (j >= 0) next = current === options[j].value && allowClear ? null : options[j].value;
    }
    if (next === undefined) return;
    e.preventDefault();
    set(next, true);
  });

  function paint() {
    const i = options.findIndex((o) => o.value === current);
    buttons.forEach((b, j) => {
      b.setAttribute('aria-checked', String(j === i));
      b.classList.toggle('is-chosen', j === i);
      b.tabIndex = (i >= 0 ? j === i : j === 0) ? 0 : -1;
    });
  }

  function set(v, keepFocus) {
    const changed = v !== current;
    current = v;
    paint();
    if (keepFocus && group.contains(document.activeElement)) {
      const i = options.findIndex((o) => o.value === current);
      buttons[Math.max(0, i)].focus();
    }
    if (changed) onChange(current);
  }

  paint();
  group.value = () => current;
  return group;
}
