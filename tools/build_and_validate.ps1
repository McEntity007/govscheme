$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $Root "data"
$ModulesDir = Join-Path $DataDir "modules"
$PdfDir = Join-Path $Root "pdf"
if (-not (Test-Path $PdfDir)) { New-Item -ItemType Directory -Path $PdfDir | Out-Null }

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function HtmlEsc([object]$Val) {
  if ($null -eq $Val) { return "" }
  return [System.Net.WebUtility]::HtmlEncode([string]$Val)
}

function StatusBadgeClass([string]$Status) {
  $s = $Status.ToLower()
  if ($s -match "newly") { return "st-new" }
  if ($s -match "revamp") { return "st-rev" }
  if ($s -match "extend") { return "st-ext" }
  if ($s -match "budget") { return "st-bud" }
  if ($s -match "conclud|merged") { return "st-end" }
  return "st-act"
}

Write-Host "1) Loading meta.json and data/modules/*.json ..." -ForegroundColor Cyan
$metaRaw = Get-Content -Path (Join-Path $DataDir "meta.json") -Raw -Encoding UTF8
$meta = $metaRaw | ConvertFrom-Json

$moduleFiles = Get-ChildItem -Path $ModulesDir -Filter "*.json" | Sort-Object Name
if ($moduleFiles.Count -eq 0) { throw "No module JSON files found in $ModulesDir" }

$allSchemes = New-Object System.Collections.Generic.List[object]
$seenIds = @{}
$errors = New-Object System.Collections.Generic.List[string]

$validCategories = @(
  "Agriculture, Rural & Environment",
  "Banking, Financial Services and Insurance",
  "Business & Entrepreneurship",
  "Education & Learning",
  "Health & Wellness",
  "Housing & Shelter",
  "Public Safety, Law & Justice",
  "Science, IT & Communications",
  "Skills & Employment",
  "Social welfare & Empowerment",
  "Sports & Culture",
  "Transport & Infrastructure",
  "Travel & Tourism",
  "Utility & Sanitation",
  "Women and Child"
)
$validStatuses = @("Active","Newly Launched","Revamped / Upgraded","Extended","Merged / Replaced","Concluded / Pilot Ended","Budget Announced")
$validTypes = @("Central Sector Scheme","Centrally Sponsored Scheme","Statutory / Act-Based","Policy / Mission / Fund","Institutional / PSU-Led")

foreach ($mf in $moduleFiles) {
  Write-Host "   Reading $($mf.Name) ..."
  $raw = Get-Content -Path $mf.FullName -Raw -Encoding UTF8
  $items = $raw | ConvertFrom-Json
  if ($items -isnot [System.Array]) { $items = @($items) }
  foreach ($s in $items) {
    if ([string]::IsNullOrWhiteSpace($s.id)) { $errors.Add("$($mf.Name): missing id"); continue }
    if ($seenIds.ContainsKey($s.id)) { $errors.Add("Duplicate id '$($s.id)' in $($mf.Name)") }
    $seenIds[$s.id] = $true

    foreach ($req in @("name","acronym","ministry","category","schemeType","status","tier","significanceScore","launchDate","lastMajorUpdate","purpose","eligibility","budget","implications","examPerspective")) {
      if ($null -eq $s.$req) { $errors.Add("[$($s.id)] missing required field '$req'") }
    }
    if ($s.tier -lt 1 -or $s.tier -gt 4) { $errors.Add("[$($s.id)] invalid tier '$($s.tier)'") }
    if ($s.significanceScore -lt 1 -or $s.significanceScore -gt 100) { $errors.Add("[$($s.id)] invalid score '$($s.significanceScore)'") }
    if ($validCategories -notcontains $s.category) { $errors.Add("[$($s.id)] invalid category '$($s.category)'") }
    if ($validStatuses -notcontains $s.status) { $errors.Add("[$($s.id)] invalid status '$($s.status)'") }
    if ($validTypes -notcontains $s.schemeType) { $errors.Add("[$($s.id)] invalid schemeType '$($s.schemeType)'") }
    $allSchemes.Add($s)
  }
}

if ($errors.Count -gt 0) {
  Write-Host "VALIDATION FAILED:" -ForegroundColor Red
  $errors | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}

# Helper: enrich every scheme with deterministic UPSC CSE Policy Lens (GS Papers, DPSP Articles, Policy Pillar, Mains Prompt, Prelims Trap)
function Get-UpscLens([object]$s) {
  $id = [string]$s.id
  $min = [string]$s.ministry
  $cat = [string]$s.category
  $stype = [string]$s.schemeType
  $tags = ((@($s.secondaryTags)) -join " ").ToLower()
  $acr = [string]$s.acronym
  $nm = [string]$s.name

  # 1) Determine National Policy Pillar (8 coherent governance pillars)
  $pillar = "Inclusive Governance, Tribal & Gender Justice"
  if ($id -match "pm-kisan|pm-ddky|pmfby|kcc|digital-agri|aif|pmksy-agri|fpo-10000|soil-health|e-nam|smam|pmmsy|pm-mkssy|fidf|ahidf|rashtriya-gokul|pm-kisan-sampada|pm-fme|worlds-largest-grain") {
    $pillar = "Rural Economy & Agrarian Transformation"
  } elseif ($id -match "vb-g-ram-g|pmgkay|pmssy-nsap|pmay-g|pmay-u|day-nrlm|lakhpati-didi|sbm-g|sbm-u|jjm|atal-bhujal|namaste|amrut") {
    $pillar = "Welfare, Poverty, Water & Food Security"
  } elseif ($id -match "ab-pmjay|poshan|samagra-shiksha|pm-poshan|pm-shri|pm-vidyalaxmi|ullas|pm-usha|onos|pm-setu|pmkvy|pm-internship|navya-2|pmvbry|pmbjp|dr-ambedkar-medical|biopharma-shakti") {
    $pillar = "Human Capital (Health, Education & Skills)"
  } elseif ($id -match "pmjdy|pmmy|ups|nps|stand-up-india|pmjjby|pmsby|apy|ssy|bima-sakhi|pm-sym|pm-kmy|epf-scheme|eps-scheme|pm-svanidhi") {
    $pillar = "Financial Inclusion, Credit & Social Security"
  } elseif ($id -match "pm-surya-ghar|gec-3|vgf-energy|pm-surya-sarovar|pm-kusum|shp-development|gobardhan|pmuy|national-green-hydrogen|pm-e-drive|mission-mausam|critical-mineral") {
    $pillar = "Energy Transition & Climate Resilience"
  } elseif ($id -match "sagarmala|cmps|maritime-development|modified-udan|pmgsy|pm-devine|postal-estates|dilrmp|svamitva") {
    $pillar = "Infrastructure, Logistics & Regional Dev"
  } elseif ($id -match "pm-vishwakarma|pmegp|sme-growth|sri-fund|bhavya|ecms-40000|ism-2|indiaai|national-quantum|bioe3|khelo-india-sgm|vistar") {
    $pillar = "Industrial Policy, MSMEs & Deep Tech"
  } else {
    $pillar = "Inclusive Governance, Tribal & Gender Justice"
  }

  # 2) Map UPSC Mains GS Papers accurately
  $gs = New-Object System.Collections.Generic.List[string]
  if ($pillar -eq "Rural Economy & Agrarian Transformation") {
    $gs.Add("GS-III (Agriculture & Food)")
    $gs.Add("GS-II (Welfare Schemes)")
  } elseif ($pillar -eq "Welfare, Poverty, Water & Food Security") {
    $gs.Add("GS-II (Welfare & Social Justice)")
    if ($id -match "vb-g-ram-g|pmgkay|day-nrlm") { $gs.Add("GS-III (Inclusive Growth)") }
    if ($id -match "jjm|atal-bhujal|sbm-") { $gs.Add("GS-III (Environment & Water)") }
    if ($id -match "day-nrlm|lakhpati-didi|pmay") { $gs.Add("GS-I (Society)") }
  } elseif ($pillar -eq "Human Capital (Health, Education & Skills)") {
    $gs.Add("GS-II (Health, Education & HR)")
    if ($id -match "pm-setu|pmvbry|pm-internship|pmkvy|biopharma") { $gs.Add("GS-III (Growth & Employment)") }
    if ($id -match "navya-2|poshan") { $gs.Add("GS-I (Women & Social Empowerment)") }
  } elseif ($pillar -eq "Financial Inclusion, Credit & Social Security") {
    $gs.Add("GS-III (Economy & Banking)")
    $gs.Add("GS-II (Social Justice)")
    if ($id -match "ssy|bima-sakhi") { $gs.Add("GS-I (Women Empowerment)") }
  } elseif ($pillar -eq "Energy Transition & Climate Resilience") {
    $gs.Add("GS-III (Environment & Energy)")
    $gs.Add("GS-III (Infrastructure)")
  } elseif ($pillar -eq "Infrastructure, Logistics & Regional Dev") {
    $gs.Add("GS-III (Infrastructure & Growth)")
    if ($id -match "pm-devine|svamitva|dilrmp") { $gs.Add("GS-II (Federalism & Governance)") }
  } elseif ($pillar -eq "Industrial Policy, MSMEs & Deep Tech") {
    $gs.Add("GS-III (Industry & MSMEs)")
    if ($id -match "indiaai|quantum|bioe3|ism-2|ecms|vistar") { $gs.Add("GS-III (Science & Tech)") }
    if ($id -match "pm-vishwakarma|pmegp") { $gs.Add("GS-II (Welfare Schemes)") }
  } else {
    $gs.Add("GS-II (Governance & Social Justice)")
    $gs.Add("GS-I (Society & Diversity)")
    if ($id -match "pm-vgsy|rgsa") { $gs.Add("GS-II (Local Self-Gov / PRIs)") }
  }

  # 3) Accurate Constitutional / DPSP Article Linkages
  $dpsp = "Art. 38 (Social Order), Art. 39 (Adequate Livelihood)"
  if ($id -match "vb-g-ram-g|pmvbry|pm-internship|pmkvy|pm-setu|pmegp|pm-vishwakarma|pm-svanidhi") {
    $dpsp = "Art. 39(a), Art. 41 (Right to Work), Art. 43 (Living Wage & Cottage Industries)"
  } elseif ($id -match "pm-kisan|pm-ddky|pmfby|kcc|digital-agri|aif|pmksy-agri|fpo-10000|soil-health|e-nam|smam|pmmsy|pm-mkssy|fidf|ahidf|rashtriya-gokul|pm-kisan-sampada|pm-fme|worlds-largest-grain") {
    $dpsp = "Art. 48 (Agriculture & Animal Husbandry), Art. 43B (Cooperatives), Art. 38"
  } elseif ($id -match "ab-pmjay|pmbjp|dr-ambedkar-medical|biopharma-shakti|poshan|pmgkay|pmuy") {
    $dpsp = "Art. 47 (Nutrition & Public Health), Art. 21 (Right to Life)"
  } elseif ($id -match "samagra-shiksha|pm-poshan|pm-shri|pm-vidyalaxmi|ullas|pm-usha|onos|emrs|shreshta") {
    $dpsp = "Art. 21A (Education), Art. 45 (Early Childhood), Art. 46 (SC/ST Education)"
  } elseif ($id -match "pm-vgsy|rgsa|svamitva") {
    $dpsp = "Art. 40 (Village Panchayats), Art. 243G (73rd Amendment Powers)"
  } elseif ($id -match "dajgua|pm-janman|pm-ajay|namaste|smile|shreyas-avyay") {
    $dpsp = "Art. 46 (SC/ST/Weaker Sections), Art. 15, Art. 17, Art. 21 (Dignity)"
    if ($id -match "dajgua|pm-janman") { $dpsp = "Art. 46, Art. 275(1) (Tribal Grants), Fifth/Sixth Schedule" }
  } elseif ($id -match "mission-shakti|bbbp|mission-vatsalya|navya-2|lakhpati-didi|day-nrlm|ssy|bima-sakhi") {
    $dpsp = "Art. 15(3) (Women & Children), Art. 39(e)-(f), Art. 42 (Maternity Relief)"
  } elseif ($id -match "pmssy-nsap|apy|pm-sym|pm-kmy|ups|nps|epf|eps|pmjjby|pmsby") {
    $dpsp = "Art. 41 (Old Age/Sickness/Disablement Assistance), Art. 38"
  } elseif ($id -match "pm-surya|gec-3|vgf-energy|shp-|gobardhan|green-hydrogen|pm-e-drive|atal-bhujal|mission-mausam|sbm-|jjm|amrut") {
    $dpsp = "Art. 48A (Environment Protection), Art. 51A(g), Art. 21 (Clean Air & Water)"
  } elseif ($id -match "pmay-") {
    $dpsp = "Art. 21 (Right to Shelter), Art. 38, Art. 39(a)"
  } elseif ($id -match "pm-devine") {
    $dpsp = "Art. 38(2) (Minimise Regional Inequalities), Sixth Schedule / Art. 371"
  } elseif ($id -match "indiaai|quantum|bioe3|ism-2|ecms|vistar|gyan-bharatam") {
    $dpsp = "Art. 51A(h) (Scientific Temper), Art. 38, Art. 49 (Heritage for GBM)"
    if ($id -eq "gyan-bharatam") { $dpsp = "Art. 49 (Heritage Protection), Art. 51A(f)" }
    if ($id -eq "vistar") { $dpsp = "Art. 38 (Evidence-Based Policy), Seventh Schedule Union List 94" }
  } elseif ($id -match "bhavya|sme-growth|sri-fund|cmps|sagarmala|maritime|modified-udan|pmgsy|critical-mineral|postal-estates|dilrmp|pmjdy|pmmy|stand-up") {
    $dpsp = "Art. 38, Art. 39(b)-(c) (Material Resources & Inclusive Growth)"
  }

  # 4) Prelims Funding Architecture Trap Note
  $trapNote = switch ($stype) {
    "Central Sector Scheme" { "Central Sector (100% Union-funded & implemented directly by Centre/agencies — common Prelims trap: do NOT confuse with 60:40 CSS)." }
    "Centrally Sponsored Scheme" { "Centrally Sponsored (Centre–State cost sharing, typically 60:40 general / 90:10 NE-Hilly; implemented by States)." }
    "Statutory / Act-Based" { "Statutory Framework backed by an Act of Parliament (carries legally enforceable entitlements/obligations)." }
    "Policy / Mission / Fund" { "Mission / Policy / Blended Fund architecture (often converges multiple existing schemes or leverages institutional/private capital)." }
    default { "Institutional / PSU-led programme operating through autonomous bodies, banks, insurers, or regulators rather than pure budget grants." }
  }

  # 5) Authentic 10/15-mark Mains GS Practice Prompt
  $primaryGs = $gs[0]
  $mainsPrompt = if ($pillar -eq "Rural Economy & Agrarian Transformation") {
    "Assess the role of $nm ($acr) in transitioning Indian agriculture from production-centric support to income security and resilience. What structural bottlenecks limit its effectiveness? ($primaryGs · 15 marks)"
  } elseif ($pillar -eq "Welfare, Poverty, Water & Food Security") {
    "How far has $nm ($acr) strengthened India's social safety net and rights-based service delivery? Discuss persistent exclusion, targeting, and fiscal challenges. ($primaryGs · 15 marks)"
  } elseif ($pillar -eq "Human Capital (Health, Education & Skills)") {
    "Evaluate how $nm ($acr) addresses human-capital deficits to harness India's demographic dividend. Suggest institutional reforms for better outcome accountability. ($primaryGs · 15 marks)"
  } elseif ($pillar -eq "Financial Inclusion, Credit & Social Security") {
    "Examine the contribution of $nm ($acr) in deepening formal financial inclusion and old-age/risk protection. Critically analyse sustainability and last-mile uptake gaps. ($primaryGs · 10 marks)"
  } elseif ($pillar -eq "Energy Transition & Climate Resilience") {
    "Discuss how $nm ($acr) aligns India's energy security and net-zero 2070 goals with domestic manufacturing competitiveness. Identify implementation risks. ($primaryGs · 15 marks)"
  } elseif ($pillar -eq "Infrastructure, Logistics & Regional Dev") {
    "Analyse the strategic importance of $nm ($acr) in lowering logistics costs, improving last-mile connectivity, and balancing regional disparities. ($primaryGs · 10 marks)"
  } elseif ($pillar -eq "Industrial Policy, MSMEs & Deep Tech") {
    "How does $nm ($acr) strengthen India's industrial competitiveness and technological sovereignty in global value chains? Highlight key challenges ahead. ($primaryGs · 15 marks)"
  } else {
    "Critically evaluate $nm ($acr) as an instrument of inclusive governance, empowerment, and cooperative federalism under the Indian Constitution. ($primaryGs · 10 marks)"
  }

  # 6) Compact Way Forward Hook (derived cleanly from scheme reality)
  $wayForward = "Shift from outlay-tracking to measurable outcome audits, strengthen State/local-body capacity & digital interoperability, plug exclusion errors via dynamic registries, and align execution with localized SDGs."
  if ($id -match "vb-g-ram-g") { $wayForward = "Ensure smooth MGNREGA-to-VGPP institutional transition, ring-fence timely wage release norms, and integrate Gram Sabha social audits with satellite asset verification." }
  elseif ($id -match "pm-kisan|pm-ddky|kcc") { $wayForward = "Include tenant farmers/sharecroppers via verified digital registries (AgriStack/land leasing reform), periodically index transfer value, and deepen RRB credit in lagging districts." }
  elseif ($id -match "ab-pmjay") { $wayForward = "Pair demand-side insurance with public primary/secondary hospital strengthening, revise package rates transparently, and enforce real-time NHA anti-fraud audits." }

  return [ordered]@{
    gsPapers = @($gs)
    primaryGs = if ($primaryGs -match "^GS-I\b") { "GS-I" } elseif ($primaryGs -match "^GS-II\b") { "GS-II" } else { "GS-III" }
    dpspArticles = $dpsp
    policyPillar = $pillar
    fundingTrapNote = $trapNote
    mainsPrompt = $mainsPrompt
    wayForward = $wayForward
  }
}

$sortedSchemes = $allSchemes | Sort-Object @{Expression={[int]$_.tier}; Ascending=$true}, @{Expression={[int]$_.significanceScore}; Descending=$true}, @{Expression={[string]$_.name}; Ascending=$true}
foreach ($s in $sortedSchemes) {
  $lens = Get-UpscLens $s
  $s | Add-Member -NotePropertyName "upscLens" -NotePropertyValue $lens -Force
}
Write-Host "   Validated $($sortedSchemes.Count) schemes across $($moduleFiles.Count) modules + attached UPSC Policy Lens (0 errors)." -ForegroundColor Green

# 2) Write master JSON & JS bundle
$masterObj = [ordered]@{
  meta = $meta
  schemes = @($sortedSchemes)
}
$masterJson = $masterObj | ConvertTo-Json -Depth 20
[System.IO.File]::WriteAllText((Join-Path $DataDir "schemes_db.json"), $masterJson, $Utf8NoBom)
[System.IO.File]::WriteAllText((Join-Path $DataDir "schemes_db.js"), "window.SCHEMES_DB = $masterJson;`n", $Utf8NoBom)
# Auto-bump cache-busting query string in index.html so browsers never serve stale CSS/JS!
$indexPath = Join-Path $Root "index.html"
if (Test-Path $indexPath) {
  $cacheVer = "$(($meta.databaseVersion -replace '[^a-zA-Z0-9-]', ''))-$(Get-Date -Format 'HHmm')"
  $idxHtml = Get-Content -Path $indexPath -Raw -Encoding UTF8
  $idxHtml = $idxHtml -replace 'styles\.css(\?v=[^"]*)?', "styles.css?v=$cacheVer"
  $idxHtml = $idxHtml -replace 'data/schemes_db\.js(\?v=[^"]*)?', "data/schemes_db.js?v=$cacheVer"
  $idxHtml = $idxHtml -replace 'app\.js(\?v=[^"]*)?', "app.js?v=$cacheVer"
  [System.IO.File]::WriteAllText($indexPath, $idxHtml, $Utf8NoBom)
  Write-Host "2) Wrote data/schemes_db.json, schemes_db.js & stamped cache-buster ?v=$cacheVer in index.html" -ForegroundColor Cyan
} else {
  Write-Host "2) Wrote data/schemes_db.json and data/schemes_db.js" -ForegroundColor Cyan
}

# 3) Compute stats for PDF
$t1 = @($sortedSchemes | Where-Object { $_.tier -eq 1 })
$t2 = @($sortedSchemes | Where-Object { $_.tier -eq 2 })
$t3 = @($sortedSchemes | Where-Object { $_.tier -eq 3 })
$t4 = @($sortedSchemes | Where-Object { $_.tier -eq 4 })
$deltaSchemes = @($sortedSchemes | Where-Object { $_.postMySchemeDelta -eq $true } | Sort-Object lastMajorUpdate -Descending)
$missingSchemes = @($sortedSchemes | Where-Object { $_.mySchemeStatus -eq "Missing on myScheme" })
$nabardCount = @($sortedSchemes | Where-Object { $_.inNabard75 -eq $true }).Count
$ministryGroups = $sortedSchemes | Group-Object ministry | Sort-Object Count -Descending

# Helper to build scheme dossier HTML
function BuildDossierCard([object]$s, [int]$rank, [bool]$compact) {
  $tags = ""
  if ($s.postMySchemeDelta) { $tags += '<span class="pill pill-delta">POST-18 SEP 2026</span>' }
  if ($s.mySchemeStatus -eq "Missing on myScheme") { $tags += '<span class="pill pill-miss">MISSING ON MYSCHEME</span>' }
  if ($s.upscLens -and $s.upscLens.primaryGs) { $tags += "<span class='pill pill-gs'>$(HtmlEsc $s.upscLens.primaryGs)</span>" }

  $featuresHtml = (@($s.keyFeatures) | ForEach-Object { "<li>$(HtmlEsc $_)</li>" }) -join ""
  $factsHtml = (@($s.examPerspective.highYieldFacts) | ForEach-Object { "<li>$(HtmlEsc $_)</li>" }) -join ""
  $stCls = StatusBadgeClass $s.status
  $formerHtml = if ($s.formerName) { "<span class='former'> · ex: $(HtmlEsc $s.formerName)</span>" } else { "" }

  if ($compact) {
    return @"
<div class="dossier compact tier-$($s.tier)">
  <div class="d-head">
    <div class="d-badges">
      <span class="pill pill-rank">#$rank</span>
      <span class="pill pill-t$($s.tier)">T$($s.tier) · $($s.significanceScore)/100</span>
      <span class="pill $stCls">$(HtmlEsc $s.status)</span>
      $tags
    </div>
    <h3>$(HtmlEsc $s.name) <span class="acr">($(HtmlEsc $s.acronym))</span></h3>
    <div class="d-sub">$(HtmlEsc $s.ministry) · $(HtmlEsc $s.schemeType) · Launched: $(HtmlEsc $s.launchDate) · Updated: $(HtmlEsc $s.lastMajorUpdate)$formerHtml</div>
  </div>
  <div class="d-body">
    <p class="purpose"><strong>Purpose:</strong> $(HtmlEsc $s.purpose)</p>
    <div class="budget-row">
      <div><span>FY 2026–27 / Annual</span><strong>$(HtmlEsc $s.budget.fy2026_27)</strong></div>
      <div><span>Total Outlay</span><strong>$(HtmlEsc $s.budget.totalOutlay)</strong></div>
      <div><span>Funding</span><strong>$(HtmlEsc $s.budget.fundingPattern)</strong></div>
    </div>
    <p class="compact-line"><strong>Eligibility:</strong> $(HtmlEsc $s.eligibility)</p>
    <p class="compact-line"><strong>Key Features:</strong> $(HtmlEsc ((@($s.keyFeatures)) -join " • "))</p>
    <p class="compact-line"><strong>Implications:</strong> <em>Econ:</em> $(HtmlEsc $s.implications.economic) | <em>Challenges:</em> $(HtmlEsc $s.implications.challenges)</p>
    <p class="compact-line fact-line"><strong>Exam Hooks:</strong> $(HtmlEsc ((@($s.examPerspective.highYieldFacts)) -join " | "))</p>
  </div>
</div>
"@
  }

  return @"
<div class="dossier tier-$($s.tier)">
  <div class="d-head">
    <div class="d-badges">
      <span class="pill pill-rank">#$rank</span>
      <span class="pill pill-t$($s.tier)">TIER $($s.tier) · SCORE $($s.significanceScore)/100</span>
      <span class="pill $stCls">$(HtmlEsc $s.status)</span>
      <span class="pill pill-type">$(HtmlEsc $s.schemeType)</span>
      $tags
    </div>
    <h3>$(HtmlEsc $s.name) <span class="acr">($(HtmlEsc $s.acronym))</span></h3>
    <div class="d-sub"><strong>$(HtmlEsc $s.ministry)</strong> · Agency: $(HtmlEsc $s.implementingAgency)$formerHtml</div>
    <div class="d-timeline">Launched: <strong>$(HtmlEsc $s.launchDate)</strong> &nbsp;|&nbsp; Latest Update: <strong>$(HtmlEsc $s.lastMajorUpdate)</strong> &nbsp;|&nbsp; Horizon: <strong>$(HtmlEsc $s.horizon)</strong></div>
  </div>
  <div class="d-body">
    <p class="purpose"><strong>Purpose:</strong> $(HtmlEsc $s.purpose)</p>
    <div class="budget-row">
      <div><span>FY 2026–27 (BE)</span><strong>$(HtmlEsc $s.budget.fy2026_27)</strong></div>
      <div><span>Total Multi-Year Outlay</span><strong>$(HtmlEsc $s.budget.totalOutlay)</strong></div>
      <div><span>Funding Pattern</span><strong>$(HtmlEsc $s.budget.fundingPattern)</strong></div>
    </div>
    <div class="two-col">
      <div>
        <h4>Key Provisions &amp; Features</h4>
        <ul>$featuresHtml</ul>
      </div>
      <div>
        <h4>Eligibility &amp; Exclusions</h4>
        <p class="sm"><strong>Eligible:</strong> $(HtmlEsc $s.eligibility)</p>
        <p class="sm"><strong>Exclusions:</strong> $(HtmlEsc $s.exclusions)</p>
        <p class="sm milestone"><strong>Latest Milestone:</strong> $(HtmlEsc $s.latestMilestone)</p>
      </div>
    </div>
    <div class="imp-grid">
      <div class="imp e"><strong>Economic</strong>$(HtmlEsc $s.implications.economic)</div>
      <div class="imp s"><strong>Social</strong>$(HtmlEsc $s.implications.social)</div>
      <div class="imp g"><strong>Governance / Fiscal</strong>$(HtmlEsc $s.implications.governance)</div>
      <div class="imp c"><strong>Challenges</strong>$(HtmlEsc $s.implications.challenges)</div>
    </div>
    <div class="exam-box">
      <strong>UPSC Prelims &amp; Mains Lens</strong> &nbsp;<span class="sdg">$(HtmlEsc $s.upscLens.dpspArticles)</span> &nbsp;<span class="exams">[$(HtmlEsc ((@($s.upscLens.gsPapers)) -join " · "))]</span>
      <ul>$factsHtml</ul>
      <div class="mains-q"><strong>Mains Practice:</strong> $(HtmlEsc $s.upscLens.mainsPrompt)</div>
    </div>
    <div class="d-src">Policy Pillar: <strong>$(HtmlEsc $s.upscLens.policyPillar)</strong> · myScheme: <strong>$(HtmlEsc $s.mySchemeStatus)</strong> · Sources: $(HtmlEsc ((@($s.sources)) -join " · "))</div>
  </div>
</div>
"@
}

# Build Quick-Reference Master Index Rows
$rank = 0
$indexRows = foreach ($s in $sortedSchemes) {
  $rank++
  $mark = ""
  if ($s.postMySchemeDelta) { $mark += " ★" }
  if ($s.mySchemeStatus -eq "Missing on myScheme") { $mark += " ◆" }
  "<tr>
    <td class='c'>$rank</td>
    <td><strong>$(HtmlEsc $s.acronym)</strong>$mark<div class='tbl-sub'>$(HtmlEsc $s.name)</div></td>
    <td class='c'><span class='pill pill-t$($s.tier)'>T$($s.tier)·$($s.significanceScore)</span></td>
    <td>$(HtmlEsc ($s.ministry -replace '^Ministry of ', 'Min. of '))</td>
    <td>$(HtmlEsc $s.status)</td>
    <td>$(HtmlEsc $s.budget.fy2026_27)<div class='tbl-sub'>$(HtmlEsc $s.budget.totalOutlay)</div></td>
    <td class='c'>$(HtmlEsc $s.lastMajorUpdate)</td>
    <td class='c'>&#9744;</td>
  </tr>"
}

$deltaRows = foreach ($s in $deltaSchemes) {
  "<tr>
    <td><strong>$(HtmlEsc $s.lastMajorUpdate)</strong></td>
    <td><strong>$(HtmlEsc $s.acronym)</strong> — $(HtmlEsc $s.name)</td>
    <td>$(HtmlEsc ($s.ministry -replace '^Ministry of ', 'Min. of '))</td>
    <td><span class='pill pill-t$($s.tier)'>T$($s.tier)</span></td>
    <td>$(HtmlEsc $s.budget.totalOutlay)</td>
    <td>$(HtmlEsc $s.latestMilestone)</td>
  </tr>"
}

$missingRows = foreach ($s in $missingSchemes) {
  "<li><strong>$(HtmlEsc $s.acronym) — $(HtmlEsc $s.name)</strong> ($(HtmlEsc $s.ministry)): $(HtmlEsc $s.latestMilestone)</li>"
}

$catRows = foreach ($c in $meta.mySchemeReference.categories) {
  $ourCnt = @($sortedSchemes | Where-Object { $_.category -eq $c.name }).Count
  "<tr><td>$(HtmlEsc $c.name)</td><td class='c'>$($c.total)</td><td class='c'>$($c.central)</td><td class='c'><strong>$ourCnt</strong></td></tr>"
}

$minRows = foreach ($g in $ministryGroups) {
  $acronyms = ($g.Group | ForEach-Object { "$(HtmlEsc $_.acronym) (T$($_.tier))" }) -join ", "
  "<tr><td><strong>$(HtmlEsc $g.Name)</strong></td><td class='c'>$($g.Count)</td><td class='sm-cell'>$acronyms</td></tr>"
}

# Build Dossier sections with accurate overall ranks
$globalRank = 0
$t1Html = ($t1 | ForEach-Object { $globalRank++; BuildDossierCard $_ $globalRank $false }) -join "`n"
$t2Html = ($t2 | ForEach-Object { $globalRank++; BuildDossierCard $_ $globalRank $false }) -join "`n"
$t3Html = ($t3 | ForEach-Object { $globalRank++; BuildDossierCard $_ $globalRank $true }) -join "`n"
$t4Html = ($t4 | ForEach-Object { $globalRank++; BuildDossierCard $_ $globalRank $true }) -join "`n"

$html = @"
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Government of India Schemes — Exam Master Compendium 2026-27</title>
<style>
  @page {
    size: A4 portrait;
    margin: 12mm 11mm 14mm 11mm;
    @bottom-left {
      content: "GoI Schemes Exam Master Compendium (2026–27) · Verified 28 Dec 2026";
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 7.5pt;
      color: #64748b;
    }
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 7.5pt;
      font-weight: 700;
      color: #0f2744;
    }
  }
  @page :first {
    margin: 0;
    @bottom-left { content: none; }
    @bottom-right { content: none; }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "Segoe UI", system-ui, Arial, sans-serif;
    font-size: 8.6pt;
    line-height: 1.38;
    color: #1a2430;
    background: #fff;
  }
  /* Cover */
  .cover {
    width: 210mm;
    height: 297mm;
    background: linear-gradient(155deg, #0b1e36 0%, #102a49 60%, #163b5e 100%);
    color: #fff;
    padding: 24mm 20mm 20mm;
    display: flex;
    flex-direction: column;
    page-break-after: always;
    position: relative;
  }
  .tricolor { display: flex; width: 90px; height: 5px; border-radius: 4px; overflow: hidden; margin-bottom: 20px; }
  .tricolor span:nth-child(1) { flex: 1; background: #f28c28; }
  .tricolor span:nth-child(2) { flex: 1; background: #ffffff; }
  .tricolor span:nth-child(3) { flex: 1; background: #1ea36e; }
  .cover-eyebrow { font-size: 9.5pt; letter-spacing: 0.14em; text-transform: uppercase; color: #f6ba6e; font-weight: 700; margin-bottom: 10px; }
  .cover h1 { font-size: 32pt; line-height: 1.1; margin: 0 0 14px; font-weight: 800; letter-spacing: -0.02em; }
  .cover-sub { font-size: 12.5pt; color: #c7d9ec; max-width: 155mm; line-height: 1.5; margin-bottom: 26px; }
  .cover-stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
    margin: 14px 0 28px;
  }
  .c-stat {
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(255,255,255,0.16);
    border-radius: 8px;
    padding: 12px 14px;
  }
  .c-stat .num { font-size: 22pt; font-weight: 800; color: #ffd08a; line-height: 1.1; }
  .c-stat .lbl { font-size: 7.8pt; color: #bcd0e5; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 4px; }
  .cover-meta {
    background: rgba(255,255,255,0.06);
    border-left: 3px solid #f28c28;
    padding: 12px 16px;
    font-size: 9pt;
    color: #dce8f5;
    line-height: 1.6;
  }
  .cover-toc { margin-top: auto; border-top: 1px solid rgba(255,255,255,0.18); padding-top: 16px; }
  .cover-toc h3 { font-size: 9pt; text-transform: uppercase; letter-spacing: 0.1em; color: #f6ba6e; margin: 0 0 8px; }
  .toc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 18px; font-size: 9pt; color: #dce8f5; }
  .cover-foot { margin-top: 18px; font-size: 8pt; color: #8fa9c7; display: flex; justify-content: space-between; }

  /* Section Headings */
  .sec-banner {
    background: #0f2744;
    color: #fff;
    padding: 10px 14px;
    border-radius: 6px;
    border-left: 5px solid #c97714;
    margin: 0 0 10px;
    page-break-after: avoid;
  }
  .sec-banner.t1 { border-left-color: #d9463c; }
  .sec-banner.t2 { border-left-color: #e09124; }
  .sec-banner.t3 { border-left-color: #4f67d6; }
  .sec-banner.t4 { border-left-color: #64748b; }
  .sec-banner h2 { margin: 0; font-size: 13.5pt; font-weight: 800; }
  .sec-banner p { margin: 2px 0 0; font-size: 8pt; color: #c7d9ec; }
  .page-break { page-break-before: always; }

  /* Tables */
  table { width: 100%; border-collapse: collapse; font-size: 7.4pt; margin-bottom: 10px; }
  th { background: #eaf0f7; color: #0f2744; text-align: left; padding: 5px 6px; border: 1px solid #cbd5e1; font-weight: 700; text-transform: uppercase; font-size: 6.8pt; }
  td { padding: 4px 6px; border: 1px solid #e2e8f0; vertical-align: top; }
  td.c { text-align: center; white-space: nowrap; }
  td.sm-cell { font-size: 7pt; color: #334155; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  tr:nth-child(even) td { background: #faf9f6; }
  .tbl-sub { font-size: 6.5pt; color: #556170; margin-top: 1px; }

  .info-box {
    background: #f6f4ef;
    border: 1px solid #e1dbd0;
    border-radius: 6px;
    padding: 7px 11px;
    margin-bottom: 8px;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .info-box h4 { margin: 0 0 5px; color: #0f2744; font-size: 8.8pt; }
  .macro-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; margin-bottom: 10px; }
  .m-tile { background: #f0f4f8; border: 1px solid #d7e0ea; border-radius: 5px; padding: 7px 9px; }
  .m-tile span { display: block; font-size: 6.6pt; text-transform: uppercase; color: #556170; font-weight: 700; }
  .m-tile strong { font-size: 8.5pt; color: #0f2744; }

  /* Dossier Cards — tuned so 2 full T1/T2 dossiers fit crisply per A4 page */
  .dossier {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    margin-bottom: 7px;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
    background: #fff;
  }
  .dossier.tier-1 { border-top: 3px solid #b4322a; }
  .dossier.tier-2 { border-top: 3px solid #c97714; }
  .dossier.tier-3 { border-top: 2.5px solid #3949ab; }
  .dossier.tier-4 { border-top: 2.5px solid #64748b; }

  .d-head { background: #f8f7f4; padding: 5px 9px 4px; border-bottom: 1px solid #e2ddd3; }
  .d-badges { display: flex; flex-wrap: wrap; gap: 3px; margin-bottom: 2px; }
  .d-head h3 { margin: 0; font-size: 9.4pt; color: #0f2744; line-height: 1.18; }
  .d-head h3 .acr { color: #b86a10; font-weight: 700; font-size: 8.3pt; }
  .d-sub { font-size: 6.9pt; color: #475569; margin-top: 1.5px; }
  .d-sub .former { color: #7b8694; font-style: italic; }
  .d-timeline { font-size: 6.6pt; color: #334155; margin-top: 2px; background: #edf2f7; padding: 1.5px 6px; border-radius: 3px; display: inline-block; }

  .d-body { padding: 5px 9px 6px; }
  .purpose { margin: 0 0 4px; font-size: 7.4pt; line-height: 1.28; color: #18212b; }
  .budget-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; margin-bottom: 4px; }
  .budget-row div { background: #f4f6f9; border: 1px solid #dde4ec; border-radius: 4px; padding: 3px 6px; }
  .budget-row span { display: block; font-size: 5.9pt; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .budget-row strong { font-size: 6.9pt; color: #0f2744; line-height: 1.2; }

  .two-col { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 8px; margin-bottom: 4px; }
  .two-col h4 { margin: 0 0 2px; font-size: 6.8pt; text-transform: uppercase; color: #0f2744; letter-spacing: 0.03em; border-bottom: 1px solid #e2e8f0; padding-bottom: 1px; }
  .two-col ul { margin: 0; padding-left: 13px; font-size: 6.8pt; line-height: 1.26; }
  .two-col li { margin-bottom: 1.5px; }
  p.sm { margin: 0 0 2px; font-size: 6.8pt; line-height: 1.25; }
  p.milestone { background: #fdf3e4; border-left: 2.5px solid #c97714; padding: 2px 5px; margin-top: 3px; }

  .imp-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-bottom: 4px; }
  .imp { border: 1px solid #e2e8f0; border-radius: 3px; padding: 3px 6px; font-size: 6.6pt; line-height: 1.23; background: #fafaf8; }
  .imp strong { display: block; font-size: 6pt; text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 0.5px; }
  .imp.e strong { color: #146c4e; }
  .imp.s strong { color: #3949ab; }
  .imp.g strong { color: #0e6f7b; }
  .imp.c strong { color: #b4322a; }

  .exam-box { background: #eef4fa; border: 1px solid #c9d9eb; border-radius: 4px; padding: 4px 7px; font-size: 6.7pt; line-height: 1.24; }
  .exam-box strong { color: #0f2744; }
  .exam-box .sdg { color: #146c4e; font-weight: 700; font-size: 6.4pt; }
  .exam-box .exams { color: #475569; font-size: 6.3pt; }
  .exam-box ul { margin: 1.5px 0 0; padding-left: 13px; }
  .exam-box li { margin-bottom: 1px; font-weight: 600; color: #1a2430; }
  .d-src { margin-top: 3px; font-size: 6.2pt; color: #64748b; }

  /* Compact Dossier (T3/T4) */
  .dossier.compact { margin-bottom: 7px; }
  .compact-line { margin: 2.5px 0; font-size: 7.3pt; }
  .fact-line { background: #eef4fa; padding: 3px 6px; border-radius: 3px; color: #0f2744; }

  /* Pills */
  .pill { display: inline-block; padding: 1px 6px; border-radius: 99px; font-size: 6.2pt; font-weight: 700; letter-spacing: 0.03em; }
  .pill-rank { background: #0f2744; color: #fff; }
  .pill-t1 { background: #fdeceb; color: #a1261e; border: 1px solid #f5c2be; }
  .pill-t2 { background: #fdf3e4; color: #9c5b0b; border: 1px solid #f2d2a2; }
  .pill-t3 { background: #eceffa; color: #2c3e99; border: 1px solid #c5cef5; }
  .pill-t4 { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
  .pill-type { background: #f1f5f9; color: #334155; }
  .pill-delta { background: #c97714; color: #fff; }
  .pill-miss { background: #6d28d9; color: #fff; }
  .pill-nab { background: #e6f4ee; color: #146c4e; border: 1px solid #b5dfd0; }
  .pill-gs { background: #0f2744; color: #ffd49c; }
  .mains-q { margin-top: 3px; padding-top: 3px; border-top: 1px dashed #b9cde3; font-size: 6.6pt; color: #1e3a5f; font-style: italic; }
  .st-new { background: #e6f4ee; color: #146c4e; }
  .st-act { background: #eaf0f7; color: #0f2744; }
  .st-rev { background: #eceffa; color: #3949ab; }
  .st-ext { background: #e6f4f6; color: #0e6f7b; }
  .st-bud { background: #fdf3e4; color: #9c5b0b; }
  .st-end { background: #fdeceb; color: #b4322a; }

  .code-note { background: #0d1a2b; color: #dce7f5; padding: 9px 12px; border-radius: 5px; font-family: Consolas, monospace; font-size: 7.4pt; white-space: pre-wrap; }
  table.radar-tbl { font-size: 6.7pt; margin-bottom: 7px; }
  table.radar-tbl td { padding: 3px 5px; line-height: 1.24; }
  table.radar-tbl th { padding: 4px 5px; }
  .legend { font-size: 7pt; color: #475569; margin: 0 0 6px; }
</style>
</head>
<body>

<!-- COVER PAGE -->
<div class="cover">
  <div class="tricolor"><span></span><span></span><span></span></div>
  <div class="cover-eyebrow">UPSC Civil Services (Prelims &amp; Mains) · Public Policy &amp; Governance</div>
  <h1>GoI Policy Atlas<br/>&amp; Schemes Compendium</h1>
  <p class="cover-sub">A significance-ranked, policy-linked master atlas of Indian Government schemes mapped to <strong>GS Papers I–III</strong>, <strong>Constitutional &amp; DPSP Articles</strong>, <strong>8 Policy Pillars</strong>, and <strong>Mains Practice Questions</strong> — verified through <strong>28 December 2026</strong> (with full NABARD/RBI overlap retained).</p>

  <div class="cover-stats">
    <div class="c-stat"><div class="num">$($sortedSchemes.Count)</div><div class="lbl">Policy Schemes</div></div>
    <div class="c-stat"><div class="num">$($t1.Count)</div><div class="lbl">Tier 1 · Flagships</div></div>
    <div class="c-stat"><div class="num">$($deltaSchemes.Count)</div><div class="lbl">Post-18 Sep 2026</div></div>
    <div class="c-stat"><div class="num">8</div><div class="lbl">Policy Pillars</div></div>
  </div>

  <div class="cover-meta">
    <strong>myScheme.gov.in Baseline Verified:</strong> Last Updated On <strong>$($meta.mySchemeReference.lastUpdatedOnSite)</strong> ($($meta.mySchemeReference.version)) — $($meta.mySchemeReference.totalSchemes) total schemes ($($meta.mySchemeReference.centralSchemes) Central / $($meta.mySchemeReference.stateUtSchemes)+ State-UT across $($meta.mySchemeReference.totalCategories) categories &amp; $($meta.mySchemeReference.totalCentralMinistries) Central ministries).<br/>
    <strong>Post-Cutoff Supplement Window:</strong> 18 September 2026 → <strong>28 December 2026</strong> (PIB / Union Cabinet / PFRDA / Union Budget 2026–27).<br/>
    <strong>Database Version:</strong> $($meta.databaseVersion) &nbsp;|&nbsp; <strong>Scalable Source:</strong> <code>Govt_Schemes_Hub/data/modules/*.json</code>
  </div>

  <div class="cover-toc">
    <h3>Inside This Compendium</h3>
    <div class="toc-grid">
      <div><strong>1.</strong> Executive Overview, myScheme Gap Analysis &amp; Budget 2026–27</div>
      <div><strong>5.</strong> Tier 2 — High Priority Schemes ($($t2.Count) Dossiers)</div>
      <div><strong>2.</strong> Post-myScheme Update Radar (18 Sep – 28 Dec 2026)</div>
      <div><strong>6.</strong> Tier 3 — Important Sectoral Schemes ($($t3.Count) Dossiers)</div>
      <div><strong>3.</strong> Master Quick-Reference Index &amp; Revision Checklist</div>
      <div><strong>7.</strong> Tier 4 — Emerging &amp; Specialized Schemes ($($t4.Count))</div>
      <div><strong>4.</strong> Tier 1 — Critical Flagship Schemes ($($t1.Count) Dossiers)</div>
      <div><strong>8.</strong> Ministry Cross-Index &amp; Scalability Update Guide</div>
    </div>
  </div>

  <div class="cover-foot">
    <span>Companion Interactive App: <code>Govt_Schemes_Hub/index.html</code></span>
    <span>Prepared: 28 December 2026</span>
  </div>
</div>

<!-- SECTION 1: OVERVIEW & METHODOLOGY -->
<div class="sec-banner">
  <h2>Section 1 · Executive Overview, Methodology &amp; myScheme Gap Analysis</h2>
  <p>Why myScheme.gov.in alone is insufficient for exam preparation — and how this database bridges every gap.</p>
</div>

<div class="info-box">
  <h4>myScheme.gov.in Snapshot Audit (Verified Live via Browser)</h4>
  <p style="margin:0;">As of <strong>28 December 2026</strong>, <code>myScheme.gov.in</code> displays <strong>Last Updated On: 18/09/2026 | v-3.1.27</strong> with <strong>5,271 total schemes</strong> (<strong>771 Central</strong>, <strong>4,500+ State/UT</strong>). While invaluable for citizen application forms, it has four critical exam-prep gaps: (1) <strong>No "Recently Added / Updated" sort</strong>, (2) <strong>No structured Launch Date, Status, Outlay, or Implications fields</strong>, (3) <strong>Missing major flagships</strong> such as AB PM-JAY, Unified Pension Scheme (UPS), PM Internship Scheme, Lakhpati Didi, and PM E-DRIVE, and (4) <strong>No post-18 Sep 2026 Cabinet approvals</strong>. This compendium ranks curated schemes into 4 Tiers by a composite <strong>Significance Score (1–100)</strong> weighing budget size, beneficiary reach, statutory force, 2025–26 policy momentum, and recurring exam weightage.</p>
</div>

<h4 style="margin:6px 0 4px;color:#0f2744;font-size:8.6pt;">Union Budget 2026–27 Macroeconomic Anchor</h4>
<div class="macro-grid">
  <div class="m-tile"><span>Total Expenditure</span><strong>$(HtmlEsc $meta.budgetMacro2026_27.totalExpenditure)</strong></div>
  <div class="m-tile"><span>Public CapEx</span><strong>$(HtmlEsc $meta.budgetMacro2026_27.publicCapex)</strong></div>
  <div class="m-tile"><span>Fiscal Deficit Target</span><strong>$(HtmlEsc $meta.budgetMacro2026_27.fiscalDeficit)</strong></div>
  <div class="m-tile"><span>Revenue Deficit</span><strong>$(HtmlEsc $meta.budgetMacro2026_27.revenueDeficit)</strong></div>
  <div class="m-tile"><span>Central Liabilities Target</span><strong>$(HtmlEsc $meta.budgetMacro2026_27.centralDebt)</strong></div>
  <div class="m-tile"><span>16th FC Cycle (2026–31)</span><strong>$(HtmlEsc $meta.budgetMacro2026_27.fc16Cycle)</strong></div>
</div>

<h4 style="margin:6px 0 4px;color:#0f2744;font-size:8.6pt;">All 15 myScheme Categories vs. Exam-Priority Database Coverage</h4>
<table>
  <thead><tr><th>Category</th><th class="c">myScheme Total (All)</th><th class="c">myScheme Central</th><th class="c">Exam DB Curated</th></tr></thead>
  <tbody>$($catRows -join "`n")</tbody>
</table>

<p class="legend"><strong>Tier Key:</strong> <strong>Tier 1 (90–100)</strong> = Must-Master Flagships &amp; Historic Reforms &nbsp;|&nbsp; <strong>Tier 2 (80–89)</strong> = High-Priority Sectoral Pillars &amp; Post-Cutoff Launches &nbsp;|&nbsp; <strong>Tier 3 (73–79)</strong> = Important Schemes &amp; Status Traps &nbsp;|&nbsp; <strong>Tier 4 (&le;72)</strong> = Emerging &amp; Specialized Context.</p>

<!-- SECTION 2: POST-MYSCHEME UPDATE RADAR -->
<div class="page-break"></div>
<div class="sec-banner">
  <h2>Section 2 · Post-myScheme Update Radar (18 Sep 2026 – 28 Dec 2026)</h2>
  <p>Every verified Union Cabinet approval, launch, renaming, and operational guideline after myScheme's 18/09/2026 cutoff.</p>
</div>
<table class="radar-tbl">
  <thead><tr><th style="width:60px;">Date</th><th>Scheme (Acronym &amp; Name)</th><th>Ministry</th><th class="c">Tier</th><th>Total Outlay</th><th>Key Update / Milestone</th></tr></thead>
  <tbody>$($deltaRows -join "`n")</tbody>
</table>

<div class="info-box">
  <h4>Confirmed Missing Flagships on myScheme.gov.in (Inspected Live)</h4>
  <ul style="margin:3px 0 0;padding-left:16px;font-size:7.6pt;">$($missingRows -join "`n")</ul>
</div>

<div class="info-box" style="background:#fdeceb;border-color:#f5c2be;">
  <h4 style="color:#a1261e;">High-Yield 2025–26 Exam Status Traps (Do Not Miss!)</h4>
  <ul style="margin:3px 0 0;padding-left:16px;font-size:7.6pt;">
    <li><strong>VB–G RAM G Act, 2025</strong> formally <em>repealed MGNREGA, 2005</em> — effective <strong>1 July 2026</strong>, raising guarantee from 100 → <strong>125 days/yr</strong> (FY26-27 BE ₹95,692 cr + ₹30,000 cr MGNREGS transition).</li>
    <li><strong>NSAP → PMSSY</strong> renamed <strong>14 Oct 2026</strong> (₹53,428 cr, 2026–31); disability pension threshold cut from <strong>80% → 40%</strong> and 18-yr minimum age removed.</li>
    <li><strong>Atal Bhujal Yojana</strong> pilot <strong>CONCLUDED on 15 October 2025</strong> — no longer open for fresh pilot enrolment.</li>
    <li><strong>GOBARdhan → National Circular Bioenergy Scheme</strong> unified launch <strong>1 Oct 2026</strong> (₹23,731 cr, 10 yrs).</li>
    <li><strong>EPFO Wage Ceiling</strong> hiked from <strong>₹15,000 → ₹25,000/month</strong> (2026); FY 2025–26 EPF interest rate = <strong>8.25%</strong>.</li>
    <li><strong>Jal Jeevan Mission 2.0</strong> extended to <strong>December 2028</strong> (total outlay ₹8.69 lakh cr; Sujalam Bharat stack).</li>
  </ul>
</div>

<!-- SECTION 3: MASTER QUICK-REFERENCE INDEX -->
<div class="page-break"></div>
<div class="sec-banner">
  <h2>Section 3 · Master Quick-Reference Index &amp; Revision Checklist</h2>
  <p>All $($sortedSchemes.Count) curated schemes sorted by Importance Tier &amp; Significance Score. ★ = Post-18 Sep 2026 Update · ◆ = Missing on myScheme.</p>
</div>
<table>
  <thead><tr><th class="c" style="width:24px;">#</th><th>Acronym / Full Name</th><th class="c" style="width:52px;">Tier·Score</th><th>Ministry</th><th>Status</th><th>FY 2026–27 / Total Outlay</th><th class="c" style="width:56px;">Updated</th><th class="c" style="width:26px;">Done</th></tr></thead>
  <tbody>$($indexRows -join "`n")</tbody>
</table>

<!-- SECTION 4: TIER 1 -->
<div class="page-break"></div>
<div class="sec-banner t1">
  <h2>Section 4 · Tier 1 — Critical Flagship Schemes ($($t1.Count) Must-Master Dossiers)</h2>
  <p>Highest budget weight, statutory/structural impact, 2026 policy news, and multi-exam recurrence (Score 90–100).</p>
</div>
$t1Html

<!-- SECTION 5: TIER 2 -->
<div class="page-break"></div>
<div class="sec-banner t2">
  <h2>Section 5 · Tier 2 — High Priority Sectoral Schemes ($($t2.Count) Dossiers)</h2>
  <p>Core sector pillars &amp; major 2026 launches frequently tested in Objective MCQs &amp; Descriptive answers (Score 80–89).</p>
</div>
$t2Html

<!-- SECTION 6: TIER 3 -->
<div class="page-break"></div>
<div class="sec-banner t3">
  <h2>Section 6 · Tier 3 — Important Sectoral Schemes ($($t3.Count) Concise Dossiers)</h2>
  <p>Targeted schemes, extensions, and concluded/pilot references for edge marks (Score 73–79).</p>
</div>
$t3Html

<!-- SECTION 7: TIER 4 -->
<div class="page-break"></div>
<div class="sec-banner t4">
  <h2>Section 7 · Tier 4 — Emerging &amp; Specialized Schemes ($($t4.Count) Concise Dossiers)</h2>
  <p>Supporting umbrella frameworks rounding out syllabus completeness (Score &le;72).</p>
</div>
$t4Html

<!-- SECTION 8: MINISTRY CROSS-INDEX & UPDATE GUIDE -->
<div class="page-break"></div>
<div class="sec-banner">
  <h2>Section 8 · Ministry-Wise Cross-Index &amp; Scalability Guide</h2>
  <p>Quick ministry lookup + exact workflow for adding future schemes and regenerating this PDF.</p>
</div>
<table>
  <thead><tr><th>Nodal Ministry / Department</th><th class="c" style="width:45px;">Count</th><th>Schemes Tracked (with Tier)</th></tr></thead>
  <tbody>$($minRows -join "`n")</tbody>
</table>

<div class="info-box">
  <h4>How to Scale &amp; Update This Database Anytime</h4>
  <p style="margin:0 0 6px;font-size:7.6pt;">All data lives modularly inside <code>Govt_Schemes_Hub/data/modules/*.json</code> (one file per domain cluster). To add newly launched or Union Budget 2027–28 schemes, either:</p>
  <ol style="margin:0 0 6px;padding-left:18px;font-size:7.5pt;">
    <li><strong>Via AI Command + GitHub Pages Auto-Deploy:</strong> Paste the prompt below in any future chat so new schemes are verified, inserted cleanly, validated, rebuilt into both the web app and this PDF, and pushed live to <code>https://mcentity007.github.io/govscheme/</code>.</li>
    <li><strong>Personal Study Backup:</strong> Use <em>Budget &amp; Backup</em> inside the app to export/restore your mastered statuses, bookmarks, stars, and Mains notes (<code>.json</code>).</li>
    <li><strong>Local Rebuild Script:</strong> Run <code>powershell -ExecutionPolicy Bypass -File Govt_Schemes_Hub\tools\build_and_validate.ps1</code> (zero Python or Node required — uses built-in Windows PowerShell + Edge/Chrome headless).</li>
  </ol>
  <div class="code-note">Update Govt_Schemes_Hub in g:\My Drive\ROSNET\Tst_Bench\Govt_Schemes_Hub and push to McEntity007/govscheme: check PIB and official GoI sources for all Central schemes launched, Cabinet-approved, renamed, extended, or discontinued after $($meta.lastUpdated). Update data/modules/ and data/meta.json, run tools/build_and_validate.ps1 to rebuild the app bundle and PDF, and push to GitHub so https://mcentity007.github.io/govscheme/ updates automatically.</div>
</div>

<div class="info-box">
  <h4>Version History</h4>
  <ul style="margin:2px 0 0;padding-left:16px;font-size:7.3pt;">$((@($meta.changeLog) | ForEach-Object { "<li><strong>$(HtmlEsc $_.version) ($(HtmlEsc $_.date)):</strong> $(HtmlEsc $_.summary)</li>" }) -join "`n")</ul>
</div>

</body>
</html>
"@

$htmlPath = Join-Path $PdfDir "print_report.html"
[System.IO.File]::WriteAllText($htmlPath, $html, $Utf8NoBom)
Write-Host "3) Generated pdf/print_report.html" -ForegroundColor Cyan

# 4) Render PDF via Chrome or Edge headless
$browser = $null
foreach ($candidate in @(
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
)) {
  if (Test-Path $candidate) { $browser = $candidate; break }
}

if (-not $browser) {
  Write-Warning "Neither Chrome nor Edge found. Open $htmlPath in a browser and Print -> Save as PDF."
  exit 0
}

$pdfOut = Join-Path $Root "GoI_Schemes_Exam_Compendium_2026.pdf"
$fileUrl = "file:///" + ($htmlPath -replace "\\", "/")
$fileUrl = $fileUrl -replace " ", "%20"

$tmpProfile = Join-Path $env:TEMP "goi_schemes_pdf_chrome_profile"
Write-Host "4) Rendering PDF via $browser ..." -ForegroundColor Cyan
$argList = @(
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--user-data-dir=`"$tmpProfile`"",
  "--run-all-compositor-stages-before-draw",
  "--virtual-time-budget=10000",
  "--print-to-pdf=`"$pdfOut`"",
  "--no-pdf-header-footer",
  "`"$fileUrl`""
)
$proc = Start-Process -FilePath $browser -ArgumentList $argList -Wait -PassThru -NoNewWindow
if (-not (Test-Path $pdfOut) -or (Get-Item $pdfOut).Length -lt 10000) {
  Write-Warning "First attempt with --headless=new did not produce valid PDF; retrying with --headless ..."
  $argList[0] = "--headless"
  Start-Process -FilePath $browser -ArgumentList $argList -Wait -PassThru -NoNewWindow | Out-Null
}

if (Test-Path $pdfOut) {
  $sz = [Math]::Round((Get-Item $pdfOut).Length / 1KB, 1)
  Write-Host "SUCCESS! Built $pdfOut ($sz KB) with $($sortedSchemes.Count) validated schemes." -ForegroundColor Green
} else {
  throw "Failed to generate PDF at $pdfOut"
}
