(function () {
  "use strict";

  const STORAGE_PROGRESS = "goi_schemes_progress_v1";
  const STORAGE_CUSTOM = "goi_schemes_custom_overlay_v1";
  const STORAGE_THEME = "goi_schemes_theme_v1";

  const BASE_DB = window.SCHEMES_DB || { meta: {}, schemes: [] };
  const STATUS_CYCLE = ["Not Started", "In Progress", "Revised", "Mastered"];

  let state = {
    view: "overview",
    schemes: [],
    progress: {},
    customOverlay: { added: [], updated: {} },
    search: "",
    filters: {
      tier: "all", status: "all", ministry: "all", category: "all",
      schemeType: "all", delta: "all", prep: "all", sort: "score-desc", layout: "grid"
    },
    compareIds: ["pm-kisan", "pm-ddky", "vb-g-ram-g"],
    quiz: {
      mode: "flashcard", tierFilter: "all", deck: [], index: 0, flipped: false,
      qIndex: 0, qScore: 0, qAnswered: false, qList: []
    },
    activeSchemeId: null
  };

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function loadStorage() {
    try { state.progress = JSON.parse(localStorage.getItem(STORAGE_PROGRESS) || "{}"); } catch { state.progress = {}; }
    try {
      const ov = JSON.parse(localStorage.getItem(STORAGE_CUSTOM) || '{"added":[],"updated":{}}');
      state.customOverlay = {
        added: Array.isArray(ov.added) ? ov.added : [],
        updated: ov.updated && typeof ov.updated === "object" ? ov.updated : {}
      };
    } catch { state.customOverlay = { added: [], updated: {} }; }
    const savedTheme = localStorage.getItem(STORAGE_THEME) || "light";
    if (savedTheme === "dark") document.documentElement.setAttribute("data-theme", "dark");
    mergeSchemes();
  }

  function mergeSchemes() {
    const byId = new Map();
    (BASE_DB.schemes || []).forEach(s => byId.set(s.id, JSON.parse(JSON.stringify(s))));
    Object.entries(state.customOverlay.updated || {}).forEach(([id, patch]) => {
      if (byId.has(id)) byId.set(id, Object.assign({}, byId.get(id), patch, { _isLocalUpdate: true }));
    });
    (state.customOverlay.added || []).forEach(s => {
      if (s && s.id) byId.set(s.id, Object.assign({}, s, { _isLocalCustom: true }));
    });
    state.schemes = Array.from(byId.values()).sort((a, b) => (a.tier - b.tier) || ((b.significanceScore || 0) - (a.significanceScore || 0)));
    updateNavBadges();
  }

  function saveProgress() {
    try { localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress)); } catch {}
    updateNavBadges();
  }

  function saveOverlay() {
    try { localStorage.setItem(STORAGE_CUSTOM, JSON.stringify(state.customOverlay)); } catch {}
    mergeSchemes();
  }

  function getProg(id) {
    return state.progress[id] || { status: "Not Started", confidence: 0, bookmarked: false, notes: "" };
  }

  function setProg(id, patch) {
    state.progress[id] = Object.assign(getProg(id), patch, { updatedAt: new Date().toISOString().slice(0, 10) });
    saveProgress();
  }

  function updateNavBadges() {
    const total = state.schemes.length;
    const delta = state.schemes.filter(s => s.postMySchemeDelta).length;
    const mastered = state.schemes.filter(s => getProg(s.id).status === "Mastered").length;
    const pct = total ? Math.round((mastered / total) * 100) : 0;
    const elT = document.getElementById("navTotalCount");
    if (elT) elT.textContent = total;
    const elD = document.getElementById("navDeltaCount");
    if (elD) elD.textContent = delta;
    const elV = document.getElementById("footerDbVer");
    if (elV) elV.textContent = (BASE_DB.meta && BASE_DB.meta.databaseVersion) || "v1";
    const elM = document.getElementById("footerMastered");
    if (elM) elM.textContent = `${mastered}/${total} (${pct}%)`;
  }

  function tierLabel(t) {
    return { 1: "Tier 1 · Critical", 2: "Tier 2 · High", 3: "Tier 3 · Important", 4: "Tier 4 · Specialized" }[t] || "Tier " + t;
  }

  function statusClass(st) {
    const s = (st || "").toLowerCase();
    if (s.includes("newly")) return "badge-status-new";
    if (s.includes("revamp")) return "badge-status-revamped";
    if (s.includes("extend")) return "badge-status-extended";
    if (s.includes("budget")) return "badge-status-budget";
    if (s.includes("conclud") || s.includes("merged")) return "badge-status-ended";
    return "badge-status-active";
  }

  function cycleBtnClass(st) {
    if (st === "Mastered") return "st-mastered";
    if (st === "Revised") return "st-revised";
    if (st === "In Progress") return "st-inprog";
    return "";
  }

  function parseNumericOutlay(scheme) {
    const txt = ((scheme.budget && scheme.budget.totalOutlay) || "") + " " + ((scheme.budget && scheme.budget.fy2026_27) || "");
    const lakhMatch = txt.match(/₹\s*([\d,.]+)\s*lakh\s*cr/i);
    if (lakhMatch) return parseFloat(lakhMatch[1].replace(/,/g, "")) * 100000;
    const crMatch = txt.match(/₹\s*([\d,.]+)\s*cr/i);
    if (crMatch) return parseFloat(crMatch[1].replace(/,/g, ""));
    return 0;
  }

  function getFilteredSchemes() {
    const q = state.search.trim().toLowerCase();
    const f = state.filters;
    const list = state.schemes.filter(s => {
      if (f.tier !== "all" && String(s.tier) !== f.tier) return false;
      if (f.status !== "all" && s.status !== f.status) return false;
      if (f.ministry !== "all" && s.ministry !== f.ministry) return false;
      if (f.category !== "all" && s.category !== f.category) return false;
      if (f.schemeType !== "all" && s.schemeType !== f.schemeType) return false;
      const p = getProg(s.id);
      if (f.prep === "bookmarked" && !p.bookmarked) return false;
      if (f.prep !== "all" && f.prep !== "bookmarked" && p.status !== f.prep) return false;
      if (f.delta === "post" && !s.postMySchemeDelta) return false;
      if (f.delta === "missing" && s.mySchemeStatus !== "Missing on myScheme") return false;
      if (f.delta === "nabard" && !s.inNabard75) return false;
      if (f.delta === "budget26" && !(JSON.stringify(s).toLowerCase().includes("budget 2026-27") || s.status === "Budget Announced")) return false;
      if (q) {
        const hay = [
          s.name, s.acronym, s.formerName, s.ministry, s.implementingAgency, s.category,
          s.purpose, (s.secondaryTags || []).join(" "), (s.keyFeatures || []).join(" "),
          s.eligibility, (s.budget && s.budget.fy2026_27), (s.budget && s.budget.totalOutlay),
          (s.examPerspective && (s.examPerspective.highYieldFacts || []).join(" ")), s.latestMilestone
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (f.sort === "name-asc") return a.name.localeCompare(b.name);
      if (f.sort === "date-desc") return String(b.lastMajorUpdate || b.launchDate).localeCompare(String(a.lastMajorUpdate || a.launchDate));
      if (f.sort === "budget-desc") return parseNumericOutlay(b) - parseNumericOutlay(a);
      if (f.sort === "tier-asc") return (a.tier - b.tier) || (b.significanceScore - a.significanceScore);
      return (b.significanceScore || 0) - (a.significanceScore || 0);
    });
    return list;
  }

  function activeFilterCount() {
    const f = state.filters;
    let c = 0;
    ["tier","status","ministry","category","schemeType","delta","prep"].forEach(k => { if (f[k] !== "all") c++; });
    if (state.search.trim()) c++;
    return c;
  }

  function renderClickableBars(items, colorFn, onClickFn) {
    const max = Math.max(1, ...items.map(i => i.count));
    return items.map((item, idx) => `
      <div class="bar-row clickable" title="Click to filter by ${esc(item.label)}" onclick="${onClickFn(item)}">
        <div class="bar-meta">
          <span class="bar-name">${esc(item.label)}</span>
          <span class="bar-val">${item.count} →</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${Math.max(5, Math.round((item.count / max) * 100))}%; background:${colorFn(item, idx)};"></div>
        </div>
      </div>
    `).join("");
  }

  // 1. OVERVIEW VIEW (Alive, Clickable Cockpit!)
  function renderOverview() {
    const all = state.schemes;
    const t1 = all.filter(s => s.tier === 1).length;
    const t2 = all.filter(s => s.tier === 2).length;
    const t3 = all.filter(s => s.tier === 3).length;
    const t4 = all.filter(s => s.tier === 4).length;
    const deltaCount = all.filter(s => s.postMySchemeDelta).length;
    const missingCount = all.filter(s => s.mySchemeStatus === "Missing on myScheme").length;
    const nabardCount = all.filter(s => s.inNabard75).length;
    const mastered = all.filter(s => getProg(s.id).status === "Mastered").length;
    const revised = all.filter(s => getProg(s.id).status === "Revised").length;
    const inProg = all.filter(s => getProg(s.id).status === "In Progress").length;
    const bookmarked = all.filter(s => getProg(s.id).bookmarked).length;
    const pct = all.length ? Math.round(((mastered + revised * 0.6 + inProg * 0.25) / all.length) * 100) : 0;

    const circ = 2 * Math.PI * 38;
    const offset = circ - (pct / 100) * circ;

    // Top 3 unmastered Tier 1 Spotlight Deck
    const spotlight = all.filter(s => s.tier === 1 && getProg(s.id).status !== "Mastered").slice(0, 3);
    const fallbackSpot = spotlight.length ? spotlight : all.slice(0, 3);

    const statusCounts = {};
    const ministryCounts = {};
    all.forEach(s => {
      statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
      ministryCounts[s.ministry] = (ministryCounts[s.ministry] || 0) + 1;
    });

    const topMinistries = Object.entries(ministryCounts)
      .sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([full, count]) => ({ label: full.replace(/^Ministry of /, "Min. of "), full, count }));

    const statusItems = Object.entries(statusCounts)
      .sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count }));

    const tierItems = [
      { label: "Tier 1 · Critical Flagships (90–100)", tier: "1", count: t1, c: "linear-gradient(90deg,#c0342b,#e35d52)" },
      { label: "Tier 2 · High Priority (80–89)", tier: "2", count: t2, c: "linear-gradient(90deg,#d4790f,#f0a43b)" },
      { label: "Tier 3 · Important Sectoral (73–79)", tier: "3", count: t3, c: "linear-gradient(90deg,#3949ab,#5e70d6)" },
      { label: "Tier 4 · Specialized (≤72)", tier: "4", count: t4, c: "linear-gradient(90deg,#64748b,#8fa0b5)" }
    ];

    const macro = (BASE_DB.meta && BASE_DB.meta.budgetMacro2026_27) || {};

    document.getElementById("view-overview").innerHTML = `
      <div class="hero-banner">
        <div>
          <div class="hero-eyebrow"><span class="hero-dot"></span> Live Offline Cockpit · myScheme Ref 18/09/2026 + Verified Updates to 26 Dec 2026</div>
          <h2>Master India's ${all.length} High-Yield Schemes</h2>
          <p>Every card, metric, and chart bar below is interactive. Click any KPI or bar to drill straight into filtered schemes, cycle prep statuses right on cards, or jump into a 10-question quiz.</p>
          <div class="hero-actions">
            <button class="btn btn-accent" onclick="window._app.go('explorer',{tier:'1'})">Explore Tier 1 Critical (${t1})</button>
            <button class="btn btn-emerald" onclick="window._app.startQuickQuiz('quiz')">▶ Start Speed Quiz</button>
            <button class="btn btn-ghost-light" onclick="window._app.startQuickQuiz('flashcard')">Flip Flashcards</button>
            <button class="btn btn-ghost-light" onclick="window._app.go('radar')">Post-18 Sep Radar (${deltaCount})</button>
          </div>
        </div>
        <div class="ring-card" onclick="window._app.go('explorer',{prep:'Mastered'})" title="Click to view mastered schemes">
          <div class="ring-wrap">
            <svg viewBox="0 0 92 92">
              <circle cx="46" cy="46" r="38" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="8"/>
              <circle cx="46" cy="46" r="38" fill="none" stroke="#36d399" stroke-width="8" stroke-linecap="round"
                stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>
            </svg>
            <div class="ring-center">
              <div class="ring-pct">${pct}%</div>
              <div class="ring-lbl">Ready</div>
            </div>
          </div>
          <div class="ring-sub">${mastered} Mastered · ${revised} Rev · ${bookmarked} ★</div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card interactive" onclick="window._app.go('explorer',{tier:'all'})">
          <div class="kpi-label">Exam-Priority Schemes</div>
          <div class="kpi-value">${all.length}</div>
          <div class="kpi-sub">${nabardCount} from NABARD Grade A core</div>
          <div class="kpi-cta">Browse all ${all.length} →</div>
        </div>
        <div class="kpi-card crimson interactive" onclick="window._app.go('explorer',{tier:'1'})">
          <div class="kpi-label">Tier 1 · Critical</div>
          <div class="kpi-value">${t1}</div>
          <div class="kpi-sub">Highest budget &amp; reform weight</div>
          <div class="kpi-cta">Filter Tier 1 →</div>
        </div>
        <div class="kpi-card saffron interactive" onclick="window._app.go('radar')">
          <div class="kpi-label">Post-myScheme Delta</div>
          <div class="kpi-value">${deltaCount}</div>
          <div class="kpi-sub">Launched/updated after 18 Sep 2026</div>
          <div class="kpi-cta">Open Update Radar →</div>
        </div>
        <div class="kpi-card indigo interactive" onclick="window._app.go('explorer',{delta:'missing'})">
          <div class="kpi-label">Missing on myScheme</div>
          <div class="kpi-value">${missingCount}</div>
          <div class="kpi-sub">AB PM-JAY, UPS, PMIS, etc.</div>
          <div class="kpi-cta">Inspect Missing 5 →</div>
        </div>
        <div class="kpi-card emerald interactive" onclick="window._app.go('explorer',{prep:'bookmarked'})">
          <div class="kpi-label">Bookmarked Focus</div>
          <div class="kpi-value">${bookmarked}</div>
          <div class="kpi-sub">${inProg} In Progress · ${revised} Revised</div>
          <div class="kpi-cta">Open Bookmarks →</div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin:6px 0 10px;flex-wrap:wrap;gap:8px;">
        <h3 style="margin:0;font-size:15px;color:var(--navy);">🎯 Recommended Next Study Queue (Top Unmastered Tier 1)</h3>
        <button class="btn btn-sm" onclick="window._app.setCompare(['vb-g-ram-g','pmvbry','pm-internship']);window._app.go('compare')">Compare Reforms Trio →</button>
      </div>
      <div class="spotlight-grid">
        ${fallbackSpot.map(s => {
          const p = getProg(s.id);
          return `<div class="spot-card" onclick="window._app.openDrawer('${esc(s.id)}')">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="badge badge-t1">T1 · ${s.significanceScore}</span>
              <span class="badge ${statusClass(s.status)}">${esc(s.status)}</span>
              ${s.mySchemeStatus === "Missing on myScheme" ? '<span class="badge badge-missing">MISSING</span>' : ""}
            </div>
            <h4>${esc(s.acronym)} — ${esc(s.name)}</h4>
            <p>${esc(s.purpose)}</p>
            <div style="font-size:11.5px;color:var(--saffron);font-weight:700;">FY26-27: ${esc(s.budget.fy2026_27.split("(")[0].trim())}</div>
            <div class="spot-actions">
              <button class="status-cycle-btn ${cycleBtnClass(p.status)}" onclick="event.stopPropagation();window._app.markMastered('${esc(s.id)}')">${p.status === 'Mastered' ? '✓ Mastered' : 'Mark Mastered ✓'}</button>
              <span style="font-size:11.5px;font-weight:700;color:var(--navy);">Open Dossier →</span>
            </div>
          </div>`;
        }).join("")}
      </div>

      <div class="grid-2">
        <div class="panel">
          <h3>Significance Tier Distribution <span class="muted">Click any bar to filter</span></h3>
          ${renderClickableBars(tierItems, i => i.c, i => `window._app.go('explorer',{tier:'${i.tier}'})`)}
          <div style="margin-top:16px;border-top:1px solid var(--border);padding-top:12px;">
            <h3 style="margin-bottom:8px;">Scheme Status Breakdown <span class="muted">Clickable</span></h3>
            ${renderClickableBars(statusItems, (_, i) => ["#0e2542","#0f7655","#3949ab","#0b7482","#d4790f","#c0342b","#64748b"][i % 7], i => `window._app.go('explorer',{status:'${esc(i.label)}'})`)}
          </div>
        </div>
        <div class="panel">
          <h3>Top Ministries in Database <span class="muted">Click any ministry to filter</span></h3>
          ${renderClickableBars(topMinistries, (_, i) => i < 2 ? "#0e2542" : i < 5 ? "#3949ab" : "#0b7482", i => `window._app.go('explorer',{ministry:'${esc(i.full)}'})`)}
        </div>
      </div>

      <div class="panel">
        <h3>Union Budget 2026–27 Macro Anchor <span class="muted">PRS India &amp; PIB Verified</span></h3>
        <div class="grid-3" style="margin-bottom:0;">
          <div class="budget-tile"><div class="lbl">Total Expenditure</div><div class="val">${esc(macro.totalExpenditure || "₹53,47,315 crore")}</div></div>
          <div class="budget-tile"><div class="lbl">Public CapEx</div><div class="val">${esc(macro.publicCapex || "₹12.2 lakh crore")}</div></div>
          <div class="budget-tile"><div class="lbl">Fiscal Deficit Target</div><div class="val">${esc(macro.fiscalDeficit || "4.3% of GDP")}</div></div>
          <div class="budget-tile"><div class="lbl">Revenue Deficit</div><div class="val">${esc(macro.revenueDeficit || "1.5% of GDP")}</div></div>
          <div class="budget-tile"><div class="lbl">Central Debt Target</div><div class="val">${esc(macro.centralDebt || "55.6% of GDP")}</div></div>
          <div class="budget-tile"><div class="lbl">16th FC Cycle</div><div class="val">${esc(macro.fc16Cycle || "FY 2026-27 to FY 2030-31")}</div></div>
        </div>
      </div>
    `;
  }

  // 2. EXPLORER VIEW
  function renderExplorer() {
    const ministries = Array.from(new Set(state.schemes.map(s => s.ministry))).sort();
    const categories = Array.from(new Set(state.schemes.map(s => s.category))).sort();
    const statuses = Array.from(new Set(state.schemes.map(s => s.status))).sort();
    const types = Array.from(new Set(state.schemes.map(s => s.schemeType))).sort();
    const f = state.filters;
    const filtered = getFilteredSchemes();
    const afc = activeFilterCount();

    const cardsHtml = filtered.length === 0
      ? `<div class="empty-state"><h3>No matching schemes found</h3><p>Try clearing search keywords or switching filters to "All".</p><button class="btn btn-primary" onclick="window._app.resetFilters()">Reset All Filters</button></div>`
      : f.layout === "table"
        ? `<div class="table-wrap"><table>
            <thead><tr>
              <th>#</th><th>Scheme / Acronym</th><th>Tier</th><th>Ministry</th><th>Status</th><th>FY 2026-27 / Total Outlay</th><th>Updated</th><th>Prep (Click)</th>
            </tr></thead>
            <tbody>${filtered.map((s, idx) => {
              const p = getProg(s.id);
              return `<tr class="clickable" onclick="window._app.openDrawer('${esc(s.id)}')">
                <td><strong>${idx + 1}</strong></td>
                <td><strong>${esc(s.name)}</strong><div style="font-size:11px;color:var(--saffron);font-weight:700;">${esc(s.acronym)} ${s.postMySchemeDelta ? '<span class="badge badge-delta">POST-18 SEP</span>' : ''} ${s.mySchemeStatus === 'Missing on myScheme' ? '<span class="badge badge-missing">MISSING</span>' : ''}</div></td>
                <td><span class="badge badge-t${s.tier}">T${s.tier} · ${s.significanceScore}</span></td>
                <td style="font-size:12px;">${esc(s.ministry.replace(/^Ministry of /, "Min. of "))}</td>
                <td><span class="badge ${statusClass(s.status)}">${esc(s.status)}</span></td>
                <td style="font-size:11.5px;max-width:220px;"><strong>${esc(s.budget.fy2026_27)}</strong><div style="color:var(--text-faint);">${esc(s.budget.totalOutlay)}</div></td>
                <td style="white-space:nowrap;font-size:12px;">${esc(s.lastMajorUpdate)}</td>
                <td><button class="status-cycle-btn ${cycleBtnClass(p.status)}" onclick="event.stopPropagation();window._app.cycleStatus('${esc(s.id)}')">${esc(p.status)}</button></td>
              </tr>`;
            }).join("")}</tbody></table></div>`
        : `<div class="scheme-grid">${filtered.map(s => {
            const p = getProg(s.id);
            return `<article class="scheme-card tier-${s.tier} ${p.status === 'Mastered' ? 'mastered-card' : ''}" onclick="window._app.openDrawer('${esc(s.id)}')">
              <div class="card-top">
                <span class="badge badge-t${s.tier}">T${s.tier}</span>
                <span class="badge ${statusClass(s.status)}">${esc(s.status)}</span>
                ${s.postMySchemeDelta ? `<span class="badge badge-delta">NEW/UPD</span>` : ""}
                ${s.mySchemeStatus === "Missing on myScheme" ? `<span class="badge badge-missing">MISSING</span>` : ""}
                <span class="score-pill">${s.significanceScore}/100</span>
              </div>
              <h3 class="scheme-title">${esc(s.name)}</h3>
              <div class="scheme-acronym">${esc(s.acronym)}${s.formerName ? ` · <span style="color:var(--text-faint);font-weight:500;">ex: ${esc(s.formerName)}</span>` : ""}</div>
              <div class="scheme-ministry">${esc(s.ministry)}</div>
              <p class="scheme-purpose">${esc(s.purpose)}</p>
              <div class="card-meta-box">
                <div><div class="card-meta-label">FY 2026-27 / Outlay</div><div class="card-meta-val" title="${esc(s.budget.totalOutlay)}">${esc(s.budget.fy2026_27.split("(")[0].trim())}</div></div>
                <div><div class="card-meta-label">Latest Update</div><div class="card-meta-val">${esc(s.lastMajorUpdate)} · ${esc(s.launchDate.slice(0,4))}</div></div>
              </div>
              <div class="card-footer">
                <button class="status-cycle-btn ${cycleBtnClass(p.status)}" title="Click to cycle: Not Started → In Progress → Revised → Mastered" onclick="event.stopPropagation();window._app.cycleStatus('${esc(s.id)}')">● ${esc(p.status)}${p.confidence ? ` · ${"★".repeat(p.confidence)}` : ""}</button>
                <div style="display:flex;align-items:center;gap:4px;">
                  ${s.inNabard75 ? `<span class="badge badge-t3" style="font-size:9.5px;">NABARD</span>` : ""}
                  <button class="icon-btn ${p.bookmarked ? "bookmarked" : ""}" title="Toggle bookmark" onclick="event.stopPropagation();window._app.toggleBookmark('${esc(s.id)}')">
                    ${p.bookmarked ? "★" : "☆"}
                  </button>
                </div>
              </div>
            </article>`;
          }).join("")}</div>`;

    document.getElementById("view-explorer").innerHTML = `
      <div class="page-header">
        <div>
          <h2>Schemes Explorer (Arranged by Significance)</h2>
          <p>Click any status pill to cycle mastery instantly, or click a card for its full exam dossier &amp; implications matrix.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-sm" onclick="window.print()">Print View</button>
          <button class="btn btn-sm ${afc ? 'btn-danger' : ''}" onclick="window._app.resetFilters()">Clear Filters ${afc ? `(${afc})` : ""}</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="filter-grid">
          <div class="filter-field"><label>Importance Tier</label><select data-f="tier">
            <option value="all">All Tiers</option>
            <option value="1" ${f.tier==="1"?"selected":""}>Tier 1 · Critical (90–100)</option>
            <option value="2" ${f.tier==="2"?"selected":""}>Tier 2 · High (80–89)</option>
            <option value="3" ${f.tier==="3"?"selected":""}>Tier 3 · Important (73–79)</option>
            <option value="4" ${f.tier==="4"?"selected":""}>Tier 4 · Specialized (≤72)</option>
          </select></div>
          <div class="filter-field"><label>Status</label><select data-f="status">
            <option value="all">All Statuses</option>
            ${statuses.map(st => `<option value="${esc(st)}" ${f.status===st?"selected":""}>${esc(st)}</option>`).join("")}
          </select></div>
          <div class="filter-field"><label>Ministry</label><select data-f="ministry">
            <option value="all">All Ministries</option>
            ${ministries.map(m => `<option value="${esc(m)}" ${f.ministry===m?"selected":""}>${esc(m.replace(/^Ministry of /, ""))}</option>`).join("")}
          </select></div>
          <div class="filter-field"><label>Sector / Category</label><select data-f="category">
            <option value="all">All 15 Categories</option>
            ${categories.map(c => `<option value="${esc(c)}" ${f.category===c?"selected":""}>${esc(c)}</option>`).join("")}
          </select></div>
          <div class="filter-field"><label>Scheme Type</label><select data-f="schemeType">
            <option value="all">All Types</option>
            ${types.map(t => `<option value="${esc(t)}" ${f.schemeType===t?"selected":""}>${esc(t)}</option>`).join("")}
          </select></div>
          <div class="filter-field"><label>Prep Status</label><select data-f="prep">
            <option value="all">All Prep States</option>
            <option value="bookmarked" ${f.prep==="bookmarked"?"selected":""}>★ Bookmarked Only</option>
            <option value="Not Started" ${f.prep==="Not Started"?"selected":""}>Not Started</option>
            <option value="In Progress" ${f.prep==="In Progress"?"selected":""}>In Progress</option>
            <option value="Revised" ${f.prep==="Revised"?"selected":""}>Revised</option>
            <option value="Mastered" ${f.prep==="Mastered"?"selected":""}>Mastered</option>
          </select></div>
        </div>
        <div class="chip-row">
          <button class="chip ${f.delta==="all"?"active":""}" onclick="window._app.setDelta('all')">All Sources</button>
          <button class="chip delta ${f.delta==="post"?"active":""}" onclick="window._app.setDelta('post')">★ Post-18 Sep 2026 Delta</button>
          <button class="chip ${f.delta==="missing"?"active":""}" onclick="window._app.setDelta('missing')">Missing on myScheme</button>
          <button class="chip ${f.delta==="budget26"?"active":""}" onclick="window._app.setDelta('budget26')">Budget 2026–27 Highlight</button>
          <button class="chip ${f.delta==="nabard"?"active":""}" onclick="window._app.setDelta('nabard')">NABARD Core</button>
        </div>
      </div>

      <div class="results-toolbar">
        <div>Showing <strong>${filtered.length}</strong> of ${state.schemes.length} schemes ${state.search ? `matching "<strong>${esc(state.search)}</strong>"` : ""} ${afc ? `<span class="badge badge-status-budget">${afc} filter${afc>1?'s':''} active</span>` : ""}</div>
        <div style="display:flex;align-items:center;gap:8px;">
          <select id="sortSelect" style="padding:5px 8px;border:1px solid var(--border);border-radius:7px;background:var(--surface);color:var(--text);font-size:12px;">
            <option value="score-desc" ${f.sort==="score-desc"?"selected":""}>Sort: Significance Score (High → Low)</option>
            <option value="tier-asc" ${f.sort==="tier-asc"?"selected":""}>Sort: Tier (1 → 4)</option>
            <option value="date-desc" ${f.sort==="date-desc"?"selected":""}>Sort: Latest Update (Newest)</option>
            <option value="budget-desc" ${f.sort==="budget-desc"?"selected":""}>Sort: Largest Outlay</option>
            <option value="name-asc" ${f.sort==="name-asc"?"selected":""}>Sort: Name (A → Z)</option>
          </select>
          <button class="btn btn-sm ${f.layout==="grid"?"btn-primary":""}" onclick="window._app.setLayout('grid')">Cards</button>
          <button class="btn btn-sm ${f.layout==="table"?"btn-primary":""}" onclick="window._app.setLayout('table')">Table</button>
        </div>
      </div>
      ${cardsHtml}
    `;

    document.querySelectorAll('#view-explorer select[data-f]').forEach(sel => {
      sel.addEventListener("change", () => { state.filters[sel.dataset.f] = sel.value; renderExplorer(); });
    });
    const sortEl = document.getElementById("sortSelect");
    if (sortEl) sortEl.addEventListener("change", () => { state.filters.sort = sortEl.value; renderExplorer(); });
  }

  // 3. RADAR VIEW
  function renderRadar() {
    const delta = state.schemes
      .filter(s => s.postMySchemeDelta)
      .sort((a, b) => String(b.lastMajorUpdate).localeCompare(String(a.lastMajorUpdate)));
    const missing = state.schemes.filter(s => s.mySchemeStatus === "Missing on myScheme");
    const alerts = state.schemes.filter(s =>
      s.status === "Concluded / Pilot Ended" ||
      (s.formerName && s.formerName.toLowerCase().includes("mgnrega")) ||
      (s.formerName && s.formerName.toLowerCase().includes("nsap")) ||
      s.id === "epf-scheme"
    );

    document.getElementById("view-radar").innerHTML = `
      <div class="page-header">
        <div>
          <h2>Post-myScheme Update Radar (Since 18 Sep 2026)</h2>
          <p>myScheme.gov.in footer reads <strong>Last Updated On : 18/09/2026 | v-3.1.27</strong>. Every verified approval, launch &amp; guideline update after that date appears below.</p>
        </div>
        <button class="btn btn-accent" onclick="window._app.startQuickQuiz('quiz','post')">Quiz on Post-18 Sep Updates →</button>
      </div>

      <div class="grid-2">
        <div class="panel">
          <h3>Confirmed Missing Flagships on myScheme <span class="muted">${missing.length} verified absent</span></h3>
          ${missing.map(s => `<div style="padding:10px 6px;border-bottom:1px solid var(--border);cursor:pointer;border-radius:6px;" onmouseover="this.style.background='var(--navy-soft)'" onmouseout="this.style.background='transparent'" onclick="window._app.openDrawer('${esc(s.id)}')">
            <span class="badge badge-missing">ABSENT</span> <strong style="color:var(--navy);">${esc(s.acronym)}</strong> — ${esc(s.name)}
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(s.latestMilestone)}</div>
          </div>`).join("")}
        </div>
        <div class="panel">
          <h3>High-Yield Status Traps &amp; Reforms <span class="muted">Exam Alerts</span></h3>
          ${alerts.map(s => `<div style="padding:10px 6px;border-bottom:1px solid var(--border);cursor:pointer;border-radius:6px;" onmouseover="this.style.background='var(--navy-soft)'" onmouseout="this.style.background='transparent'" onclick="window._app.openDrawer('${esc(s.id)}')">
            <span class="badge ${statusClass(s.status)}">${esc(s.status)}</span> <strong style="color:var(--navy);">${esc(s.acronym)}</strong>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(s.priorityRationale)}</div>
          </div>`).join("")}
        </div>
      </div>

      <h3 style="margin:10px 0 12px;color:var(--navy);">Chronological Approvals &amp; Launches (18 Sep 2026 – 26 Dec 2026) · ${delta.length} entries</h3>
      <div class="timeline">
        ${delta.map(s => `
          <div class="tl-item" onclick="window._app.openDrawer('${esc(s.id)}')">
            <div>
              <div class="tl-date">${esc(s.lastMajorUpdate)}</div>
              <span class="badge badge-t${s.tier}" style="margin-top:5px;">T${s.tier} · ${s.significanceScore}</span>
            </div>
            <div class="tl-body">
              <h4>${esc(s.name)} <span style="color:var(--saffron);font-weight:700;">(${esc(s.acronym)})</span></h4>
              <div style="font-size:11.5px;color:var(--text-faint);margin-bottom:4px;">${esc(s.ministry)} · Outlay: <strong>${esc(s.budget.totalOutlay)}</strong></div>
              <p>${esc(s.latestMilestone)} — ${esc(s.purpose)}</p>
            </div>
          </div>
        `).join("")}
      </div>
    `;
  }

  // 4. MATRIX VIEW
  function renderMatrix() {
    const ref = (BASE_DB.meta && BASE_DB.meta.mySchemeReference) || { categories: [], ministries: [] };
    const ourCat = {}, ourMin = {};
    state.schemes.forEach(s => {
      ourCat[s.category] = (ourCat[s.category] || 0) + 1;
      ourMin[s.ministry] = (ourMin[s.ministry] || 0) + 1;
    });
    const catRows = (ref.categories || []).map(c => {
      const cnt = ourCat[c.name] || 0;
      return `<tr class="clickable" onclick="window._app.go('explorer',{category:'${esc(c.name)}'})">
        <td><strong>${esc(c.name)}</strong></td><td>${c.total}</td><td>${c.central}</td>
        <td><strong style="color:${cnt?'var(--emerald)':'var(--text-faint)'}">${cnt}</strong></td>
      </tr>`;
    }).join("");
    const minRows = (ref.ministries || []).map(m => {
      const cnt = ourMin[m.name] || 0;
      return `<tr class="${cnt?'clickable':''}" ${cnt?`onclick="window._app.go('explorer',{ministry:'${esc(m.name)}'})"`:""}>
        <td><strong>${esc(m.name)}</strong></td><td>${m.centralCount}</td>
        <td><strong style="color:${cnt?'var(--emerald)':'var(--text-faint)'}">${cnt}</strong></td>
        <td>${cnt ? '<span class="badge badge-status-new">Covered →</span>' : '<span class="badge badge-t4">Catalog Ref</span>'}</td>
      </tr>`;
    }).join("");

    document.getElementById("view-matrix").innerHTML = `
      <div class="page-header">
        <div>
          <h2>Ministries &amp; Categories Matrix (myScheme 771 Central Benchmark)</h2>
          <p>Click any category or covered ministry row to jump directly into filtered Schemes Explorer.</p>
        </div>
      </div>
      <div class="grid-2">
        <div class="panel"><h3>All 15 myScheme Categories</h3>
          <div class="table-wrap" style="box-shadow:none;border:0;"><table><thead><tr><th>Category</th><th>Total</th><th>Central</th><th>In DB</th></tr></thead><tbody>${catRows}</tbody></table></div>
        </div>
        <div class="panel"><h3>All 53 Central Ministries / Depts</h3>
          <div class="table-wrap" style="box-shadow:none;border:0;max-height:600px;overflow-y:auto;"><table><thead><tr><th>Ministry / Department</th><th>myScheme</th><th>In DB</th><th>Status</th></tr></thead><tbody>${minRows}</tbody></table></div>
        </div>
      </div>
    `;
  }

  // 5. COMPARE VIEW
  function renderCompare() {
    const opts = state.schemes.map(s => `<option value="${esc(s.id)}">${esc(s.acronym)} — ${esc(s.name)}</option>`).join("");
    const sel = state.compareIds.map(id => state.schemes.find(s => s.id === id)).filter(Boolean);
    const fields = [
      ["Significance Tier & Score", s => `T${s.tier} · ${s.significanceScore}/100`],
      ["Status", s => s.status],
      ["Scheme Type", s => s.schemeType],
      ["Nodal Ministry", s => s.ministry],
      ["Launch / Latest Update", s => `${s.launchDate} → ${s.lastMajorUpdate}`],
      ["Horizon", s => s.horizon],
      ["FY 2026–27 BE", s => s.budget.fy2026_27],
      ["Total Multi-Year Outlay", s => s.budget.totalOutlay],
      ["Funding Pattern", s => s.budget.fundingPattern],
      ["Purpose", s => s.purpose],
      ["Eligibility", s => s.eligibility],
      ["Exclusions", s => s.exclusions || "—"],
      ["Economic Implications", s => s.implications.economic],
      ["Key Challenges", s => s.implications.challenges],
      ["High-Yield Exam Facts", s => (s.examPerspective.highYieldFacts || []).join(" • ")],
      ["myScheme Status", s => s.mySchemeStatus]
    ];

    document.getElementById("view-compare").innerHTML = `
      <div class="page-header"><div><h2>Side-by-Side Scheme Comparison</h2><p>Spot subtle exam distinctions (premiums, income caps, funding shares, replaced acts) instantly.</p></div></div>
      <div class="panel" style="margin-bottom:14px;">
        <div class="chip-row" style="margin-bottom:12px;">
          <span style="font-size:11.5px;color:var(--text-faint);font-weight:700;">Presets:</span>
          <button class="chip" onclick="window._app.setCompare(['pm-kisan','pm-ddky','pmfby'])">Agri Core</button>
          <button class="chip" onclick="window._app.setCompare(['pmjjby','pmsby','apy'])">Jan Suraksha</button>
          <button class="chip" onclick="window._app.setCompare(['vb-g-ram-g','pmvbry','pm-internship'])">Jobs &amp; Labour</button>
          <button class="chip" onclick="window._app.setCompare(['pmay-g','pmay-u-2','pm-svanidhi'])">Housing &amp; Urban</button>
          <button class="chip" onclick="window._app.setCompare(['pm-surya-ghar','pm-kusum','pm-surya-sarovar'])">Solar Trio</button>
          <button class="chip" onclick="window._app.setCompare(['ups','nps-swasthya','nps-all-citizen'])">Pension Trio</button>
        </div>
        <div class="grid-3" style="margin-bottom:0;">
          ${[0,1,2].map(i => `<select class="cmp-sel" data-idx="${i}" style="padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--surface-alt);color:var(--text);font-size:12.5px;">${opts}</select>`).join("")}
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th style="width:180px;">Attribute</th>${sel.map(s => `<th style="cursor:pointer;" onclick="window._app.openDrawer('${esc(s.id)}')">${esc(s.acronym)} <div style="font-weight:400;text-transform:none;font-size:11px;color:var(--text-muted);">${esc(s.name)}</div></th>`).join("")}</tr></thead>
        <tbody>${fields.map(([label, fn]) => `<tr><td><strong>${esc(label)}</strong></td>${sel.map(s => `<td style="font-size:12.5px;">${esc(fn(s))}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>
    `;
    document.querySelectorAll(".cmp-sel").forEach(el => {
      const idx = Number(el.dataset.idx);
      el.value = state.compareIds[idx] || "";
      el.addEventListener("change", () => { state.compareIds[idx] = el.value; renderCompare(); });
    });
  }

  // 6. 3D FLASHCARDS & QUIZ
  function buildDeck() {
    const tf = state.quiz.tierFilter;
    let pool = state.schemes.filter(s => tf === "all" ? true : tf === "bm" ? getProg(s.id).bookmarked : tf === "post" ? s.postMySchemeDelta : String(s.tier) === tf);
    if (!pool.length) pool = state.schemes;
    state.quiz.deck = pool.slice().sort(() => Math.random() - 0.5);
    state.quiz.index = 0;
    state.quiz.flipped = false;
  }

  function buildQuizList() {
    const tf = state.quiz.tierFilter;
    let pool = state.schemes.filter(s => tf === "all" ? true : tf === "bm" ? getProg(s.id).bookmarked : tf === "post" ? s.postMySchemeDelta : String(s.tier) === tf);
    if (pool.length < 4) pool = state.schemes;
    const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, Math.min(10, pool.length));
    state.quiz.qList = shuffled.map(s => {
      const qType = Math.floor(Math.random() * 3);
      let prompt = "", answer = "", distractors = [];
      if (qType === 0) {
        prompt = `Which Ministry administers "${s.name}" (${s.acronym})?`;
        answer = s.ministry;
        distractors = Array.from(new Set(state.schemes.filter(x => x.ministry !== answer).map(x => x.ministry)));
      } else if (qType === 1) {
        prompt = `What is the primary financial outlay / FY 2026-27 allocation for ${s.acronym}?`;
        answer = s.budget.totalOutlay.length < 95 ? s.budget.totalOutlay : s.budget.fy2026_27;
        distractors = Array.from(new Set(state.schemes.filter(x => x.id !== s.id).map(x => x.budget.totalOutlay.length < 95 ? x.budget.totalOutlay : x.budget.fy2026_27).filter(v => v !== answer)));
      } else {
        prompt = `Which scheme matches this core purpose: "${s.purpose}"?`;
        answer = `${s.acronym} — ${s.name}`;
        distractors = state.schemes.filter(x => x.id !== s.id).map(x => `${x.acronym} — ${x.name}`);
      }
      distractors = distractors.sort(() => Math.random() - 0.5).slice(0, 3);
      return { scheme: s, prompt, answer, options: [answer, ...distractors].sort(() => Math.random() - 0.5) };
    });
    state.quiz.qIndex = 0; state.quiz.qScore = 0; state.quiz.qAnswered = false;
  }

  function renderQuiz() {
    if (!state.quiz.deck.length) buildDeck();
    if (!state.quiz.qList.length) buildQuizList();
    const qz = state.quiz;

    let body = "";
    if (qz.mode === "flashcard") {
      const card = qz.deck[qz.index % qz.deck.length];
      body = `
        <div class="flashcard-scene">
          <div class="flashcard ${qz.flipped ? 'flipped' : ''}" id="activeFlashcard" onclick="window._app.flipCard()">
            <div class="fc-face fc-front">
              <div class="flashcard-front-meta">Card ${qz.index + 1} / ${qz.deck.length} · ${tierLabel(card.tier)} · ${esc(card.status)}</div>
              <h3 class="flashcard-title">${esc(card.name)}</h3>
              <div style="font-size:16px;color:var(--saffron);font-weight:800;margin-bottom:16px;">${esc(card.acronym)}</div>
              <p style="color:var(--text-muted);font-size:13px;">Recall: <strong>Nodal Ministry · Outlay · Eligibility · 2 High-Yield Numbers · Implications</strong></p>
              <div style="margin-top:18px;font-size:11.5px;color:var(--text-faint);">Click card or press <kbd style="background:var(--surface-alt);color:var(--text);border-color:var(--border-strong);">Space</kbd> to flip ↻</div>
            </div>
            <div class="fc-face fc-back">
              <div class="flashcard-front-meta" style="color:var(--emerald);">ANSWER · ${esc(card.ministry)}</div>
              <p style="margin:0 0 8px;font-size:13px;"><strong>Purpose:</strong> ${esc(card.purpose)}</p>
              <p style="margin:0 0 8px;font-size:12.5px;"><strong>Outlay / BE 2026-27:</strong> ${esc(card.budget.fy2026_27)} | ${esc(card.budget.totalOutlay)}</p>
              <p style="margin:0 0 8px;font-size:12.5px;"><strong>Eligibility:</strong> ${esc(card.eligibility)}</p>
              <ul style="margin:4px 0 0;padding-left:18px;font-size:12.5px;">${(card.examPerspective.highYieldFacts || []).map(h => `<li>${esc(h)}</li>`).join("")}</ul>
            </div>
          </div>
        </div>
        <div style="display:flex;justify-content:center;gap:9px;margin-top:18px;flex-wrap:wrap;">
          <button class="btn" onclick="window._app.cardAction('prev')">← Prev</button>
          <button class="btn btn-danger" onclick="window._app.cardRate('${esc(card.id)}','In Progress',2)">Needs Review</button>
          <button class="btn btn-primary" onclick="window._app.cardRate('${esc(card.id)}','Revised',4)">Revised ✓</button>
          <button class="btn btn-emerald" onclick="window._app.cardRate('${esc(card.id)}','Mastered',5)">Mastered ★</button>
          <button class="btn" onclick="window._app.cardAction('next')">Next →</button>
        </div>
      `;
    } else {
      if (qz.qIndex >= qz.qList.length) {
        const scorePct = Math.round((qz.qScore / qz.qList.length) * 100);
        body = `<div class="panel" style="text-align:center;padding:38px;">
          <div style="font-size:44px;margin-bottom:6px;">${scorePct >= 80 ? "🏆" : scorePct >= 50 ? "👍" : "📚"}</div>
          <h3 style="justify-content:center;font-size:24px;">Quiz Complete: ${qz.qScore} / ${qz.qList.length}</h3>
          <p style="color:var(--text-muted);font-size:14px;">Accuracy: <strong>${scorePct}%</strong></p>
          <button class="btn btn-primary" onclick="window._app.newQuiz()">Start New 10-Q Quiz</button>
        </div>`;
      } else {
        const q = qz.qList[qz.qIndex];
        body = `<div class="panel">
          <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--saffron);font-weight:800;margin-bottom:8px;">
            <span>QUESTION ${qz.qIndex + 1} / ${qz.qList.length}</span><span>SCORE: ${qz.qScore}</span>
          </div>
          <div class="bar-track" style="margin-bottom:14px;height:6px;"><div class="bar-fill" style="width:${((qz.qIndex)/qz.qList.length)*100}%;background:var(--saffron);"></div></div>
          <h3 style="font-size:16.5px;line-height:1.4;margin-bottom:16px;">${esc(q.prompt)}</h3>
          <div>${q.options.map((opt, idx) => `<button class="quiz-opt" data-opt="${idx}" onclick="window._app.answerQuiz(${idx})">${String.fromCharCode(65+idx)}. ${esc(opt)}</button>`).join("")}</div>
          <div id="quizFeedback" style="margin-top:12px;"></div>
        </div>`;
      }
    }

    document.getElementById("view-quiz").innerHTML = `
      <div class="page-header"><div><h2>Active Recall — 3D Flashcards &amp; MCQ Quiz</h2><p>Keys in Flashcards: <strong>Space</strong> flip · <strong>←/→</strong> previous/next card.</p></div></div>
      <div class="study-shell">
        <div class="panel" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm ${qz.mode==='flashcard'?'btn-primary':''}" onclick="window._app.setQuizMode('flashcard')">3D Flashcards</button>
            <button class="btn btn-sm ${qz.mode==='quiz'?'btn-primary':''}" onclick="window._app.setQuizMode('quiz')">MCQ Quiz</button>
          </div>
          <select id="quizTierSel" style="padding:5px 9px;border-radius:7px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:12px;">
            <option value="all" ${qz.tierFilter==='all'?'selected':''}>All ${state.schemes.length} Schemes</option>
            <option value="1" ${qz.tierFilter==='1'?'selected':''}>Tier 1 Critical Only</option>
            <option value="2" ${qz.tierFilter==='2'?'selected':''}>Tier 2 High Priority</option>
            <option value="post" ${qz.tierFilter==='post'?'selected':''}>Post-18 Sep 2026 Only</option>
            <option value="bm" ${qz.tierFilter==='bm'?'selected':''}>Bookmarked Only</option>
          </select>
        </div>
        ${body}
      </div>
    `;
    const qt = document.getElementById("quizTierSel");
    if (qt) qt.addEventListener("change", () => { state.quiz.tierFilter = qt.value; buildDeck(); buildQuizList(); renderQuiz(); });
  }

  // 7. DATABASE MANAGER
  function renderManage() {
    const customCount = (state.customOverlay.added || []).length;
    const updCount = Object.keys(state.customOverlay.updated || {}).length;
    const categories = ((BASE_DB.meta && BASE_DB.meta.mySchemeReference && BASE_DB.meta.mySchemeReference.categories) || []).map(c => c.name);
    document.getElementById("view-manage").innerHTML = `
      <div class="page-header"><div><h2>Scalable Database Manager</h2><p>Add schemes locally, merge JSON update packs, export master JSON, or back up study progress.</p></div></div>
      <div class="grid-2">
        <div class="panel">
          <h3>Export &amp; Backup Tools</h3>
          <p style="font-size:12.5px;color:var(--text-muted);margin-top:0;">Local overlay currently holds <strong>${customCount}</strong> added and <strong>${updCount}</strong> edited scheme(s).</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
            <button class="btn btn-primary" onclick="window._app.exportFullDb()">Export Merged schemes_db.json</button>
            <button class="btn" onclick="window._app.exportProgress()">Backup Study Progress</button>
            <button class="btn btn-danger" onclick="window._app.clearOverlay()">Clear Local Overlay</button>
          </div>
          <div class="form-group"><label>Restore Study Progress Backup (.json)</label><input type="file" accept=".json" id="importProgFile" /></div>
        </div>
        <div class="panel">
          <h3>Merge JSON Update Pack</h3>
          <p style="font-size:12.5px;color:var(--text-muted);margin-top:0;">Paste or upload a JSON array of new/updated scheme objects (matched by <code>id</code>).</p>
          <textarea id="mergeJsonInput" style="width:100%;height:96px;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--surface-alt);color:var(--text);font-family:Consolas,monospace;font-size:11.5px;" placeholder='[{"id":"new-scheme-2027","name":"...","acronym":"..."}]'></textarea>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center;">
            <button class="btn btn-accent" onclick="window._app.mergeFromText()">Merge JSON Pack</button>
            <input type="file" accept=".json" id="mergeFileInput" style="font-size:11.5px;" />
          </div>
        </div>
      </div>
      <div class="panel">
        <h3>Add New Scheme Manually</h3>
        <form id="addSchemeForm" class="form-grid">
          <div class="form-group"><label>Unique ID (kebab-case) *</label><input name="id" required placeholder="e.g. pm-vikas-2027" /></div>
          <div class="form-group"><label>Acronym *</label><input name="acronym" required placeholder="e.g. PM-VIKAS" /></div>
          <div class="form-group full"><label>Full Scheme Name *</label><input name="name" required placeholder="Official Government of India scheme name" /></div>
          <div class="form-group"><label>Nodal Ministry *</label><input name="ministry" required placeholder="e.g. Ministry of Finance" /></div>
          <div class="form-group"><label>Category</label><select name="category">${categories.map(c => `<option>${esc(c)}</option>`).join("")}</select></div>
          <div class="form-group"><label>Status</label><select name="status"><option>Newly Launched</option><option>Active</option><option>Revamped / Upgraded</option><option>Extended</option><option>Budget Announced</option><option>Merged / Replaced</option><option>Concluded / Pilot Ended</option></select></div>
          <div class="form-group"><label>Importance Tier &amp; Score</label><div style="display:flex;gap:6px;"><select name="tier"><option value="1">Tier 1 Critical</option><option value="2">Tier 2 High</option><option value="3" selected>Tier 3 Important</option><option value="4">Tier 4 Specialized</option></select><input name="significanceScore" type="number" min="1" max="100" value="80" /></div></div>
          <div class="form-group"><label>Launch Date</label><input name="launchDate" value="2026-12-26" /></div>
          <div class="form-group"><label>FY 2026–27 / Annual BE</label><input name="fy2026_27" placeholder="e.g. ₹5,000 crore (BE)" /></div>
          <div class="form-group"><label>Total Outlay</label><input name="totalOutlay" placeholder="e.g. ₹25,000 crore (2026–31)" /></div>
          <div class="form-group"><label>Funding Pattern</label><input name="fundingPattern" placeholder="e.g. 100% Central Sector" /></div>
          <div class="form-group full"><label>Core Purpose *</label><textarea name="purpose" required rows="2"></textarea></div>
          <div class="form-group full"><label>Eligibility</label><textarea name="eligibility" rows="2"></textarea></div>
          <div class="form-group full"><label>Key Features (one per line)</label><textarea name="keyFeatures" rows="3"></textarea></div>
          <div class="form-group"><label>Economic Implication</label><input name="impEcon" /></div>
          <div class="form-group"><label>Social Implication</label><input name="impSoc" /></div>
          <div class="form-group full"><label>High-Yield Exam Facts (one per line)</label><textarea name="facts" rows="2"></textarea></div>
          <div class="form-group full"><button class="btn btn-primary" type="submit">Add Scheme to Database</button></div>
        </form>
      </div>
    `;
    document.getElementById("importProgFile").addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(txt => { try { state.progress = JSON.parse(txt); saveProgress(); toast("Study progress restored!"); renderOverview(); } catch { toast("Invalid progress JSON file."); } });
    });
    document.getElementById("mergeFileInput").addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(txt => { document.getElementById("mergeJsonInput").value = txt; toast("Loaded file — click Merge JSON Pack."); });
    });
    document.getElementById("addSchemeForm").addEventListener("submit", e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const id = fd.get("id").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      const newObj = {
        id, name: fd.get("name").trim(), acronym: fd.get("acronym").trim(), formerName: null,
        ministry: fd.get("ministry").trim(), implementingAgency: fd.get("ministry").trim(),
        category: fd.get("category"), secondaryTags: ["Local Addition"], schemeType: "Central Sector Scheme",
        status: fd.get("status"), tier: Number(fd.get("tier")) || 3, significanceScore: Number(fd.get("significanceScore")) || 75,
        priorityRationale: "Added via local Database Manager.", launchDate: fd.get("launchDate") || "2026-12-26",
        lastMajorUpdate: fd.get("launchDate") || "2026-12-26", horizon: "Ongoing", purpose: fd.get("purpose").trim(),
        keyFeatures: String(fd.get("keyFeatures") || "").split("\n").map(x => x.trim()).filter(Boolean),
        eligibility: fd.get("eligibility") || "Refer official guidelines.", exclusions: "—",
        budget: { fy2026_27: fd.get("fy2026_27") || "Not specified", totalOutlay: fd.get("totalOutlay") || "Not specified", fundingPattern: fd.get("fundingPattern") || "Central Sector" },
        latestMilestone: "Added locally on " + new Date().toISOString().slice(0, 10),
        implications: { economic: fd.get("impEcon") || "—", social: fd.get("impSoc") || "—", governance: "—", challenges: "—" },
        examPerspective: { exams: ["NABARD Grade A", "UPSC", "RBI Grade B"], highYieldFacts: String(fd.get("facts") || "").split("\n").map(x => x.trim()).filter(Boolean), sdgLink: "—", relatedSchemes: [] },
        mySchemeStatus: "New After 18/09/2026", mySchemeUrl: null, inNabard75: false, postMySchemeDelta: true,
        sources: ["User Entry"], recordUpdatedOn: new Date().toISOString().slice(0, 10)
      };
      state.customOverlay.added.push(newObj); saveOverlay();
      toast(`Added "${newObj.acronym}" to your database!`); renderManage();
    });
  }

  // 8. CHANGELOG VIEW
  function renderChangelog() {
    const log = (BASE_DB.meta && BASE_DB.meta.changeLog) || [];
    const macro = (BASE_DB.meta && BASE_DB.meta.budgetMacro2026_27) || {};
    document.getElementById("view-changelog").innerHTML = `
      <div class="page-header"><div><h2>Future Update Guide &amp; Version History</h2><p>Keep this database &amp; PDF continuously fresh across Union Budgets and Cabinet approvals.</p></div></div>
      <div class="panel" style="margin-bottom:16px;">
        <h3>Copy-Paste Prompts for Future AI Updates</h3>
        <div class="code-box">Update Govt_Schemes_Hub in g:\\My Drive\\ROSNET\\Tst_Bench\\Govt_Schemes_Hub: check PIB &amp; official sources for all Central schemes launched, Cabinet-approved, renamed, or discontinued AFTER ${esc(BASE_DB.meta.lastUpdated || "2026-12-26")}. Add/update them in data/modules/, bump meta.json changelog &amp; lastUpdated, run tools/build_and_validate.ps1, and regenerate GoI_Schemes_Exam_Compendium_2026.pdf.</div>
        <div class="code-box" style="margin-top:10px;">Update all Union Budget 2027-28 scheme allocations (BE/RE) inside Govt_Schemes_Hub/data/modules/, add new Budget 2027-28 schemes, run validation, and rebuild the interactive app data bundle and structured PDF.</div>
      </div>
      <div class="grid-2">
        <div class="panel"><h3>Database Changelog</h3>${log.map(l => `<div style="padding:10px 0;border-bottom:1px solid var(--border);"><span class="badge badge-status-active">${esc(l.version)}</span> <strong style="margin-left:6px;">${esc(l.date)}</strong><p style="margin:6px 0 0;font-size:12.5px;color:var(--text-muted);">${esc(l.summary)}</p></div>`).join("")}</div>
        <div class="panel"><h3>Union Budget 2026–27 Three Kartavyas</h3><ul>${(macro.threeKartavyas || []).map(k => `<li style="margin-bottom:6px;font-size:13px;">${esc(k)}</li>`).join("")}</ul>
          <p style="font-size:12px;color:var(--text-muted);"><strong>Total Exp:</strong> ${esc(macro.totalExpenditure)}<br/><strong>Receipts (ex-borrowing):</strong> ${esc(macro.totalReceiptsExBorrowing)}<br/><strong>Nominal GDP assumption:</strong> ${esc(macro.nominalGdpGrowth)}</p>
        </div>
      </div>
    `;
  }

  // DRAWER (with Prev/Next navigation!)
  function openDrawer(id) {
    const idx = state.schemes.findIndex(x => x.id === id);
    if (idx < 0) return;
    const s = state.schemes[idx];
    const prevS = state.schemes[(idx - 1 + state.schemes.length) % state.schemes.length];
    const nextS = state.schemes[(idx + 1) % state.schemes.length];
    state.activeSchemeId = id;
    const p = getProg(id);
    const rels = (s.examPerspective && s.examPerspective.relatedSchemes) || [];

    document.getElementById("drawerContent").innerHTML = `
      <div class="drawer-header">
        <button class="close-btn" onclick="window._app.closeDrawer()" aria-label="Close">×</button>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="badge badge-t${s.tier}">${tierLabel(s.tier)} · ${s.significanceScore}/100</span>
          <span class="badge ${statusClass(s.status)}">${esc(s.status)}</span>
          ${s.postMySchemeDelta ? '<span class="badge badge-delta">POST-18 SEP 2026</span>' : ""}
          ${s.mySchemeStatus === "Missing on myScheme" ? '<span class="badge badge-missing">MISSING ON MYSCHEME</span>' : ""}
        </div>
        <h2>${esc(s.name)}</h2>
        <div class="drawer-sub"><strong>${esc(s.acronym)}</strong>${s.formerName ? ` · Formerly: ${esc(s.formerName)}` : ""} · ${esc(s.ministry)}</div>
        <div class="drawer-nav">
          <button class="btn btn-sm btn-ghost-light" onclick="window._app.openDrawer('${esc(prevS.id)}')">← ${esc(prevS.acronym)}</button>
          <button class="btn btn-sm btn-ghost-light" onclick="window._app.openDrawer('${esc(nextS.id)}')">${esc(nextS.acronym)} →</button>
          <button class="btn btn-sm btn-accent" onclick="window._app.jumpCompare('${esc(s.id)}')">Compare</button>
        </div>
      </div>
      <div class="drawer-body">
        <div style="font-size:12px;color:var(--text-muted);display:flex;flex-wrap:wrap;gap:14px;">
          <span><strong>Type:</strong> ${esc(s.schemeType)}</span>
          <span><strong>Launched:</strong> ${esc(s.launchDate)}</span>
          <span><strong>Latest Update:</strong> ${esc(s.lastMajorUpdate)}</span>
          <span><strong>Horizon:</strong> ${esc(s.horizon || "—")}</span>
        </div>

        <div class="tracker-box">
          <div class="tracker-row">
            <label style="font-size:11.5px;font-weight:700;color:var(--navy);">Prep Status:</label>
            <select id="dPrepStatus" style="padding:5px 8px;border-radius:6px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:12px;">
              ${STATUS_CYCLE.map(st => `<option ${p.status===st?"selected":""}>${st}</option>`).join("")}
            </select>
            <label style="font-size:11.5px;font-weight:700;color:var(--navy);margin-left:8px;">Confidence:</label>
            <span id="dStars">${[1,2,3,4,5].map(n => `<button class="star-btn ${n <= p.confidence ? 'filled':''}" data-star="${n}">★</button>`).join("")}</span>
            <button class="btn btn-sm" style="margin-left:auto;" id="dBookmarkBtn">${p.bookmarked ? "★ Bookmarked" : "☆ Bookmark"}</button>
          </div>
          <textarea id="dNotes" placeholder="Personal exam notes, mnemonics, descriptive bullet hooks (auto-saved locally)...">${esc(p.notes || "")}</textarea>
        </div>

        <div class="dossier-section"><h4>Core Purpose &amp; Priority Rationale</h4><p style="margin:0 0 6px;font-size:13.5px;"><strong>${esc(s.purpose)}</strong></p><p style="margin:0;font-size:12px;color:var(--text-muted);"><em>Why Exam-Critical:</em> ${esc(s.priorityRationale || "")}</p></div>
        <div class="dossier-section"><h4>Budget Allotment &amp; Latest Milestone</h4>
          <div class="budget-strip">
            <div class="budget-tile"><div class="lbl">FY 2026–27 (BE)</div><div class="val">${esc(s.budget.fy2026_27)}</div></div>
            <div class="budget-tile"><div class="lbl">Total Outlay</div><div class="val">${esc(s.budget.totalOutlay)}</div></div>
            <div class="budget-tile"><div class="lbl">Funding Pattern</div><div class="val">${esc(s.budget.fundingPattern)}</div></div>
          </div>
          ${s.latestMilestone ? `<p style="margin:8px 0 0;font-size:12.5px;background:var(--saffron-soft);padding:8px 10px;border-radius:7px;border-left:3px solid var(--saffron);"><strong>Latest Milestone:</strong> ${esc(s.latestMilestone)}</p>` : ""}
        </div>
        <div class="dossier-section"><h4>Key Provisions &amp; Features</h4><ul>${(s.keyFeatures || []).map(k => `<li>${esc(k)}</li>`).join("")}</ul></div>
        <div class="grid-2" style="margin-bottom:0;">
          <div class="dossier-section"><h4>Eligibility</h4><p style="margin:0;font-size:12.5px;">${esc(s.eligibility)}</p></div>
          <div class="dossier-section"><h4>Exclusions</h4><p style="margin:0;font-size:12.5px;">${esc(s.exclusions || "Refer official guidelines.")}</p></div>
        </div>
        <div class="dossier-section"><h4>Implications Matrix (Descriptive Answer Fuel)</h4>
          <div class="implications-grid">
            <div class="imp-card econ"><strong>Economic Impact</strong><p>${esc(s.implications.economic)}</p></div>
            <div class="imp-card soc"><strong>Social Impact</strong><p>${esc(s.implications.social)}</p></div>
            <div class="imp-card gov"><strong>Governance / Fiscal</strong><p>${esc(s.implications.governance)}</p></div>
            <div class="imp-card chal"><strong>Challenges / Critiques</strong><p>${esc(s.implications.challenges)}</p></div>
          </div>
        </div>
        <div class="dossier-section"><h4>Exam Perspective &amp; High-Yield Facts</h4>
          <p style="margin:0 0 6px;font-size:12px;"><strong>Target Exams:</strong> ${esc((s.examPerspective.exams || []).join(", "))} · <strong>SDG Link:</strong> ${esc(s.examPerspective.sdgLink || "—")}</p>
          <ul>${(s.examPerspective.highYieldFacts || []).map(f => `<li><strong>${esc(f)}</strong></li>`).join("")}</ul>
          ${rels.length ? `<div style="margin-top:8px;"><span style="font-size:11.5px;font-weight:700;color:var(--text-faint);margin-right:6px;">Related:</span>${rels.map(rid => { const rs = state.schemes.find(x => x.id === rid); return rs ? `<span class="pill-link" onclick="window._app.openDrawer('${esc(rs.id)}')">${esc(rs.acronym)}</span>` : ""; }).join("")}</div>` : ""}
        </div>
        <div class="dossier-section" style="font-size:12px;color:var(--text-muted);"><h4>Verification &amp; Sources</h4>
          <div><strong>Agency:</strong> ${esc(s.implementingAgency)}</div>
          <div><strong>myScheme Status:</strong> ${esc(s.mySchemeStatus)} ${s.mySchemeUrl ? `· <a href="${esc(s.mySchemeUrl)}" target="_blank" rel="noopener">Open on myScheme.gov.in ↗</a>` : ""}</div>
          <div><strong>Sources:</strong> ${esc((s.sources || []).join(" · "))} (Verified: ${esc(s.recordUpdatedOn || "")})</div>
        </div>
      </div>
    `;
    document.getElementById("drawerBackdrop").classList.add("open");

    document.getElementById("dPrepStatus").addEventListener("change", e => {
      setProg(id, { status: e.target.value }); toast(`Marked "${s.acronym}" as ${e.target.value}`); refreshCurrent();
    });
    document.querySelectorAll("#dStars .star-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const n = Number(btn.dataset.star);
        setProg(id, { confidence: n });
        document.querySelectorAll("#dStars .star-btn").forEach(b => b.classList.toggle("filled", Number(b.dataset.star) <= n));
        toast(`Confidence: ${"★".repeat(n)}`); refreshCurrent();
      });
    });
    document.getElementById("dBookmarkBtn").addEventListener("click", () => {
      const cur = !getProg(id).bookmarked;
      setProg(id, { bookmarked: cur });
      document.getElementById("dBookmarkBtn").textContent = cur ? "★ Bookmarked" : "☆ Bookmark";
      toast(cur ? `Bookmarked ${s.acronym}` : `Removed bookmark`); refreshCurrent();
    });
    let noteT;
    document.getElementById("dNotes").addEventListener("input", e => {
      clearTimeout(noteT);
      noteT = setTimeout(() => { setProg(id, { notes: e.target.value }); }, 280);
    });
  }

  function closeDrawer() {
    document.getElementById("drawerBackdrop").classList.remove("open");
    state.activeSchemeId = null;
  }

  function refreshCurrent() {
    if (state.view === "overview") renderOverview();
    else if (state.view === "explorer") renderExplorer();
    else if (state.view === "radar") renderRadar();
    else if (state.view === "matrix") renderMatrix();
    else if (state.view === "compare") renderCompare();
    else if (state.view === "quiz") renderQuiz();
    else if (state.view === "manage") renderManage();
    else if (state.view === "changelog") renderChangelog();
  }

  function go(view, filterPatch) {
    state.view = view;
    if (filterPatch) {
      state.filters = Object.assign(state.filters, { tier:"all", status:"all", ministry:"all", category:"all", schemeType:"all", delta:"all", prep:"all" }, filterPatch);
    }
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.id === "view-" + view));
    document.getElementById("sidebar").classList.remove("open");
    refreshCurrent();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function downloadFile(name, content) {
    const blob = new Blob([content], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window._app = {
    go, openDrawer, closeDrawer,
    toggleBookmark(id) {
      const cur = !getProg(id).bookmarked;
      setProg(id, { bookmarked: cur });
      toast(cur ? "★ Bookmarked scheme" : "Removed bookmark");
      refreshCurrent();
    },
    cycleStatus(id) {
      const cur = getProg(id).status || "Not Started";
      const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(cur) + 1) % STATUS_CYCLE.length];
      const conf = next === "Mastered" ? Math.max(4, getProg(id).confidence || 0) : getProg(id).confidence;
      setProg(id, { status: next, confidence: conf });
      toast(next === "Mastered" ? "🎉 Marked Mastered!" : `Status → ${next}`);
      refreshCurrent();
    },
    markMastered(id) {
      const cur = getProg(id).status;
      const next = cur === "Mastered" ? "In Progress" : "Mastered";
      setProg(id, { status: next, confidence: next === "Mastered" ? 5 : 2 });
      toast(next === "Mastered" ? "🎉 Mastered! Next scheme queued." : "Moved back to In Progress");
      refreshCurrent();
    },
    jumpCompare(id) {
      state.compareIds = [id, state.compareIds.find(x => x !== id) || "pm-kisan", state.compareIds.find(x => x !== id && x !== state.compareIds[0]) || "pm-ddky"];
      closeDrawer(); go("compare");
    },
    startQuickQuiz(mode, tierFilter) {
      state.quiz.mode = mode || "quiz";
      if (tierFilter) state.quiz.tierFilter = tierFilter;
      buildDeck(); buildQuizList();
      go("quiz");
    },
    setDelta(d) { state.filters.delta = d; renderExplorer(); },
    setLayout(l) { state.filters.layout = l; renderExplorer(); },
    resetFilters() {
      state.search = ""; document.getElementById("globalSearch").value = "";
      state.filters = { tier:"all", status:"all", ministry:"all", category:"all", schemeType:"all", delta:"all", prep:"all", sort:"score-desc", layout: state.filters.layout };
      renderExplorer();
    },
    setCompare(ids) { state.compareIds = ids; renderCompare(); },
    setQuizMode(m) { state.quiz.mode = m; state.quiz.flipped = false; renderQuiz(); },
    flipCard() {
      state.quiz.flipped = !state.quiz.flipped;
      const fc = document.getElementById("activeFlashcard");
      if (fc) fc.classList.toggle("flipped", state.quiz.flipped);
    },
    cardAction(dir) {
      const len = state.quiz.deck.length;
      state.quiz.index = dir === "next" ? (state.quiz.index + 1) % len : (state.quiz.index - 1 + len) % len;
      state.quiz.flipped = false; renderQuiz();
    },
    cardRate(id, st, conf) {
      setProg(id, { status: st, confidence: conf });
      toast(st === "Mastered" ? "🎉 Mastered!" : `Rated "${st}"`);
      this.cardAction("next");
    },
    answerQuiz(idx) {
      if (state.quiz.qAnswered) return;
      state.quiz.qAnswered = true;
      const q = state.quiz.qList[state.quiz.qIndex];
      const correct = q.options[idx] === q.answer;
      if (correct) state.quiz.qScore++;
      document.querySelectorAll(".quiz-opt").forEach((el, i) => {
        if (q.options[i] === q.answer) el.classList.add("correct");
        else if (i === idx) el.classList.add("wrong");
        el.disabled = true;
      });
      document.getElementById("quizFeedback").innerHTML = `
        <div style="padding:11px;border-radius:9px;background:${correct?'var(--emerald-soft)':'var(--crimson-soft)'};font-size:12.5px;">
          <strong>${correct ? "✓ Correct!" : "✗ Not quite."}</strong> Answer: <strong>${esc(q.answer)}</strong>
          <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-primary" onclick="window._app.nextQuizQ()">Next Question →</button>
            <button class="btn btn-sm" onclick="window._app.openDrawer('${esc(q.scheme.id)}')">Inspect Dossier</button>
          </div>
        </div>
      `;
    },
    nextQuizQ() { state.quiz.qIndex++; state.quiz.qAnswered = false; renderQuiz(); },
    newQuiz() { buildQuizList(); renderQuiz(); },
    exportFullDb() {
      const merged = {
        meta: Object.assign({}, BASE_DB.meta, { lastUpdated: new Date().toISOString().slice(0,10) }),
        schemes: state.schemes.map(s => { const c = Object.assign({}, s); delete c._isLocalCustom; delete c._isLocalUpdate; return c; })
      };
      downloadFile("schemes_db.json", JSON.stringify(merged, null, 2));
      toast("Exported merged schemes_db.json");
    },
    exportProgress() {
      downloadFile("goi_study_progress_backup.json", JSON.stringify(state.progress, null, 2));
      toast("Exported study progress backup");
    },
    clearOverlay() {
      if (!confirm("Clear locally added/merged schemes? (Study notes stay safe.)")) return;
      state.customOverlay = { added: [], updated: {} }; saveOverlay();
      toast("Cleared local overlay"); renderManage();
    },
    mergeFromText() {
      const txt = document.getElementById("mergeJsonInput").value.trim();
      if (!txt) return toast("Paste a JSON array first.");
      try {
        const arr = JSON.parse(txt);
        const list = Array.isArray(arr) ? arr : (arr.schemes || []);
        if (!list.length) return toast("No scheme records found in JSON.");
        let added = 0, updated = 0;
        const baseIds = new Set((BASE_DB.schemes || []).map(s => s.id));
        list.forEach(item => {
          if (!item || !item.id) return;
          if (baseIds.has(item.id)) { state.customOverlay.updated[item.id] = item; updated++; }
          else { state.customOverlay.added = state.customOverlay.added.filter(x => x.id !== item.id); state.customOverlay.added.push(item); added++; }
        });
        saveOverlay(); toast(`Merged: ${added} added, ${updated} updated!`); renderManage();
      } catch (err) { toast("JSON Error: " + err.message); }
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    loadStorage();
    renderOverview();

    document.querySelectorAll(".nav-btn").forEach(btn => { btn.addEventListener("click", () => go(btn.dataset.view)); });
    document.getElementById("mobileMenuBtn").addEventListener("click", () => { document.getElementById("sidebar").classList.toggle("open"); });
    document.getElementById("drawerBackdrop").addEventListener("click", e => { if (e.target.id === "drawerBackdrop") closeDrawer(); });

    document.getElementById("themeToggle").addEventListener("click", () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      if (isDark) { document.documentElement.removeAttribute("data-theme"); localStorage.setItem(STORAGE_THEME, "light"); toast("Switched to Light theme"); }
      else { document.documentElement.setAttribute("data-theme", "dark"); localStorage.setItem(STORAGE_THEME, "dark"); toast("Switched to Dark theme"); }
    });

    document.getElementById("quickRandomBtn").addEventListener("click", () => {
      const pool = state.schemes.filter(s => s.tier <= 2);
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick) openDrawer(pick.id);
    });

    document.getElementById("openPdfBtn").addEventListener("click", () => {
      window.open("GoI_Schemes_Exam_Compendium_2026.pdf", "_blank");
    });

    let srchT;
    document.getElementById("globalSearch").addEventListener("input", e => {
      clearTimeout(srchT);
      srchT = setTimeout(() => {
        state.search = e.target.value;
        if (state.view !== "explorer" && state.search.trim().length >= 1) go("explorer");
        else if (state.view === "explorer") renderExplorer();
      }, 120);
    });

    // Global keyboard shortcuts (super responsive!)
    document.addEventListener("keydown", e => {
      const tag = (e.target && e.target.tagName) || "";
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "Escape") return closeDrawer();
      if (e.key === "/" && !typing) { e.preventDefault(); document.getElementById("globalSearch").focus(); return; }
      if (typing || state.activeSchemeId) return;
      if (state.view === "quiz" && state.quiz.mode === "flashcard") {
        if (e.code === "Space") { e.preventDefault(); window._app.flipCard(); return; }
        if (e.key === "ArrowRight") { window._app.cardAction("next"); return; }
        if (e.key === "ArrowLeft") { window._app.cardAction("prev"); return; }
      }
      const tabMap = { "1":"overview","2":"explorer","3":"radar","4":"matrix","5":"compare","6":"quiz" };
      if (tabMap[e.key]) go(tabMap[e.key]);
    });
  });
})();
