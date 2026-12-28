# Scalable Update Guide — GoI Schemes Hub

This project is designed so you can **continuously expand, revise, and regenerate** both your interactive web app and your exam PDF with zero fragile dependencies (no Python or Node.js required!).

## Folder Structure

```
Govt_Schemes_Hub/
├── index.html                           ← Double-click to open the interactive app offline!
├── styles.css                           ← Civic editorial theme (Light + Dark mode)
├── app.js                               ← Search, filters, dossier drawer, compare, flashcards, quiz, JSON merge
├── GoI_Schemes_Exam_Compendium_2026.pdf ← Structured, print-ready A4 exam compendium
├── UPDATE_GUIDE.md                      ← This guide
├── data/
│   ├── schema.json                      ← Strict JSON schema (enums, required fields)
│   ├── meta.json                        ← Snapshot metadata, myScheme baseline, Budget 2026-27 macro, changelog
│   ├── modules/                         ← Add/edit schemes cleanly by domain!
│   │   ├── 01_agriculture_allied.json
│   │   ├── 02_rural_panchayat_tribal_water.json
│   │   ├── 03_finance_pension_labour.json
│   │   ├── 04_urban_energy_infra_transport.json
│   │   ├── 05_social_women_health_edu_skill.json
│   │   └── 06_industry_msme_tech_science.json
│   ├── schemes_db.json                  ← Auto-built master JSON (do not edit directly)
│   └── schemes_db.js                    ← Auto-built JS bundle for offline file:// loading
├── pdf/
│   └── print_report.html                ← Auto-generated print HTML source for the PDF
└── tools/
    └── build_and_validate.ps1           ← Validates modules, syncs JSON/JS, rebuilds PDF via Chrome/Edge
```

## Method 1: Ask the AI Assistant to Update (Fastest!)

In any future chat, paste one of these commands:

- **Periodic New Schemes & Cabinet Updates:**
  > Update `Govt_Schemes_Hub` in `g:\My Drive\ROSNET\Tst_Bench\Govt_Schemes_Hub`: check PIB & official sources for all Central schemes launched, Cabinet-approved, renamed, or discontinued AFTER `2026-12-26`. Add/update them in `data/modules/` (create a new module like `07_updates_2027.json` if appropriate), bump `data/meta.json` `lastUpdated` & `changeLog`, run `tools/build_and_validate.ps1`, and regenerate the PDF.

- **Union Budget Update:**
  > Update all Union Budget 2027-28 scheme allocations (BE/RE) inside `Govt_Schemes_Hub/data/modules/`, add all newly announced Budget 2027-28 schemes, run validation, and rebuild both the app data bundle and structured PDF.

## Method 2: Edit or Add via the Interactive App

1. Open `index.html` in your browser.
2. Go to **Database Manager**.
3. Either add a scheme via the form, OR paste/upload a JSON array of new/updated scheme objects (matched automatically by `id`).
4. Click **Export Merged `schemes_db.json`** (and **Backup Study Progress** to save your notes/bookmarks/confidence ratings).

## Method 3: Rebuild Manually from PowerShell

After editing any file in `data/modules/` or `data/meta.json`, run:

```powershell
powershell -ExecutionPolicy Bypass -File "g:\My Drive\ROSNET\Tst_Bench\Govt_Schemes_Hub\tools\build_and_validate.ps1"
```

This single command:
1. Validates every scheme against required fields, unique `id`, valid categories/tiers/statuses/types.
2. Sorts all schemes by `tier` (1 → 4) and `significanceScore` (100 → 1).
3. Regenerates `data/schemes_db.json` and `data/schemes_db.js`.
4. Builds `pdf/print_report.html` and compiles `GoI_Schemes_Exam_Compendium_2026.pdf` via headless Chrome/Edge.
