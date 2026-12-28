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
      schemeType: "all", gs: "all", pillar: "all", delta: "all", prep: "all", sort: "score-desc", layout: "grid"
    },
    compareIds: ["pm-kisan", "pm-ddky", "vb-g-ram-g"],
    quiz: {
      mode: "trap", tierFilter: "all", deck: [], index: 0, flipped: false,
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

  function gsBadgeClass(gs) {
    if (gs === "GS-I") return "badge-gs1";
    if (gs === "GS-II") return "badge-gs2";
    return "badge-gs3";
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
      const lens = s.upscLens || {};
      if (f.gs !== "all") {
        const gsList = (lens.gsPapers || []).join(" ");
        if (!new RegExp("\\b" + f.gs + "\\b").test(gsList) && lens.primaryGs !== f.gs) return false;
      }
      if (f.pillar !== "all" && lens.policyPillar !== f.pillar) return false;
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
          (s.examPerspective && (s.examPerspective.highYieldFacts || []).join(" ")), s.latestMilestone,
          lens.policyPillar, lens.dpspArticles, (lens.gsPapers || []).join(" "), lens.mainsPrompt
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
    ["tier","status","ministry","category","schemeType","gs","pillar","delta","prep"].forEach(k => { if (f[k] !== "all") c++; });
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
          <div class="hero-eyebrow"><span class="hero-dot"></span> UPSC CSE Public Policy Atlas · Updated ${esc((BASE_DB.meta && BASE_DB.meta.lastUpdated) || "2026-12-28")} (myScheme Ref 18/09/2026)</div>
          <h2>See the Complete Picture of Indian Governance</h2>
          <p>${all.length} verified Union schemes mapped across <strong>GS Papers I–III</strong>, <strong>Constitutional &amp; DPSP Articles</strong>, and <strong>8 National Policy Pillars</strong> — built for analytical Mains answers, statement-based Prelims traps, and allied exams (NABARD / RBI).</p>
          <div class="hero-actions">
            <button class="btn btn-accent" onclick="window._app.go('atlas')">Open UPSC Policy Atlas</button>
            <button class="btn btn-emerald" onclick="window._app.startQuickQuiz('trap')">▶ Prelims Trap Quiz</button>
            <button class="btn btn-ghost-light" onclick="window._app.startQuickQuiz('flashcard')">3D Flashcards</button>
            <button class="btn btn-ghost-light" onclick="window._app.go('explorer',{tier:'1'})">Tier 1 Flagships (${t1})</button>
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
          <div class="kpi-label">Union Schemes</div>
          <div class="kpi-value">${all.length}</div>
          <div class="kpi-sub">8 Policy Pillars · 3 GS Papers</div>
          <div class="kpi-cta">Explore all ${all.length} →</div>
        </div>
        <div class="kpi-card crimson interactive" onclick="window._app.go('explorer',{tier:'1'})">
          <div class="kpi-label">Tier 1 · Flagships</div>
          <div class="kpi-value">${t1}</div>
          <div class="kpi-sub">Highest policy &amp; statutory weight</div>
          <div class="kpi-cta">Filter Tier 1 →</div>
        </div>
        <div class="kpi-card saffron interactive" onclick="window._app.go('radar')">
          <div class="kpi-label">Post-myScheme Updates</div>
          <div class="kpi-value">${deltaCount}</div>
          <div class="kpi-sub">New / updated after 18 Sep 2026</div>
          <div class="kpi-cta">Open Updates Radar →</div>
        </div>
        <div class="kpi-card indigo interactive" onclick="window._app.go('atlas')">
          <div class="kpi-label">Constitutional Map</div>
          <div class="kpi-value">DPSP</div>
          <div class="kpi-sub">Art. 21, 21A, 38–48A, 243G links</div>
          <div class="kpi-cta">Open Policy Atlas →</div>
        </div>
        <div class="kpi-card emerald interactive" onclick="window._app.go('explorer',{prep:'bookmarked'})">
          <div class="kpi-label">Bookmarked Focus</div>
          <div class="kpi-value">${bookmarked}</div>
          <div class="kpi-sub">${inProg} In Progress · ${revised} Revised</div>
          <div class="kpi-cta">Open Bookmarks →</div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin:6px 0 10px;flex-wrap:wrap;gap:8px;">
        <h3 style="margin:0;font-size:15px;color:var(--navy);">Recommended Study Queue (Next Unmastered Flagships)</h3>
        <button class="btn btn-sm" onclick="window._app.setCompare(['vb-g-ram-g','pmvbry','pm-internship']);window._app.go('compare')">Compare Labour &amp; Jobs Trio →</button>
      </div>
      <div class="spotlight-grid">
        ${fallbackSpot.map(s => {
          const p = getProg(s.id);
          const lens = s.upscLens || {};
          return `<div class="spot-card" onclick="window._app.openDrawer('${esc(s.id)}')">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <span class="badge badge-t1">T1 · ${s.significanceScore}</span>
              ${lens.primaryGs ? `<span class="badge ${gsBadgeClass(lens.primaryGs)}">${esc(lens.primaryGs)}</span>` : ""}
              <span class="badge ${statusClass(s.status)}">${esc(s.status)}</span>
            </div>
            <h4>${esc(s.acronym)} — ${esc(s.name)}</h4>
            <p>${esc(s.purpose)}</p>
            <div style="font-size:11px;color:var(--indigo);font-weight:700;">${esc(lens.dpspArticles ? lens.dpspArticles.split(",")[0] : "")} · FY26-27: ${esc(s.budget.fy2026_27.split("(")[0].trim())}</div>
            <div class="spot-actions">
              <button class="status-cycle-btn ${cycleBtnClass(p.status)}" onclick="event.stopPropagation();window._app.markMastered('${esc(s.id)}')">${p.status === 'Mastered' ? '✓ Mastered' : 'Mark Mastered ✓'}</button>
              <span style="font-size:11.5px;font-weight:700;color:var(--navy);">Study Dossier →</span>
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

  // NEW: UPSC POLICY ATLAS VIEW (GS Papers, 8 Policy Pillars, DPSP Articles, CS vs CSS)
  function renderAtlas() {
    const all = state.schemes;
    const gsCount = (g) => all.filter(s => ((s.upscLens && s.upscLens.gsPapers) || []).join(" ").match(new RegExp("\\b" + g + "\\b")) || (s.upscLens && s.upscLens.primaryGs === g)).length;
    const pillarMeta = [
      { name: "Rural Economy & Agrarian Transformation", desc: "From input support & credit to irrigation, crop risk, AgriStack DPI, FPOs & decentralized grain storage." },
      { name: "Welfare, Poverty, Water & Food Security", desc: "Rights-based safety nets: VB–G RAM G, PMGKAY food security, PMAY housing, JJM 2.0 tap water & sanitation." },
      { name: "Human Capital (Health, Education & Skills)", desc: "Demographic dividend stack: AB PM-JAY, POSHAN 2.0, Samagra Shiksha, PM-SETU, PMVBRY & Biopharma SHAKTI." },
      { name: "Financial Inclusion, Credit & Social Security", desc: "JAM Trinity to pensions: PMJDY, PMMY Tarun Plus, UPS, NPS Swasthya, Jan Suraksha & EPF 2026 reforms." },
      { name: "Energy Transition & Climate Resilience", desc: "Net-Zero 2070 architecture: GEC-III, VGF Storage, PM Surya Ghar, PM-KUSUM, Green Hydrogen, NCBS & PM E-DRIVE." },
      { name: "Infrastructure, Logistics & Regional Dev", desc: "Connectivity & cooperative federalism: Sagarmala 2.0, CMPS, Modified UDAN, PMGSY-IV, PM-DevINE 2.0 & SVAMITVA." },
      { name: "Industrial Policy, MSMEs & Deep Tech", desc: "Atmanirbhar manufacturing & sovereignty: BHAVYA, SME Growth Fund, ISM 2.0, ECMS ₹40k cr, IndiaAI, Quantum & VISTAR." },
      { name: "Inclusive Governance, Tribal & Gender Justice", desc: "Last-mile constitutional equity: DAJGUA, PM-JANMAN, PM VGSY Panchayats, Mission Shakti, PM-AJAY, SMILE & EMRS." }
    ];
    const dpspIndex = [
      { art: "Art. 21 & 21A", label: "Right to Life, Shelter, Clean Water, Education", q: "Art. 21" },
      { art: "Art. 15 & 17", label: "Women/Children & Abolition of Untouchability", q: "Art. 15" },
      { art: "Art. 38 & 39", label: "Social Order, Livelihood & Reducing Inequality", q: "Art. 38" },
      { art: "Art. 40 & 243G", label: "Panchayati Raj & Grassroots Devolution", q: "243G" },
      { art: "Art. 41", label: "Right to Work, Old Age & Disability Aid", q: "Art. 41" },
      { art: "Art. 43 & 43B", label: "Living Wage, Artisans & Cooperative Societies", q: "Art. 43" },
      { art: "Art. 46 & 275(1)", label: "SC/ST Welfare, EMRS & Tribal Grants", q: "Art. 46" },
      { art: "Art. 47", label: "Nutrition, Public Health & Food Security", q: "Art. 47" },
      { art: "Art. 48", label: "Agriculture, Dairy & Animal Husbandry", q: "Art. 48 (" },
      { art: "Art. 48A & 51A(g)", label: "Environment, Clean Energy & Climate", q: "Art. 48A" },
      { art: "Art. 49 & 51A(h)", label: "Heritage Conservation & Scientific Temper", q: "Art. 49" }
    ];

    document.getElementById("view-atlas").innerHTML = `
      <div class="page-header">
        <div>
          <h2>UPSC Policy Atlas — Complete Picture of Indian Governance</h2>
          <p>Connect individual schemes to <strong>Mains GS Papers</strong>, <strong>8 National Policy Pillars</strong>, and <strong>Constitutional / DPSP mandates</strong> instead of memorizing isolated lists.</p>
        </div>
        <button class="btn btn-accent" onclick="window._app.startQuickQuiz('trap')">Practice Prelims Trap Quiz →</button>
      </div>

      <div class="gs-grid">
        <div class="gs-card gs1" onclick="window._app.go('explorer',{gs:'GS-I'})">
          <div class="gs-kicker">UPSC Mains · General Studies I</div>
          <h3>Indian Society &amp; Diversity</h3>
          <p>Women empowerment, SHGs, tribal identity, senior care, vulnerable sections, social equity &amp; cultural heritage policies.</p>
          <div class="gs-foot"><span>${gsCount("GS-I")} linked schemes</span><span style="color:#6d28d9;">Explore GS-I →</span></div>
        </div>
        <div class="gs-card gs2" onclick="window._app.go('explorer',{gs:'GS-II'})">
          <div class="gs-kicker">UPSC Mains · General Studies II</div>
          <h3>Governance, Welfare &amp; Justice</h3>
          <p>Welfare schemes for vulnerable sections, Health, Education, Human Resources, PRIs (73rd Amend.), cooperative federalism &amp; DPSPs.</p>
          <div class="gs-foot"><span>${gsCount("GS-II")} linked schemes</span><span style="color:#1d4ed8;">Explore GS-II →</span></div>
        </div>
        <div class="gs-card gs3" onclick="window._app.go('explorer',{gs:'GS-III'})">
          <div class="gs-kicker">UPSC Mains · General Studies III</div>
          <h3>Economy, Agri, Infra, S&amp;T &amp; Env</h3>
          <p>Inclusive growth, farm subsidies/storage, employment, manufacturing, energy transition, semiconductors, AI &amp; climate adaptation.</p>
          <div class="gs-foot"><span>${gsCount("GS-III")} linked schemes</span><span style="color:#0f7655;">Explore GS-III →</span></div>
        </div>
      </div>

      <h3 style="margin:6px 0 10px;color:var(--navy);font-size:15.5px;">8 National Policy Pillars (Holistic Governance View)</h3>
      <div class="pillar-grid">
        ${pillarMeta.map(pm => {
          const list = all.filter(s => s.upscLens && s.upscLens.policyPillar === pm.name);
          return `<div class="pillar-card" onclick="window._app.go('explorer',{pillar:'${esc(pm.name)}'})">
            <div class="pillar-head"><h4>${esc(pm.name)}</h4><span class="pillar-count">${list.length}</span></div>
            <p class="pillar-desc">${esc(pm.desc)}</p>
            <div class="pillar-tags">${list.slice(0, 5).map(s => `<span class="pillar-chip">${esc(s.acronym)}</span>`).join("")}${list.length > 5 ? `<span class="pillar-chip">+${list.length - 5} more</span>` : ""}</div>
          </div>`;
        }).join("")}
      </div>

      <div class="panel" style="margin-bottom:16px;">
        <h3>Constitutional &amp; DPSP Linkage Index <span class="muted">Click any Article to filter matching policies</span></h3>
        <div class="dpsp-grid">
          ${dpspIndex.map(d => {
            const cnt = all.filter(s => s.upscLens && (s.upscLens.dpspArticles || "").includes(d.q)).length;
            return `<div class="dpsp-tile" onclick="window._app.searchTerm('${esc(d.q)}')">
              <strong>${esc(d.art)} <span style="float:right;color:var(--saffron);">${cnt}</span></strong>
              <span>${esc(d.label)}</span>
            </div>`;
          }).join("")}
        </div>
      </div>

      <div class="panel">
        <h3>Prelims Architecture Cheat-Sheet: CS vs. CSS vs. Statutory <span class="muted">Top recurring MCQ trap</span></h3>
        <div class="cs-css-grid">
          <div class="budget-tile"><div class="lbl" style="color:var(--indigo);">Central Sector Scheme (CS)</div>
            <div class="val" style="font-weight:500;font-size:12.5px;margin-top:4px;"><strong>100% funded by the Union</strong> and implemented by Central agencies/ministries directly (mostly Union List subjects).<br/><em>Examples:</em> PM-KISAN, PM Surya Ghar, PM Vishwakarma, PMVBRY, GEC-III.</div>
          </div>
          <div class="budget-tile"><div class="lbl" style="color:var(--emerald);">Centrally Sponsored Scheme (CSS)</div>
            <div class="val" style="font-weight:500;font-size:12.5px;margin-top:4px;"><strong>Shared funding (60:40 general · 90:10 NE/Hilly · 100% UTs w/o leg.)</strong> implemented by State Governments (mostly State List subjects).<br/><em>Examples:</em> AB PM-JAY, PMAY-G, JJM 2.0, Samagra Shiksha, PM-SETU.</div>
          </div>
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
    const pillars = Array.from(new Set(state.schemes.map(s => (s.upscLens && s.upscLens.policyPillar) || "").filter(Boolean))).sort();
    const f = state.filters;
    const filtered = getFilteredSchemes();
    const afc = activeFilterCount();

    const cardsHtml = filtered.length === 0
      ? `<div class="empty-state"><h3>No matching schemes found</h3><p>Try clearing search keywords or switching filters to "All".</p><button class="btn btn-primary" onclick="window._app.resetFilters()">Reset All Filters</button></div>`
      : f.layout === "table"
        ? `<div class="table-wrap"><table>
            <thead><tr>
              <th>#</th><th>Scheme / Acronym</th><th>GS &amp; Tier</th><th>Ministry</th><th>Status</th><th>FY 2026-27 / Total Outlay</th><th>Updated</th><th>Prep</th>
            </tr></thead>
            <tbody>${filtered.map((s, idx) => {
              const p = getProg(s.id);
              const lens = s.upscLens || {};
              return `<tr class="clickable" onclick="window._app.openDrawer('${esc(s.id)}')">
                <td><strong>${idx + 1}</strong></td>
                <td><strong>${esc(s.name)}</strong><div style="font-size:11px;color:var(--saffron);font-weight:700;">${esc(s.acronym)} ${s.postMySchemeDelta ? '<span class="badge badge-delta">POST-18 SEP</span>' : ''} ${s.mySchemeStatus === 'Missing on myScheme' ? '<span class="badge badge-missing">MISSING</span>' : ''}</div></td>
                <td style="white-space:nowrap;">${lens.primaryGs ? `<span class="badge ${gsBadgeClass(lens.primaryGs)}">${esc(lens.primaryGs)}</span> ` : ""}<span class="badge badge-t${s.tier}">T${s.tier}·${s.significanceScore}</span></td>
                <td style="font-size:12px;">${esc(s.ministry.replace(/^Ministry of /, "Min. of "))}</td>
                <td><span class="badge ${statusClass(s.status)}">${esc(s.status)}</span></td>
                <td style="font-size:11.5px;max-width:220px;"><strong>${esc(s.budget.fy2026_27)}</strong><div style="color:var(--text-faint);">${esc(s.budget.totalOutlay)}</div></td>
                <td style="white-space:nowrap;font-size:12px;">${esc(s.lastMajorUpdate)}</td>
                <td><button class="status-cycle-btn ${cycleBtnClass(p.status)}" onclick="event.stopPropagation();window._app.cycleStatus('${esc(s.id)}')">${esc(p.status)}</button></td>
              </tr>`;
            }).join("")}</tbody></table></div>`
        : `<div class="scheme-grid">${filtered.map(s => {
            const p = getProg(s.id);
            const lens = s.upscLens || {};
            return `<article class="scheme-card tier-${s.tier} ${p.status === 'Mastered' ? 'mastered-card' : ''}" onclick="window._app.openDrawer('${esc(s.id)}')">
              <div class="card-top">
                <span class="badge badge-t${s.tier}">T${s.tier}</span>
                ${lens.primaryGs ? `<span class="badge ${gsBadgeClass(lens.primaryGs)}">${esc(lens.primaryGs)}</span>` : ""}
                <span class="badge ${statusClass(s.status)}">${esc(s.status)}</span>
                ${s.postMySchemeDelta ? `<span class="badge badge-delta">NEW/UPD</span>` : ""}
                <span class="score-pill">${s.significanceScore}/100</span>
              </div>
              <h3 class="scheme-title">${esc(s.name)}</h3>
              <div class="scheme-acronym">${esc(s.acronym)}${s.formerName ? ` · <span style="color:var(--text-faint);font-weight:500;">ex: ${esc(s.formerName)}</span>` : ""}</div>
              <div class="card-pillar">${esc(lens.policyPillar || s.category)}</div>
              <div class="scheme-ministry">${esc(s.ministry)}</div>
              <p class="scheme-purpose">${esc(s.purpose)}</p>
              <div class="card-meta-box">
                <div><div class="card-meta-label">FY 2026–27 (BE)</div><div class="card-meta-val" title="${esc(s.budget.totalOutlay)}">${esc(s.budget.fy2026_27.split("(")[0].trim())}</div></div>
                <div><div class="card-meta-label">DPSP / Update</div><div class="card-meta-val">${esc((lens.dpspArticles || "").split(",")[0] || s.lastMajorUpdate)}</div></div>
              </div>
              <div class="card-footer">
                <button class="status-cycle-btn ${cycleBtnClass(p.status)}" title="Click to cycle mastery" onclick="event.stopPropagation();window._app.cycleStatus('${esc(s.id)}')">● ${esc(p.status)}${p.confidence ? ` · ${"★".repeat(p.confidence)}` : ""}</button>
                <div style="display:flex;align-items:center;gap:4px;">
                  ${s.mySchemeStatus === "Missing on myScheme" ? `<span class="badge badge-missing" style="font-size:9px;">MISSING</span>` : ""}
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
          <div class="filter-field"><label>UPSC GS Paper</label><select data-f="gs">
            <option value="all">All GS Papers</option>
            <option value="GS-I" ${f.gs==="GS-I"?"selected":""}>GS-I (Society)</option>
            <option value="GS-II" ${f.gs==="GS-II"?"selected":""}>GS-II (Governance &amp; Welfare)</option>
            <option value="GS-III" ${f.gs==="GS-III"?"selected":""}>GS-III (Econ, Agri, Env, S&amp;T)</option>
          </select></div>
          <div class="filter-field"><label>Policy Pillar</label><select data-f="pillar">
            <option value="all">All 8 Pillars</option>
            ${pillars.map(pl => `<option value="${esc(pl)}" ${f.pillar===pl?"selected":""}>${esc(pl)}</option>`).join("")}
          </select></div>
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
          <button class="chip ${f.delta==="nabard"?"active":""}" onclick="window._app.setDelta('nabard')">NABARD / Regulatory Overlap</button>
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

      <h3 style="margin:10px 0 12px;color:var(--navy);">Chronological Approvals &amp; Launches (18 Sep 2026 – ${esc((BASE_DB.meta && BASE_DB.meta.lastUpdated) || "2026-12-28")}) · ${delta.length} entries</h3>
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
      ["UPSC GS Papers", s => ((s.upscLens && s.upscLens.gsPapers) || []).join(" · ") || "—"],
      ["Policy Pillar", s => (s.upscLens && s.upscLens.policyPillar) || s.category],
      ["Constitutional / DPSP Link", s => (s.upscLens && s.upscLens.dpspArticles) || "—"],
      ["Status", s => s.status],
      ["Scheme Type", s => s.schemeType],
      ["Prelims Architecture Trap", s => (s.upscLens && s.upscLens.fundingTrapNote) || s.schemeType],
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

  // Authentic UPSC Statement-Based Prelims Trap Generator (100% verified real facts, zero invented numbers!)
  function buildTrapList() {
    const tf = state.quiz.tierFilter;
    let pool = state.schemes.filter(s => tf === "all" ? true : tf === "bm" ? getProg(s.id).bookmarked : tf === "post" ? s.postMySchemeDelta : String(s.tier) === tf);
    if (pool.length < 4) pool = state.schemes;
    const picked = pool.slice().sort(() => Math.random() - 0.5).slice(0, Math.min(10, pool.length));
    const patterns = [
      [true, false], [false, true], [true, true], [false, false],
      [true, true], [false, true], [true, false], [false, true],
      [true, true], [false, false]
    ].sort(() => Math.random() - 0.5);
    state.quiz.qList = picked.map((s, idx) => {
      const otherMin = state.schemes.find(x => x.ministry !== s.ministry && x.category === s.category) || state.schemes.find(x => x.ministry !== s.ministry);
      const isCs = s.schemeType === "Central Sector Scheme";
      const isCss = s.schemeType === "Centrally Sponsored Scheme";
      const [s1True, s2True] = patterns[idx % patterns.length];

      // Statement 1: Ministry trap
      const s1Text = s1True
        ? `It is implemented under the nodal administration of the ${s.ministry}.`
        : `It is implemented under the nodal administration of the ${otherMin.ministry}.`;

      // Statement 2: CS vs CSS architecture trap (or Status trap for non-CS/CSS)
      let s2Text = "";
      let s2Explain = "";
      if (isCs || isCss) {
        if (s2True) {
          s2Text = `It is classified as a ${s.schemeType}.`;
          s2Explain = `True — ${s.acronym} is a ${s.schemeType}.`;
        } else {
          const fakeType = isCs ? "Centrally Sponsored Scheme" : "Central Sector Scheme";
          s2Text = `It is classified as a ${fakeType}.`;
          s2Explain = `False — it is actually a ${s.schemeType}, NOT a ${fakeType}.`;
        }
      } else {
        if (s2True) {
          s2Text = `Its current verified status in the atlas is "${s.status}".`;
          s2Explain = `True — status is "${s.status}".`;
        } else {
          if (s.status === "Concluded / Pilot Ended") {
            s2Text = `It is currently a newly launched multi-year flagship with fresh FY 2026–27 allocations.`;
          } else {
            s2Text = `The initiative has been concluded with no active phase ongoing.`;
          }
          s2Explain = `False — its actual status is "${s.status}".`;
        }
      }

      const answer = (s1True && s2True) ? "Both 1 and 2"
        : (s1True && !s2True) ? "1 only"
        : (!s1True && s2True) ? "2 only"
        : "Neither 1 nor 2";

      return {
        scheme: s,
        isTrap: true,
        prompt: `Consider the following statements regarding "${s.name}" (${s.acronym}):`,
        statements: [s1Text, s2Text],
        options: ["1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"],
        answer,
        explain: `Statement 1: ${s1True ? "Correct" : "Incorrect"} (Nodal Ministry: ${s.ministry}). Statement 2: ${s2Explain} Purpose: ${s.purpose}`
      };
    });
    state.quiz.qIndex = 0; state.quiz.qScore = 0; state.quiz.qAnswered = false;
  }

  function renderQuiz() {
    if (!state.quiz.deck.length) buildDeck();
    if (!state.quiz.qList.length) {
      if (state.quiz.mode === "trap") buildTrapList();
      else buildQuizList();
    }
    const qz = state.quiz;

    let body = "";
    if (qz.mode === "flashcard") {
      const card = qz.deck[qz.index % qz.deck.length];
      const cp = getProg(card.id);
      const lens = card.upscLens || {};
      const pctDone = Math.round(((qz.index + 1) / qz.deck.length) * 100);
      body = `
        <div class="fc-progress-row">
          <span>Card ${qz.index + 1} of ${qz.deck.length}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${pctDone}%;background:linear-gradient(90deg,var(--saffron),var(--emerald));"></div></div>
          <span>${pctDone}%</span>
        </div>
        <div class="flashcard-scene">
          <div class="flashcard ${qz.flipped ? 'flipped' : ''}" id="activeFlashcard" onclick="window._app.flipCard()">
            <div class="fc-face fc-front tier-${card.tier}">
              <div class="flashcard-front-meta">
                <span class="badge badge-t${card.tier}">${tierLabel(card.tier)} · ${card.significanceScore}</span>
                ${lens.primaryGs ? `<span class="badge ${gsBadgeClass(lens.primaryGs)}">${esc(lens.primaryGs)}</span>` : ''}
                <span class="badge ${statusClass(card.status)}">${esc(card.status)}</span>
                ${card.postMySchemeDelta ? '<span class="badge badge-delta">POST-18 SEP</span>' : ''}
                <span class="badge badge-t4">${esc(cp.status)}</span>
              </div>
              <h3 class="flashcard-title">${esc(card.name)}</h3>
              <div class="fc-acr-pill">${esc(card.acronym)}</div>
              <p style="margin:0 0 8px;color:var(--text-muted);font-size:12.5px;font-weight:600;">Active Recall Checklist (Prelims + Mains):</p>
              <div class="fc-prompts">
                <span class="fc-prompt-pill">GS Paper &amp; DPSP</span>
                <span class="fc-prompt-pill">CS vs CSS &amp; Ministry</span>
                <span class="fc-prompt-pill">Outlay &amp; Eligibility</span>
                <span class="fc-prompt-pill">2 Challenges / Way Forward</span>
              </div>
              <div class="fc-flip-cta">
                <span>Tap card anywhere to reveal answer</span>
                <span style="color:var(--saffron);font-weight:800;">Flip Card ↻</span>
              </div>
            </div>
            <div class="fc-face fc-back">
              <div class="flashcard-front-meta" style="color:var(--emerald);margin-bottom:2px;">
                <span class="badge badge-status-new">ANSWER</span>
                <span style="color:var(--navy);font-size:11.5px;">${esc(card.ministry)}</span>
                <span style="margin-left:auto;color:var(--saffron);font-size:11.5px;">${esc(card.acronym)}</span>
              </div>
              <div style="font-size:11.5px;color:var(--indigo);font-weight:700;">${esc((lens.gsPapers || []).join(" · "))} &nbsp;|&nbsp; ${esc(lens.dpspArticles || "")}</div>
              <p style="margin:0;font-size:13.5px;line-height:1.45;"><strong>Purpose:</strong> ${esc(card.purpose)}</p>
              <div class="fc-back-grid">
                <div class="fc-tile"><div class="lbl">FY 2026–27 (BE) &amp; Outlay</div><strong>${esc(card.budget.fy2026_27)}</strong><div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${esc(card.budget.totalOutlay)}</div></div>
                <div class="fc-tile"><div class="lbl">Type &amp; Eligibility</div><strong>${esc(card.schemeType)}</strong><div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${esc(card.eligibility)}</div></div>
              </div>
              <div class="fc-facts-box">
                <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:var(--navy);">High-Yield Facts</div>
                <ul>${(card.examPerspective.highYieldFacts || []).map(h => `<li>${esc(h)}</li>`).join("")}</ul>
              </div>
              <div class="fc-flip-cta" style="padding-top:10px;border-top-style:solid;">
                <span style="color:var(--text-muted);">Pillar: <strong>${esc(lens.policyPillar || card.category)}</strong></span>
                <span style="color:var(--emerald);font-weight:800;">Tap to flip back ↺</span>
              </div>
            </div>
          </div>
        </div>
        <div class="fc-controls">
          <button class="btn" onclick="window._app.cardAction('prev')">← Prev</button>
          <button class="btn btn-danger" onclick="window._app.cardRate('${esc(card.id)}','In Progress',2)">Needs Review</button>
          <button class="btn btn-primary" onclick="window._app.cardRate('${esc(card.id)}','Revised',4)">Revised ✓</button>
          <button class="btn btn-emerald" onclick="window._app.cardRate('${esc(card.id)}','Mastered',5)">Mastered ★</button>
          <button class="btn" onclick="window._app.openDrawer('${esc(card.id)}')">Mains Studio</button>
          <button class="btn" onclick="window._app.cardAction('next')">Next →</button>
        </div>
        <div class="fc-key-hint">Shortcuts: <kbd>Space</kbd> Flip · <kbd>←</kbd> Prev · <kbd>→</kbd> Next · Click <strong>Mains Studio</strong> for 10/15-mark practice</div>
      `;
    } else {
      if (qz.qIndex >= qz.qList.length) {
        const scorePct = Math.round((qz.qScore / qz.qList.length) * 100);
        body = `<div class="panel" style="text-align:center;padding:42px 24px;">
          <div style="font-size:48px;margin-bottom:8px;">${scorePct >= 80 ? "🏆" : scorePct >= 50 ? "👍" : "📚"}</div>
          <h3 style="justify-content:center;font-size:24px;">Session Complete: ${qz.qScore} / ${qz.qList.length}</h3>
          <p style="color:var(--text-muted);font-size:14px;">Accuracy: <strong>${scorePct}%</strong></p>
          <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:14px;">
            <button class="btn btn-primary" onclick="window._app.newQuiz()">Start New 10-Q Round</button>
            <button class="btn" onclick="window._app.setQuizMode('flashcard')">Review Flashcards</button>
          </div>
        </div>`;
      } else {
        const q = qz.qList[qz.qIndex];
        const stmtHtml = q.isTrap && q.statements
          ? `<div class="stmt-box">${q.statements.map((st, i) => `<div class="stmt-item"><strong>${i+1}.</strong> ${esc(st)}</div>`).join("")}<div style="font-size:12px;color:var(--text-muted);margin-top:8px;font-style:italic;">Which of the statements given above is/are correct?</div></div>`
          : "";
        body = `<div class="panel" style="padding:22px 24px;">
          <div class="fc-progress-row" style="margin-bottom:14px;">
            <span style="color:var(--saffron);">${q.isTrap ? "PRELIMS TRAP" : "QUICK RECALL"} · Q${qz.qIndex + 1} / ${qz.qList.length}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${((qz.qIndex)/qz.qList.length)*100}%;background:var(--saffron);"></div></div>
            <span style="color:var(--emerald);">Score: ${qz.qScore}</span>
          </div>
          <h3 style="font-size:16.5px;line-height:1.42;margin:0 0 8px;">${esc(q.prompt)}</h3>
          ${stmtHtml}
          <div>${q.options.map((opt, idx) => `<button class="quiz-opt" data-opt="${idx}" onclick="window._app.answerQuiz(${idx})">${String.fromCharCode(65+idx)}. ${esc(opt)}</button>`).join("")}</div>
          <div id="quizFeedback" style="margin-top:12px;"></div>
        </div>`;
      }
    }

    document.getElementById("view-quiz").innerHTML = `
      <div class="study-shell">
        <div class="study-header">
          <h2>Prelims &amp; Mains Practice Lab</h2>
          <p>Train on UPSC-style Statement Traps (Ministry / CS vs CSS / Status), 3D Flashcards &amp; Rapid Recall MCQs.</p>
        </div>
        <div class="study-toolbar">
          <div class="mode-switch">
            <button class="${qz.mode==='trap'?'active':''}" onclick="window._app.setQuizMode('trap')">Prelims Trap Quiz</button>
            <button class="${qz.mode==='flashcard'?'active':''}" onclick="window._app.setQuizMode('flashcard')">3D Flashcards</button>
            <button class="${qz.mode==='quiz'?'active':''}" onclick="window._app.setQuizMode('quiz')">Quick MCQ</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm" onclick="window._app.shuffleStudy()" title="Fresh shuffled set">↻ Shuffle</button>
            <select id="quizTierSel" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:12.5px;font-weight:600;">
              <option value="all" ${qz.tierFilter==='all'?'selected':''}>All ${state.schemes.length} Schemes</option>
              <option value="1" ${qz.tierFilter==='1'?'selected':''}>Tier 1 Flagships Only</option>
              <option value="2" ${qz.tierFilter==='2'?'selected':''}>Tier 2 High Priority</option>
              <option value="post" ${qz.tierFilter==='post'?'selected':''}>Post-18 Sep 2026 Only</option>
              <option value="bm" ${qz.tierFilter==='bm'?'selected':''}>Bookmarked Only</option>
            </select>
          </div>
        </div>
        ${body}
      </div>
    `;
    const qt = document.getElementById("quizTierSel");
    if (qt) qt.addEventListener("change", () => {
      state.quiz.tierFilter = qt.value;
      buildDeck();
      if (state.quiz.mode === "trap") buildTrapList(); else buildQuizList();
      renderQuiz();
    });
  }

  // 7. CHANGELOG & PROGRESS BACKUP VIEW (Database Manager removed per user request)
  function renderChangelog() {
    const log = (BASE_DB.meta && BASE_DB.meta.changeLog) || [];
    const macro = (BASE_DB.meta && BASE_DB.meta.budgetMacro2026_27) || {};
    document.getElementById("view-changelog").innerHTML = `
      <div class="page-header"><div><h2>Budget Macro, Version History &amp; Backup</h2><p>Updates are managed centrally and deployed automatically to GitHub Pages.</p></div></div>
      <div class="grid-2">
        <div class="panel">
          <h3>Study Progress Backup</h3>
          <p style="font-size:12.5px;color:var(--text-muted);margin-top:0;">Your notes, bookmarks, and mastered statuses are saved inside your browser. Back them up anytime or restore on another phone/laptop.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
            <button class="btn btn-primary" onclick="window._app.exportProgress()">Backup Progress (.json)</button>
          </div>
          <div class="form-group"><label>Restore Progress Backup (.json)</label><input type="file" accept=".json" id="importProgFile" /></div>
        </div>
        <div class="panel">
          <h3>Union Budget 2026–27 Three Kartavyas</h3>
          <ul>${(macro.threeKartavyas || []).map(k => `<li style="margin-bottom:6px;font-size:13px;">${esc(k)}</li>`).join("")}</ul>
          <p style="font-size:12px;color:var(--text-muted);margin:0;"><strong>Total Exp:</strong> ${esc(macro.totalExpenditure)}<br/><strong>Receipts (ex-borrowing):</strong> ${esc(macro.totalReceiptsExBorrowing)}<br/><strong>Nominal GDP assumption:</strong> ${esc(macro.nominalGdpGrowth)}</p>
        </div>
      </div>
      <div class="panel" style="margin-bottom:16px;">
        <h3>Database Changelog</h3>
        ${log.map(l => `<div style="padding:10px 0;border-bottom:1px solid var(--border);"><span class="badge badge-status-active">${esc(l.version)}</span> <strong style="margin-left:6px;">${esc(l.date)}</strong><p style="margin:6px 0 0;font-size:12.5px;color:var(--text-muted);">${esc(l.summary)}</p></div>`).join("")}
      </div>
      <div class="panel">
        <h3>1-Command Future Update Prompt</h3>
        <div class="code-box">Update Govt_Schemes_Hub in g:\\My Drive\\ROSNET\\Tst_Bench\\Govt_Schemes_Hub and push to McEntity007/govscheme: check PIB and official GoI sources for all Central schemes launched, Cabinet-approved, renamed, extended, or discontinued after ${esc(BASE_DB.meta.lastUpdated || "2026-12-28")}. Update data/modules/ and data/meta.json, run tools/build_and_validate.ps1 to rebuild the app bundle and PDF, and push to GitHub so https://mcentity007.github.io/govscheme/ updates automatically.</div>
      </div>
    `;
    const imp = document.getElementById("importProgFile");
    if (imp) imp.addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(txt => { try { state.progress = JSON.parse(txt); saveProgress(); toast("Study progress restored!"); renderOverview(); } catch { toast("Invalid progress JSON file."); } });
    });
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
    const lens = s.upscLens || {};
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

        <div class="upsc-ribbon">
          <div class="upsc-ribbon-row">
            <strong style="color:var(--navy);margin-right:2px;">GS Papers:</strong>
            ${(lens.gsPapers || []).map(g => `<span class="badge ${gsBadgeClass(g.startsWith('GS-III') ? 'GS-III' : g.startsWith('GS-II') ? 'GS-II' : 'GS-I')}">${esc(g)}</span>`).join("")}
            <span class="badge badge-t4" style="margin-left:auto;">${esc(lens.policyPillar || s.category)}</span>
          </div>
          <div><strong style="color:var(--navy);">Constitutional / DPSP Link:</strong> ${esc(lens.dpspArticles || "—")}</div>
          <div style="color:var(--text-muted);font-size:11.5px;"><strong style="color:var(--saffron);">Prelims Trap:</strong> ${esc(lens.fundingTrapNote || s.schemeType)}</div>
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
        <div class="dossier-section">
          <h4>Mains Answer-Writing Studio (GS Practice)</h4>
          <div class="mains-studio">
            <p class="mains-q-text">“${esc(lens.mainsPrompt || ('Critically evaluate ' + s.name + ' (' + s.acronym + ') in achieving inclusive development.'))}”</p>
            <div class="mains-skeleton">
              <div class="mains-step"><strong>1. Intro</strong>Launch (${esc(s.launchDate)}), Ministry, or DPSP link (${esc((lens.dpspArticles || "").split(",")[0])}).</div>
              <div class="mains-step"><strong>2. Body · Provisions</strong>Key pillars, eligibility, FY26-27 outlay &amp; CS/CSS pattern.</div>
              <div class="mains-step"><strong>3. Impact &amp; Data</strong>Use Economic/Social/Governance points &amp; milestones.</div>
              <div class="mains-step"><strong>4. Conclusion</strong>Pair challenges with concrete way forward &amp; SDGs.</div>
            </div>
            <div class="way-forward-box"><strong>Way Forward Hook:</strong> ${esc(lens.wayForward || "")}</div>
          </div>
        </div>

        <div class="dossier-section"><h4>Prelims High-Yield Facts &amp; Cross-Exam Overlap</h4>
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
    else if (state.view === "atlas") renderAtlas();
    else if (state.view === "explorer") renderExplorer();
    else if (state.view === "radar") renderRadar();
    else if (state.view === "matrix") renderMatrix();
    else if (state.view === "compare") renderCompare();
    else if (state.view === "quiz") renderQuiz();
    else if (state.view === "changelog") renderChangelog();
  }

  function closeSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    const bd = document.getElementById("sidebarBackdrop");
    if (bd) bd.classList.remove("open");
  }

  function toggleSidebar() {
    const sb = document.getElementById("sidebar");
    const bd = document.getElementById("sidebarBackdrop");
    const open = sb.classList.toggle("open");
    if (bd) bd.classList.toggle("open", open);
  }

  function go(view, filterPatch) {
    state.view = view;
    if (filterPatch) {
      state.filters = Object.assign(state.filters, { tier:"all", status:"all", ministry:"all", category:"all", schemeType:"all", gs:"all", pillar:"all", delta:"all", prep:"all" }, filterPatch);
    }
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    document.querySelectorAll(".mob-nav-btn[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.id === "view-" + view));
    closeSidebar();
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
      state.quiz.mode = mode || "trap";
      if (tierFilter) state.quiz.tierFilter = tierFilter;
      buildDeck();
      if (state.quiz.mode === "trap") buildTrapList(); else buildQuizList();
      go("quiz");
    },
    searchTerm(q) {
      state.search = q;
      const gsEl = document.getElementById("globalSearch");
      if (gsEl) gsEl.value = q;
      go("explorer");
    },
    setDelta(d) { state.filters.delta = d; renderExplorer(); },
    setLayout(l) { state.filters.layout = l; renderExplorer(); },
    resetFilters() {
      state.search = ""; document.getElementById("globalSearch").value = "";
      state.filters = { tier:"all", status:"all", ministry:"all", category:"all", schemeType:"all", gs:"all", pillar:"all", delta:"all", prep:"all", sort:"score-desc", layout: state.filters.layout };
      renderExplorer();
    },
    setCompare(ids) { state.compareIds = ids; renderCompare(); },
    setQuizMode(m) {
      state.quiz.mode = m; state.quiz.flipped = false;
      if (m === "trap") buildTrapList();
      else if (m === "quiz") buildQuizList();
      renderQuiz();
    },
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
          ${q.explain ? `<div style="margin-top:5px;color:var(--text);font-size:12px;">${esc(q.explain)}</div>` : ""}
          <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-primary" onclick="window._app.nextQuizQ()">Next Question →</button>
            <button class="btn btn-sm" onclick="window._app.openDrawer('${esc(q.scheme.id)}')">Open Mains Studio</button>
          </div>
        </div>
      `;
    },
    nextQuizQ() { state.quiz.qIndex++; state.quiz.qAnswered = false; renderQuiz(); },
    newQuiz() { if (state.quiz.mode === "trap") buildTrapList(); else buildQuizList(); renderQuiz(); },
    shuffleStudy() {
      buildDeck();
      if (state.quiz.mode === "trap") buildTrapList(); else buildQuizList();
      toast(state.quiz.mode === "flashcard" ? "Deck shuffled!" : state.quiz.mode === "trap" ? "Fresh Prelims Trap set!" : "Fresh Quick MCQ set!");
      renderQuiz();
    },
    exportProgress() {
      downloadFile("goi_study_progress_backup.json", JSON.stringify(state.progress, null, 2));
      toast("Exported study progress backup");
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    loadStorage();
    renderOverview();

    document.querySelectorAll(".nav-btn").forEach(btn => { btn.addEventListener("click", () => go(btn.dataset.view)); });
    document.querySelectorAll(".mob-nav-btn[data-view]").forEach(btn => { btn.addEventListener("click", () => go(btn.dataset.view)); });
    const mobMore = document.getElementById("mobMoreBtn");
    if (mobMore) mobMore.addEventListener("click", toggleSidebar);
    const sbBackdrop = document.getElementById("sidebarBackdrop");
    if (sbBackdrop) sbBackdrop.addEventListener("click", closeSidebar);
    document.getElementById("mobileMenuBtn").addEventListener("click", toggleSidebar);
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
      const tabMap = { "1":"overview","2":"atlas","3":"explorer","4":"radar","5":"compare","6":"quiz" };
      if (tabMap[e.key]) go(tabMap[e.key]);
    });
  });
})();
