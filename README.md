# PTW AR site (updated from latest Excel, reference date 2026-12-23)
Files: index.html, app.js, ar.css, style.css (original), data.js / data.json (generated from Excel), logo.png, legacy/ (original page, still reading the Google Apps Script data).
Deploy: copy these files into the root of repo ptwjimmylin/ptw (replace index.html, app.js, style.css; legacy/ keeps the old tracker).
Regenerate data: /workspace/ptw-ar/build.py then finalize.py (reads source.xlsx).
NOTE: GitHub Pages is public - data.js contains customer names and amounts.

The live tracker supports Add / Edit / Delete. Changes auto-save in the browser `localStorage`. Use **Reset to Excel Baseline** to restore the original `data.js` records.

The dashboard is compact on desktop. On phone screens (about 375–430px) KPI cards use a 2-column grid, company Net AR ranking and AR records render as tap-friendly cards, and Excel Chart tables stay inside the collapsible **Excel Chart 總表對照** section.

Headline **Total AR Outstanding** matches the Excel `Chart` sheet Net AR: **$314,439.75** (UMC $155,100.00, TSMC $143,539.75, Micron $15,500.00, PSMC $300.00). This is computed live as raw unpaid items ($399,761 / 55 items, including open-PO labor) + TSMC Credit $28,570 − AR 01/01 (TSMC $104,291.25 + UMC $9,600). **Total Paid Revenue** is **$1,620,240.50**. The **Excel Chart 總表對照** section shows the Chart Job processed / PO received / Paid tables, outstanding reconciliation, and monthly history. **Export Excel** writes the current live dataset.
