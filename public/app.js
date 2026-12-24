const state = { grid: null, cells: {}, elements: {}, mode: "table", elementScope: "all", table: "special" };

const TABLES = {
  special: { title: "Table 1 - special themes" },
  general: { title: "Table 2 - general themes" },
};
const BOARD = "https://miro.com/app/board/uXjVNv2ep2s=/";

const SCOPE_META = {
  all: {
    placeholder: "balloons, new, clock, sale…",
    note: "Searches both written text on the popup and visual elements in the image.",
    empty: "Type any word or visual element, such as new, sale, balloons, clock, or tiger.",
  },
  text: {
    placeholder: "new, sale, 2026, free…",
    note: "Searches only written text that appears on the popup (titles, buttons, tags).",
    empty: "Type a word that appears in written text on the popup, such as new, sale, or free.",
  },
  image: {
    placeholder: "balloons, clock, tiger, fireworks…",
    note: "Searches only visual elements in the artwork (objects, characters, colors).",
    empty: "Type a visual element from the image, such as balloon, clock, tiger, or fireworks.",
  },
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function activeThemes() {
  return state.grid.themes.filter((theme) => (theme.table || "special") === state.table);
}

function themesFor(content) {
  const active = activeThemes();
  const ids = content.presentThemeIds;
  if (!ids || ids.length <= 1) return active;
  return active.filter((theme) => ids.includes(theme.id));
}

function fillSelect(select, options, anyLabel) {
  select.innerHTML = `<option value="">${anyLabel}</option>` + options.map((option) =>
    `<option value="${option.id}">${escapeHtml(option.name)}</option>`
  ).join("");
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  $("mode-table").classList.toggle("hidden", mode !== "table");
  $("mode-element").classList.toggle("hidden", mode !== "element");
  $("mode-animal").classList.toggle("hidden", mode !== "animal");
  $("results").innerHTML = "";
  $("resultCount").textContent = "";
}

const lightboxState = { images: [], index: 0, caption: "" };

const THUMB_VER = "v=6";
const thumbUrl = (src) => `${src}${src.includes("?") ? "&" : "?"}${THUMB_VER}`;

function renderResults(items, emptyText) {
  $("resultCount").textContent = items.length ? `${items.length} results` : "";
  if (!items.length) {
    $("results").innerHTML = `<div class="empty">${escapeHtml(emptyText)}</div>`;
    return;
  }
  $("results").innerHTML = items.map((item) => {
    const key = `${item.contentId}|${item.themeId}`;
    const cell = state.cells[key];
    const caption = `${item.content} · ${item.theme}`;
    const images = item.images || (cell ? (cell.images || (cell.image ? [cell.image] : [])) : []);
    const picture = images.length
      ? `<div class="thumbs-wrap"><button type="button" class="thumbs-nav thumbs-prev hidden" aria-label="Scroll left">‹</button><div class="thumbs" data-key="${escapeHtml(key)}" data-caption="${escapeHtml(caption)}">${images.map((src, idx) => `<img class="thumb" src="${escapeHtml(thumbUrl(src))}" alt="${escapeHtml(caption)}" data-index="${idx}" title="Click to enlarge" />`).join("")}</div><button type="button" class="thumbs-nav thumbs-next hidden" aria-label="Scroll right">›</button></div>`
      : `<div class="thumb missing">No picture yet</div>`;
    const action = cell
      ? `<div class="btn-group">
          <a class="open" href="${BOARD}?moveToWidget=${cell.widgetId}" target="_blank" rel="noreferrer">Open Miro</a>
          ${cell.dropboxUrl ? `<a class="open open-dropbox" href="${escapeHtml(cell.dropboxUrl)}" target="_blank" rel="noreferrer">Open Dropbox</a>` : ""}
        </div>`
      : `<span class="pending">This square is not mapped yet</span>`;
    return `
      <article class="card">
        ${picture}
        <div class="card-side">
          <h2>${escapeHtml(caption)}</h2>
          <div class="card-actions">
            <span class="tag">${escapeHtml(item.category)}</span>
            ${action}
          </div>
        </div>
      </article>`;
  }).join("");
  initThumbNavs();
}

function updateThumbNav(wrap) {
  const strip = wrap.querySelector(".thumbs");
  const prev = wrap.querySelector(".thumbs-prev");
  const next = wrap.querySelector(".thumbs-next");
  if (!strip || !prev || !next) return;
  const overflows = strip.scrollWidth > strip.clientWidth + 2;
  prev.classList.toggle("hidden", !overflows || strip.scrollLeft <= 2);
  next.classList.toggle("hidden", !overflows || strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2);
}

function initThumbNavs() {
  document.querySelectorAll("#results .thumbs-wrap").forEach((wrap) => {
    const strip = wrap.querySelector(".thumbs");
    if (!strip) return;
    strip.addEventListener("scroll", () => updateThumbNav(wrap), { passive: true });
    updateThumbNav(wrap);
  });
}

function updateLightboxView() {
  const { images, index, caption } = lightboxState;
  $("lightboxImg").src = images[index];
  $("lightboxImg").alt = caption;
  const counter = images.length > 1 ? ` (${index + 1} / ${images.length})` : "";
  $("lightboxCaption").textContent = `${caption}${counter}`;
  $("lightboxPrev").classList.toggle("hidden", images.length <= 1);
  $("lightboxNext").classList.toggle("hidden", images.length <= 1);
}

function openLightbox(images, index, caption) {
  lightboxState.images = images;
  lightboxState.index = index;
  lightboxState.caption = caption;
  updateLightboxView();
  $("lightbox").classList.remove("hidden");
}

function stepLightbox(delta) {
  if (lightboxState.images.length <= 1) return;
  lightboxState.index = (lightboxState.index + delta + lightboxState.images.length) % lightboxState.images.length;
  updateLightboxView();
}

function closeLightbox() {
  $("lightbox").classList.add("hidden");
  $("lightboxImg").src = "";
  lightboxState.images = [];
}

function searchTable() {
  const themeId = $("themeSelect").value;
  const contentId = $("contentSelect").value;
  if (!themeId && !contentId) {
    renderResults([], "Choose a theme, a content type, or both.");
    return;
  }
  const contents = contentId
    ? state.grid.contents.filter((item) => item.id === contentId)
    : state.grid.contents;
  const results = [];
  contents.forEach((content) => {
    const themes = themesFor(content).filter((theme) => !themeId || theme.id === themeId);
    themes.forEach((theme) => {
      results.push({
        category: content.category,
        content: content.name,
        theme: theme.name,
        contentId: content.id,
        themeId: theme.id,
      });
    });
  });
  renderResults(results, "Nothing in the table matches that theme and content type.");
}

function stemCandidates(word) {
  const w = word.toLowerCase().trim().replace(/^['’]+|['’]+$/g, "");
  const candidates = new Set([w]);
  if (w.endsWith("'s") || w.endsWith("’s")) {
    candidates.add(w.slice(0, -2));
  }
  if (w.length > 4 && w.endsWith("ies")) {
    candidates.add(w.slice(0, -3) + "y"); // cherries -> cherry
    candidates.add(w.slice(0, -1));       // cookies -> cookie
  }
  if (w.length > 3 && w.endsWith("es")) {
    candidates.add(w.slice(0, -2));       // boxes -> box
    candidates.add(w.slice(0, -1));       // cookies -> cookie, games -> game
  }
  if (w.length > 2 && w.endsWith("s")) {
    candidates.add(w.slice(0, -1));       // coins -> coin, balloons -> balloon
  }
  candidates.add(w + "s");
  candidates.add(w + "es");
  return candidates;
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/['’]s\b/g, "s")
    .split(/[^a-z0-9+%]+/i)
    .filter(Boolean);
}

const SYNONYM_MAP = {
  // Canonical Animals & Coins Character Taxonomy
  bear: ["harry"],
  harry: ["bear"],

  deer: ["donna", "fawn"],
  donna: ["deer", "fawn"],

  fox: ["roger"],
  roger: ["fox"],

  pig: ["kevin", "piglet"],
  kevin: ["pig", "piglet"],

  bull: ["edward", "ox"],
  ox: ["edward", "bull"],
  edward: ["bull", "ox"],

  turkey: ["christy"],
  fowl: ["christy", "turkey"],
  christy: ["turkey", "fowl"],

  gorilla: ["taylor", "ape"],
  taylor: ["gorilla", "ape"],

  hippo: ["gina", "hippopotamus"],
  gina: ["hippo", "hippopotamus"],

  horse: ["elvis", "pony", "colt", "stallion"],
  pony: ["elvis", "horse"],
  elvis: ["horse", "pony", "colt", "stallion"],

  crocodile: ["seth", "alligator", "croc"],
  alligator: ["seth", "crocodile", "croc"],
  seth: ["crocodile", "alligator", "croc"],

  rabbit: ["danny", "bunny", "hare"],
  bunny: ["danny", "rabbit", "hare"],
  danny: ["rabbit", "bunny", "hare"],

  elephant: ["phil"],
  phil: ["elephant"],

  giraffe: ["sarah"],
  sarah: ["giraffe"],

  lion: ["leon"],
  leon: ["lion"],

  lemur: ["rob", "raccoon"],
  raccoon: ["rob", "lemur"],
  rob: ["lemur", "raccoon"],

  moose: ["ruddy"],
  ruddy: ["moose"],

  tiger: ["timmy"],
  timmy: ["tiger"],

  toucan: ["tucan", "parrot"],
  parrot: ["tucan", "toucan"],
  tucan: ["toucan", "parrot"],

  beaver: ["woody"],
  woody: ["beaver"],

  squirrel: ["sandy"],
  sandy: ["squirrel"],

  hamster: ["oliver", "guinea pig", "gopher"],
  oliver: ["hamster", "guinea pig", "gopher"],

  owl: ["sammy"],
  sammy: ["owl"],

  cookie: ["cookies", "biscuit", "biscuits"],
  cookies: ["cookie", "biscuit", "biscuits"],
};

function scoreMatch(textPart, tagsPart, descPart, terms) {
  let score = 0;
  const textWords = tokenize(textPart);
  const tagsWords = tokenize(tagsPart);
  const descWords = tokenize(descPart);

  for (const term of terms) {
    if (termMatchesHaystack(term, textWords)) {
      score += 10; // Exact on-screen text match
    }
    if (termMatchesHaystack(term, tagsWords)) {
      score += 5; // Categorical visual tag match
    }
    if (termMatchesHaystack(term, descWords)) {
      score += 1; // General description context match
    }
  }
  return score;
}

function termMatchesHaystack(term, words) {
  const termStems = stemCandidates(term);
  const synonyms = SYNONYM_MAP[term.toLowerCase()] || [];
  for (const syn of synonyms) {
    for (const s of stemCandidates(syn)) {
      termStems.add(s);
    }
  }

  for (const word of words) {
    if (word === term) return true;
    const wordStems = stemCandidates(word);
    for (const s of termStems) {
      if (wordStems.has(s)) return true;
    }
    // Substring matching: only for longer words (>=5 chars) and only if prefix match (starts with)
    // to prevent false positives like 'phil' inside 'uphill'
    if (term.length >= 5 && word.startsWith(term)) return true;
    if (word.length >= 5 && term.startsWith(word)) return true;
  }
  return false;
}

function setElementScope(scope) {
  if (!SCOPE_META[scope]) return;
  state.elementScope = scope;
  document.querySelectorAll(".scope-pill").forEach((button) => {
    button.classList.toggle("active", button.dataset.scope === scope);
  });
  const cfg = SCOPE_META[scope];
  $("elementInput").placeholder = cfg.placeholder;
  $("elementScopeNote").textContent = cfg.note;
  if ($("elementInput").value.trim()) {
    searchElement();
  }
}

function imageMatchesQuery(src, terms, scope = "all") {
  const meta = state.elements[src];
  if (!meta) return { matches: false, score: 0 };
  const textPart = Array.isArray(meta.text) ? meta.text.join(" ") : (meta.text || "");
  const tagsPart = (meta.tags || []).join(" ");
  const descPart = meta.description || "";

  let haystack = "";
  if (scope === "text") {
    haystack = textPart.toLowerCase();
  } else if (scope === "image") {
    haystack = tagsPart.toLowerCase();
  } else {
    haystack = `${textPart} ${tagsPart} ${descPart}`.toLowerCase();
  }
  const words = tokenize(haystack);
  const matches = terms.every((term) => termMatchesHaystack(term, words));
  const score = matches ? scoreMatch(textPart, tagsPart, descPart, terms) : 0;
  return { matches, score };
}

function searchElement() {
  const raw = $("elementInput").value.trim();
  const scope = state.elementScope;
  if (!raw) {
    renderResults([], SCOPE_META[scope].empty);
    return;
  }
  const contentId = $("elementContentSelect").value;
  const terms = tokenize(raw);
  if (!terms.length) {
    renderResults([], SCOPE_META[scope].empty);
    return;
  }
  const contentMap = Object.fromEntries(state.grid.contents.map((c) => [c.id, c]));
  const themeMap = Object.fromEntries(state.grid.themes.map((t) => [t.id, t]));
  const results = [];

  Object.entries(state.cells).forEach(([key, cell]) => {
    const [cid, tid] = key.split("|");
    if (contentId && cid !== contentId) return;
    const allImages = cell.images || (cell.image ? [cell.image] : []);

    let cellMaxScore = 0;
    const matched = [];
    allImages.forEach((src) => {
      const { matches, score } = imageMatchesQuery(src, terms, scope);
      if (matches) {
        matched.push(src);
        if (score > cellMaxScore) cellMaxScore = score;
      }
    });

    if (!matched.length) return;
    const content = contentMap[cid];
    const theme = themeMap[tid];
    if (!content || !theme || (theme.table || "special") !== state.table) return;
    results.push({
      category: content.category,
      content: content.name,
      theme: theme.name,
      contentId: cid,
      themeId: tid,
      images: matched,
      score: cellMaxScore,
    });
  });

  results.sort((a, b) => b.score - a.score);
  const scopeLabel = scope === "text" ? "written text" : scope === "image" ? "visual elements" : "text or image";
  renderResults(results, `No scanned popups match "${raw}" in ${scopeLabel} yet.`);
}

const ANIMAL_CATALOG = [
  { id: "harry", name: "Harry", emoji: "🐻", terms: ["harry", "bear"] },
  { id: "donna", name: "Donna", emoji: "🦌", terms: ["donna", "deer", "fawn"] },
  { id: "roger", name: "Roger", emoji: "🦊", terms: ["roger", "fox"] },
  { id: "kevin", name: "Kevin", emoji: "🐷", terms: ["kevin", "pig", "piglet"] },
  { id: "edward", name: "Edward", emoji: "🐂", terms: ["edward", "bull", "ox"] },
  { id: "christy", name: "Christy", emoji: "🦃", terms: ["christy", "turkey", "fowl"] },
  { id: "taylor", name: "Taylor", emoji: "🦍", terms: ["taylor", "gorilla", "ape"] },
  { id: "gina", name: "Gina", emoji: "🦛", terms: ["gina", "hippo", "hippopotamus"] },
  { id: "elvis", name: "Elvis", emoji: "🐴", terms: ["elvis", "horse", "pony", "colt", "stallion"] },
  { id: "seth", name: "Seth", emoji: "🐊", terms: ["seth", "crocodile", "alligator", "croc"] },
  { id: "danny", name: "Danny", emoji: "🐰", terms: ["danny", "rabbit", "bunny", "hare"] },
  { id: "phil", name: "Phil", emoji: "🐘", terms: ["phil", "elephant"] },
  { id: "sarah", name: "Sarah", emoji: "🦒", terms: ["sarah", "giraffe"] },
  { id: "leon", name: "Leon", emoji: "🦁", terms: ["leon", "lion"] },
  { id: "rob", name: "Rob", emoji: "🦝", terms: ["rob", "lemur", "raccoon"] },
  { id: "ruddy", name: "Ruddy", emoji: "🦌", terms: ["ruddy", "moose"] },
  { id: "timmy", name: "Timmy", emoji: "🐯", terms: ["timmy", "tiger"] },
  { id: "tucan", name: "Tucan", emoji: "🦜", terms: ["tucan", "toucan", "parrot"] },
  { id: "woody", name: "Woody", emoji: "🦫", terms: ["woody", "beaver"] },
  { id: "sandy", name: "Sandy", emoji: "🐿️", terms: ["sandy", "squirrel"] },
  { id: "oliver", name: "Oliver", emoji: "🐹", terms: ["oliver", "hamster", "guinea pig", "gopher"] },
  { id: "sammy", name: "Sammy", emoji: "🦉", terms: ["sammy", "owl"] },
];

function initAnimalChips() {
  const container = $("animalChips");
  if (!container) return;
  container.innerHTML = ANIMAL_CATALOG.map((a) => `
    <button class="animal-chip" type="button" data-animal="${escapeHtml(a.id)}">
      <span>${a.emoji}</span>
      <span>${escapeHtml(a.name)}</span>
    </button>
  `).join("");

  container.addEventListener("click", (e) => {
    const chip = e.target.closest(".animal-chip");
    if (!chip) return;
    const animalId = chip.dataset.animal;
    const isAlreadyActive = chip.classList.contains("active");

    container.querySelectorAll(".animal-chip").forEach((c) => c.classList.remove("active"));
    if (!isAlreadyActive) {
      chip.classList.add("active");
      if ($("animalSelect")) $("animalSelect").value = animalId;
    } else {
      if ($("animalSelect")) $("animalSelect").value = "";
    }
    searchAnimal();
  });
}

function searchAnimal() {
  const select = $("animalSelect");
  const animalId = select ? select.value : "";

  // Update chip active state to match select
  const chips = document.querySelectorAll(".animal-chip");
  chips.forEach((c) => c.classList.toggle("active", c.dataset.animal === animalId));

  if (!animalId) {
    renderResults([], "Select a game animal to see all related popups.");
    return;
  }

  const animalDef = ANIMAL_CATALOG.find((a) => a.id === animalId);
  const terms = animalDef ? animalDef.terms : [animalId];

  const contentMap = Object.fromEntries(state.grid.contents.map((c) => [c.id, c]));
  const themeMap = Object.fromEntries(state.grid.themes.map((t) => [t.id, t]));
  const results = [];

  Object.entries(state.cells).forEach(([key, cell]) => {
    const [cid, tid] = key.split("|");
    const allImages = cell.images || (cell.image ? [cell.image] : []);

    let cellMaxScore = 0;
    const matched = [];
    allImages.forEach((src) => {
      const meta = state.elements[src];
      if (!meta) return;
      const textPart = Array.isArray(meta.text) ? meta.text.join(" ") : (meta.text || "");
      const tagsPart = (meta.tags || []).join(" ");
      const descPart = meta.description || "";
      const haystack = `${textPart} ${tagsPart} ${descPart}`.toLowerCase();
      const words = tokenize(haystack);

      // Matches if ANY of the character's distinct terms match
      const hasMatch = terms.some((term) => termMatchesHaystack(term, words));
      if (hasMatch) {
        matched.push(src);
        const score = scoreMatch(textPart, tagsPart, descPart, terms);
        if (score > cellMaxScore) cellMaxScore = score;
      }
    });

    if (!matched.length) return;
    const content = contentMap[cid];
    const theme = themeMap[tid];
    if (!content || !theme || (theme.table || "special") !== state.table) return;

    results.push({
      category: content.category,
      content: content.name,
      theme: theme.name,
      contentId: cid,
      themeId: tid,
      images: matched,
      score: cellMaxScore,
    });
  });

  results.sort((a, b) => b.score - a.score);
  const animalName = animalDef ? `${animalDef.emoji} ${animalDef.name}` : animalId;
  renderResults(results, `No popups featuring ${animalName} found in this table.`);
}

function refillThemeSelect() {
  const current = $("themeSelect").value;
  fillSelect($("themeSelect"), activeThemes(), "Any theme");
  if (activeThemes().some((theme) => theme.id === current)) $("themeSelect").value = current;
}

function applyTable(table) {
  state.table = table === "general" ? "general" : "special";
  document.documentElement.dataset.table = state.table;
  $("tableTitle").textContent = TABLES[state.table].title;
  $("tableSwitch").setAttribute("aria-checked", state.table === "general" ? "true" : "false");
  const tableMeta = (state.grid.tables || []).find((item) => item.id === state.table);
  if (tableMeta && tableMeta.boardUrl) $("boardLink").href = tableMeta.boardUrl;
  refillThemeSelect();
  $("results").innerHTML = "";
  $("resultCount").textContent = "";
  try { localStorage.setItem("hint-table", state.table); } catch (_) {}
}

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  $("themeToggle").textContent = next === "light" ? "Dark" : "Light";
  try { localStorage.setItem("hint-theme", next); } catch (_) {}
}

async function init() {
  try {
    let savedTheme = "dark";
    try { savedTheme = localStorage.getItem("hint-theme") || "dark"; } catch (_) {}
    applyTheme(savedTheme);
    $("themeToggle").addEventListener("click", () => {
      const current = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      applyTheme(current === "light" ? "dark" : "light");
    });

    const [gridResponse, cellsResponse, elementsResponse] = await Promise.all([
      fetch("/api/grid"),
      fetch("/cells.json"),
      fetch("/elements.json"),
    ]);
    state.grid = await gridResponse.json();
    state.cells = await cellsResponse.json();
    state.elements = await elementsResponse.json();
    if (state.grid?.source?.boardUrl) $("boardLink").href = state.grid.source.boardUrl;

    fillSelect($("themeSelect"), activeThemes(), "Any theme");
    fillSelect($("contentSelect"), state.grid.contents || [], "Any content type");
    fillSelect($("elementContentSelect"), state.grid.contents || [], "All content types");
    if ($("animalContentSelect")) fillSelect($("animalContentSelect"), state.grid.contents || [], "All content types");

    initAnimalChips();
    if ($("animalSearchBtn")) $("animalSearchBtn").addEventListener("click", searchAnimal);
    if ($("animalSelect")) $("animalSelect").addEventListener("change", searchAnimal);

    let savedTable = "special";
    try { savedTable = localStorage.getItem("hint-table") || "special"; } catch (_) {}
    applyTable(savedTable);

    $("tableSwitch").addEventListener("click", () => {
      applyTable(state.table === "special" ? "general" : "special");
    });

    document.querySelectorAll(".mode").forEach((button) => {
      button.addEventListener("click", () => setMode(button.dataset.mode));
    });
    document.querySelectorAll(".scope-pill").forEach((button) => {
      button.addEventListener("click", () => setElementScope(button.dataset.scope));
    });
    $("tableSearchBtn").addEventListener("click", searchTable);
    $("elementSearchBtn").addEventListener("click", searchElement);
    $("elementInput").addEventListener("keydown", (event) => {
      if (event.key === "Enter") searchElement();
    });
    $("results").addEventListener("click", (event) => {
      const nav = event.target.closest("button.thumbs-nav");
      if (nav) {
        const wrap = nav.closest(".thumbs-wrap");
        const strip = wrap && wrap.querySelector(".thumbs");
        if (strip) {
          const delta = nav.classList.contains("thumbs-next") ? 300 : -300;
          strip.scrollBy({ left: delta, behavior: "smooth" });
        }
        return;
      }
      const img = event.target.closest("img.thumb");
      if (!img) return;
      const strip = img.closest(".thumbs");
      const images = strip
        ? Array.from(strip.querySelectorAll("img.thumb")).map((el) => el.getAttribute("src"))
        : [img.getAttribute("src")];
      const index = Number(img.dataset.index || 0);
      const caption = strip ? strip.dataset.caption : "";
      openLightbox(images, index, caption);
    });
    window.addEventListener("resize", () => {
      document.querySelectorAll("#results .thumbs-wrap").forEach(updateThumbNav);
    });
    $("lightboxClose").addEventListener("click", closeLightbox);
    $("lightboxBackdrop").addEventListener("click", closeLightbox);
    $("lightboxPrev").addEventListener("click", () => stepLightbox(-1));
    $("lightboxNext").addEventListener("click", () => stepLightbox(1));
    document.addEventListener("keydown", (event) => {
      if ($("lightbox").classList.contains("hidden")) return;
      if (event.key === "Escape") closeLightbox();
      if (event.key === "ArrowLeft") stepLightbox(-1);
      if (event.key === "ArrowRight") stepLightbox(1);
    });

    const scrollBtn = $("scrollToTop");
    function checkScroll() {
      if (!scrollBtn) return;
      const activePanel = state.mode === "element" ? $("mode-element") : $("mode-table");
      const threshold = activePanel ? activePanel.getBoundingClientRect().bottom + window.scrollY : 220;
      const isPast = window.scrollY > threshold;
      scrollBtn.classList.toggle("hidden", !isPast);
    }
    window.addEventListener("scroll", checkScroll, { passive: true });
    scrollBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    initSuggestions();
  } catch (err) {
    console.error("Init failed:", err);
  }
}

/* =========================================================================
   SUGGESTIONS & TEAM DISCUSSION FEATURE
   ========================================================================= */

const suggestionsState = {
  items: [],
  filter: "all",
  expandedId: null,
  seenIds: new Set(),
};

function loadSeenSuggestions() {
  try {
    const raw = localStorage.getItem("hint-seen-suggestions");
    if (raw) {
      suggestionsState.seenIds = new Set(JSON.parse(raw));
    }
  } catch (_) {}
}

function saveSeenSuggestions() {
  try {
    localStorage.setItem("hint-seen-suggestions", JSON.stringify(Array.from(suggestionsState.seenIds)));
  } catch (_) {}
}

function updateRdnBadge() {
  const badge = $("suggestionsBadge");
  if (!badge) return;
  const hasUnseen = suggestionsState.items.some((item) => !suggestionsState.seenIds.has(item.id));
  badge.classList.toggle("hidden", !hasUnseen);
}

function markAllAsSeen() {
  suggestionsState.items.forEach((item) => suggestionsState.seenIds.add(item.id));
  saveSeenSuggestions();
  updateRdnBadge();
}

async function fetchSuggestions() {
  try {
    const res = await fetch("/api/suggestions");
    if (res.ok) {
      suggestionsState.items = await res.json();
      updateRdnBadge();
      renderSuggestionsList();
    }
  } catch (e) {
    console.error("Failed to load suggestions:", e);
  }
}

function renderSuggestionsList() {
  const list = $("suggestionsList");
  if (!list) return;

  // Update counter pills
  const total = suggestionsState.items.length;
  const countNew = suggestionsState.items.filter((i) => i.status === "new").length;
  const countProg = suggestionsState.items.filter((i) => i.status === "in_progress").length;
  const countDone = suggestionsState.items.filter((i) => i.status === "done").length;

  if ($("countAll")) $("countAll").textContent = total;
  if ($("countNew")) $("countNew").textContent = countNew;
  if ($("countProgress")) $("countProgress").textContent = countProg;
  if ($("countDone")) $("countDone").textContent = countDone;

  const filtered = suggestionsState.items.filter((item) => {
    if (suggestionsState.filter === "all") return true;
    return item.status === suggestionsState.filter;
  });

  if (!filtered.length) {
    list.innerHTML = `<div class="empty">No suggestions found in this category. Be the first to add one!</div>`;
    return;
  }

  const statusLabels = {
    new: "New",
    in_progress: "In Progress",
    done: "Done",
  };

  list.innerHTML = filtered.map((item) => {
    const isExpanded = suggestionsState.expandedId === item.id;
    const comments = item.comments || [];
    const dateFormatted = item.createdAt ? new Date(item.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

    let discussionHtml = "";
    if (isExpanded) {
      const commentsHtml = comments.length
        ? comments.map((c) => {
            const cDate = c.createdAt ? new Date(c.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
            return `
              <div class="comment-item">
                <div class="comment-head">
                  <span class="comment-author">${escapeHtml(c.author || "Team member")}</span>
                  <span>${escapeHtml(cDate)}</span>
                </div>
                <p class="comment-text">${escapeHtml(c.text)}</p>
              </div>`;
          }).join("")
        : `<p class="source-note" style="margin: 4px 0;">No comments yet. Start the team discussion below.</p>`;

      discussionHtml = `
        <div class="sugg-discussion" onclick="event.stopPropagation()">
          <div class="sugg-status-toolbar">
            <div class="toolbar-status-group">
              <span class="status-label">Update Status:</span>
              <select class="status-select" data-id="${escapeHtml(item.id)}" onchange="window.handleStatusChange(event, '${escapeHtml(item.id)}')">
                <option value="new" ${item.status === "new" ? "selected" : ""}>New</option>
                <option value="in_progress" ${item.status === "in_progress" ? "selected" : ""}>In Progress</option>
                <option value="done" ${item.status === "done" ? "selected" : ""}>Done</option>
              </select>
            </div>
            <button class="btn-delete-sugg" type="button" title="Delete suggestion" onclick="window.handleDeleteSuggestion(event, '${escapeHtml(item.id)}')">Delete Suggestion</button>
          </div>

          <div class="comments-thread">
            ${commentsHtml}
          </div>

          <form class="comment-input-box" onsubmit="window.handleCommentSubmit(event, '${escapeHtml(item.id)}')">
            <input class="text-input comment-author-input" type="text" placeholder="Your name" style="max-width: 140px;" required />
            <input class="text-input comment-text-input" type="text" placeholder="Add a comment or feedback…" style="flex: 1;" required />
            <button class="btn btn-primary btn-sm" type="submit">Reply</button>
          </form>
        </div>`;
    }

    const expandHint = isExpanded ? "Collapse discussion ▲" : `View comments (${comments.length}) & reply ▼`;

    return `
      <article class="sugg-item ${isExpanded ? "expanded" : ""}" data-id="${escapeHtml(item.id)}">
        <div class="sugg-header">
          <div class="sugg-title-box">
            <div class="sugg-title-row">
              <h4 class="sugg-title">${escapeHtml(item.title)}</h4>
            </div>
            <div class="sugg-meta">
              <span>By <strong>${escapeHtml(item.author || "Team member")}</strong></span>
              <span>•</span>
              <span>${escapeHtml(dateFormatted)}</span>
              <span>•</span>
              <span class="sugg-comment-count">${escapeHtml(expandHint)}</span>
            </div>
          </div>
          <span class="sugg-status-badge ${escapeHtml(item.status)}">${escapeHtml(statusLabels[item.status] || item.status)}</span>
        </div>
        ${item.description ? `<p class="sugg-desc">${escapeHtml(item.description)}</p>` : ""}
        ${discussionHtml}
      </article>`;
  }).join("");
}

window.handleDeleteSuggestion = async function(event, id) {
  event.stopPropagation();
  if (!confirm("Are you sure you want to delete this suggestion?")) return;
  try {
    const res = await fetch("/api/suggestions/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suggestionId: id }),
    });
    if (res.ok) {
      suggestionsState.items = suggestionsState.items.filter((i) => i.id !== id);
      if (suggestionsState.expandedId === id) suggestionsState.expandedId = null;
      renderSuggestionsList();
    }
  } catch (err) {
    console.error("Failed to delete suggestion:", err);
  }
};

window.handleStatusChange = async function(event, id) {
  const nextStatus = event.target.value;
  try {
    const res = await fetch("/api/suggestions/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suggestionId: id, status: nextStatus }),
    });
    if (res.ok) {
      const updated = await res.json();
      const idx = suggestionsState.items.findIndex((i) => i.id === id);
      if (idx !== -1) suggestionsState.items[idx] = updated;
      renderSuggestionsList();
    }
  } catch (err) {
    console.error("Failed to update status:", err);
  }
};

window.handleCommentSubmit = async function(event, id) {
  event.preventDefault();
  const form = event.target;
  const authorInput = form.querySelector(".comment-author-input");
  const textInput = form.querySelector(".comment-text-input");
  const author = authorInput.value.trim();
  const text = textInput.value.trim();
  if (!author || !text) return;

  try {
    const res = await fetch("/api/suggestions/comment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suggestionId: id, author, text }),
    });
    if (res.ok) {
      const updated = await res.json();
      const idx = suggestionsState.items.findIndex((i) => i.id === id);
      if (idx !== -1) suggestionsState.items[idx] = updated;
      // save author name
      try { localStorage.setItem("hint-user-name", author); } catch (_) {}
      renderSuggestionsList();
    }
  } catch (err) {
    console.error("Failed to add comment:", err);
  }
};

function initSuggestions() {
  loadSeenSuggestions();
  fetchSuggestions();

  // Poll for new suggestions every 30 seconds
  setInterval(fetchSuggestions, 30000);

  const btn = $("suggestionsBtn");
  const modal = $("suggestionsModal");
  const closeBtn = $("suggestionsClose");
  const backdrop = $("suggestionsBackdrop");
  const toggleCompose = $("toggleComposeBtn");
  const composeForm = $("composeForm");
  const cancelCompose = $("cancelComposeBtn");

  function openModal() {
    modal.classList.remove("hidden");
    markAllAsSeen();
    renderSuggestionsList();
    // Pre-fill author if saved
    try {
      const savedName = localStorage.getItem("hint-user-name");
      if (savedName && $("suggAuthorInput")) $("suggAuthorInput").value = savedName;
    } catch (_) {}
  }

  function closeModal() {
    modal.classList.add("hidden");
    if (composeForm) composeForm.classList.add("hidden");
  }

  if (btn) btn.addEventListener("click", openModal);
  if (closeBtn) closeBtn.addEventListener("click", closeModal);
  if (backdrop) backdrop.addEventListener("click", closeModal);

  // Quick report button from Lightbox image viewer
  const reportBtn = $("lightboxReportBtn");
  if (reportBtn) {
    reportBtn.addEventListener("click", () => {
      const caption = lightboxState.caption || "Popup Image";
      const currentSrc = lightboxState.images[lightboxState.index] || "";
      closeLightbox();
      openModal();
      if (toggleCompose && composeForm) {
        composeForm.classList.remove("hidden");
        $("suggTitleInput").value = `Tag correction: ${caption}`;
        $("suggDescInput").value = `Image: ${currentSrc}\nRequested correction:\n- Suggested tags / character name:\n- Incorrect tags to remove:`;
        $("suggDescInput").focus();
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (!modal.classList.contains("hidden") && e.key === "Escape") {
      closeModal();
    }
  });

  if (toggleCompose && composeForm) {
    toggleCompose.addEventListener("click", () => {
      composeForm.classList.toggle("hidden");
      if (!composeForm.classList.contains("hidden")) {
        $("suggTitleInput").focus();
      }
    });
  }

  if (cancelCompose && composeForm) {
    cancelCompose.addEventListener("click", () => {
      composeForm.classList.add("hidden");
    });
  }

  if (composeForm) {
    composeForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const author = $("suggAuthorInput").value.trim();
      const title = $("suggTitleInput").value.trim();
      const description = $("suggDescInput").value.trim();
      if (!title || !author) return;

      try {
        const res = await fetch("/api/suggestions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, description, author, status: "new" }),
        });
        if (res.ok) {
          const newItem = await res.json();
          suggestionsState.items.unshift(newItem);
          suggestionsState.seenIds.add(newItem.id);
          saveSeenSuggestions();
          suggestionsState.expandedId = newItem.id;
          try { localStorage.setItem("hint-user-name", author); } catch (_) {}
          composeForm.reset();
          composeForm.classList.add("hidden");
          renderSuggestionsList();
        }
      } catch (err) {
        console.error("Failed to post suggestion:", err);
      }
    });
  }

  // Filter tab buttons
  document.querySelectorAll(".filter-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".filter-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      suggestionsState.filter = tab.dataset.filter || "all";
      renderSuggestionsList();
    });
  });

  // Suggestion item click to toggle expand/collapse discussion
  const list = $("suggestionsList");
  if (list) {
    list.addEventListener("click", (e) => {
      const item = e.target.closest(".sugg-item");
      if (!item) return;
      const id = item.dataset.id;
      suggestionsState.expandedId = suggestionsState.expandedId === id ? null : id;
      renderSuggestionsList();

      // Pre-fill comment author if expanding
      if (suggestionsState.expandedId === id) {
        setTimeout(() => {
          try {
            const savedName = localStorage.getItem("hint-user-name");
            const authorInput = item.querySelector(".comment-author-input");
            if (savedName && authorInput) authorInput.value = savedName;
          } catch (_) {}
        }, 50);
      }
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

