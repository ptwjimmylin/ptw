# PTW AR site (updated from latest Excel, reference date 2026-12-23)
Files: index.html, app.js, ar.css, style.css (original), data.js / data.json (generated from Excel), logo.png, legacy/ (original page, still reading the Google Apps Script data).
Deploy: copy these files into the root of repo ptwjimmylin/ptw (replace index.html, app.js, style.css; legacy/ keeps the old tracker).
Regenerate data: /workspace/ptw-ar/build.py then finalize.py (reads source.xlsx).
NOTE: GitHub Pages is public - data.js contains customer names and amounts.

The live tracker supports Add / Edit / Delete. Changes auto-save in the browser `localStorage`. Use **Reset to Excel Baseline** to restore the original `data.js` records ($399,761 AR / 55 items). **Export Excel** writes the current live dataset.
