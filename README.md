# Poetry Organiser

A local-first organiser for a poet's submissions, built in steps. So far: a poem library with search,
filters and quick copy of selected poems; publishers with difficulty levels; submissions
with an outcome for each poem; a withdrawal checklist when a poem is accepted; and backup/restore.
The dashboard comes later.

## Start it

Double-click `start.command`. It starts a small local web server and opens
http://localhost:8417 in Firefox. Keep the Terminal window open while you use the app.

Or from Terminal:

    cd ~/Desktop/first-build
    python3 -m http.server 8417 --bind 127.0.0.1

then open http://localhost:8417 in Firefox.

**Always use exactly `http://localhost:8417`.** The poems are stored in Firefox for that address.
A different address (another port, or `127.0.0.1` instead of `localhost`) shows an empty app.
Your poems aren't lost; they're just stored under the other address.

## Your data

- Poems, publishers and submissions are stored in Firefox on this computer only (IndexedDB).
- On your first save, Firefox asks whether to let the site store data persistently. Say yes.
- Go to **Backup → Download backup** at least weekly. Keep the file outside the browser.
- Clearing Firefox's "Cookies and site data" for localhost deletes the poems. Restore from a backup to get them back.

## Files

- `index.html`, `styles.css`: the page and its look
- `js/app.js`: the pages (Poems grid, poem card, Publishers list, publisher card, Backup)
- `js/packs.js`: submissions (called "packs" in the code): reply dates, outcomes, what's out where
- `js/venues.js`: publishers: difficulty, submission windows and filters (called "venues" in the code)
- `js/autosave.js`: Save for new cards, then saving automatically as you edit
- `js/components.js`: star rating, filter menus and icons
- `js/poems.js`: search, filter, sort and copy logic
- `js/backup.js`: backup file format (poems, publishers and submissions; older backups still restore)
- `js/db.js`: browser storage
