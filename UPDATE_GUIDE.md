# Scalable Update Guide — GoI Policy Atlas (UPSC CSE)

This project is designed so you can **continuously expand, revise, and auto-deploy** both your interactive web app (GitHub Pages) and your structured exam PDF with zero fragile dependencies (no Python or Node.js required!).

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

- **Periodic New Schemes, Cabinet Updates & Live Deploy:**
  > Update `Govt_Schemes_Hub` in `g:\My Drive\ROSNET\Tst_Bench\Govt_Schemes_Hub` and push to `McEntity007/govscheme`: check PIB and official GoI sources for all Central schemes launched, Cabinet-approved, renamed, extended, or discontinued after `2026-12-28`. Update `data/modules/` and `data/meta.json`, run `tools/build_and_validate.ps1` to rebuild the app bundle and PDF, and push to GitHub so https://mcentity007.github.io/govscheme/ updates automatically.

- **Union Budget Update:**
  > Update all Union Budget 2027-28 scheme allocations (BE/RE) inside `Govt_Schemes_Hub/data/modules/`, add all newly announced Budget 2027-28 schemes, run validation, rebuild both the app data bundle and structured PDF, and push to `McEntity007/govscheme`.

## Method 2: Backup & Restore Personal Study Progress

Your mastered tags, confidence stars, bookmarks, and personal Mains notes are stored privately in your browser (`localStorage`). To move them between laptop and phone:
1. Open **Budget & Backup** in the sidebar/menu.
2. Click **Backup Progress (`.json`)** to save your progress file, or restore it anytime on another device.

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
