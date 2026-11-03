/* ==================================================================
   Directory page logic - shared by index.html (scholars) and
   alumni.html. Each page sets window.DIRECTORY before loading this.
   ================================================================== */
(function () {
  "use strict";

  const cfg = window.DIRECTORY;
  const $ = (sel, root = document) => root.querySelector(sel);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^(https?:\/\/|#)/i.test(String(u || "").trim()) ? String(u).trim() : "");
  // Image paths: web links or plain relative paths like images/events/x/01.jpg.
  const imgUrl = (u) => { const v = String(u || "").trim(); return /^(https?:\/\/|[\w-][\w./-]*$)/i.test(v) ? v : ""; };
  const initials = (name) => {
    const parts = String(name).replace(/^(dr|mr|ms|mrs)\.?\s+/i, "").split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  };
  const byName = (a, b) => a.s.name.localeCompare(b.s.name, undefined, { sensitivity: "base" }) || a.i - b.i;
  // Entries without a real year (e.g. "YYYY") always go last.
  const byYear = (dir) => (a, b) => {
    const x = a.s.year == null ? null : a.s.year * 400 + a.s.month * 32 + a.s.day;
    const y = b.s.year == null ? null : b.s.year * 400 + b.s.month * 32 + b.s.day;
    if (x === y) return byName(a, b);
    if (x == null) return 1;
    if (y == null) return -1;
    return dir * (x - y) || byName(a, b);
  };

  /* ---------- Normalise data ---------- */
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const NONE = cfg.group.none;
  const ITEMS = (cfg.items || []).map((raw) => {
    const s = { ...raw };
    s.group = String(s[cfg.group.key] || "").trim() || NONE;
    s.yearLabel = String(s[cfg.year.key] ?? "").trim();
    // Accepts "2024", "Jul 2024" or "6 Oct 2026" (day and month are used for ordering).
    const when = s.yearLabel.match(/^(?:(\d{1,2})\s+)?(?:([A-Za-z]{3})[a-z]*\.?\s+)?(\d{4})$/);
    s.year = when ? Number(when[3]) : null;
    s.month = when && when[2] ? Math.max(0, MONTHS.indexOf(when[2].toLowerCase())) : 0;
    s.day = when && when[1] ? Number(when[1]) : 0;
    if (cfg.kind === "event") {
      // Map event fields onto the shared ones used by search and sorting.
      s.name = s.title || "";
      s.supervisors = [];
      s.people = [].concat(s.people || []).filter(Boolean);
      s.links = [].concat(s.links || []).filter((l) => l && l.url);
      // Card slideshow: the chosen photo numbers (default: first three), as { thumb, full } URLs.
      const photos = [].concat(s.photos || []).map((p) => imgUrl(typeof p === "string" ? p : p && p.src)).filter(Boolean);
      const picks = [].concat(s.highlights || []).map((n) => photos[Number(n) - 1]).filter(Boolean);
      s.highlights = s.id ? (picks.length ? picks : photos.slice(0, 3)).map((full) => ({ full, thumb: full.replace(/([^/]+)$/, "thumbs/$1") })) : [];
      // Cards without a detail page can still have slides (already card-sized) that link elsewhere.
      s.slidesLink = safeUrl(s.slidesLink);
      if (!s.id && s.slidesLink) s.highlights = [].concat(s.slides || []).map(imgUrl).filter(Boolean).map((u) => ({ full: u, thumb: u }));
    } else {
      s.supervisors = (Array.isArray(s.supervisors) ? s.supervisors : [s.supervisors]).filter(Boolean);
      // Scholars and alumni: "MS" → "MS by Research"; any other text is shown as-is (e.g. "Working Professional"); default "PhD".
      const prog = String(s.program || "").trim();
      s.programLabel = /^ms\b/i.test(prog) ? "MS by Research" : prog || "PhD";
      s.progKey = /working/i.test(prog) ? "Working Professional" : /^ms\b/i.test(prog) ? "MS by Research" : "PhD";
    }
    return s;
  });

  const GROUPS = [...new Set(ITEMS.map((s) => s.group))]
    .sort((a, b) => (a === NONE) - (b === NONE) || a.localeCompare(b));
  const HUE = new Map(GROUPS.filter((g) => g !== NONE).map((g, i) => [g, `var(--a${(i % 8) + 1})`]));
  HUE.set(NONE, "var(--muted)");
  const YEARS = [...new Set(ITEMS.map((s) => s.year).filter(Boolean))].sort((a, b) => b - a);

  const SORTERS = { "year-desc": byYear(-1), "year-asc": byYear(1), "name-asc": byName, "name-desc": (a, b) => -byName(a, b) };
  const DEFAULT_SORT = SORTERS[cfg.defaultSort] ? cfg.defaultSort : YEARS.length ? "year-desc" : "name-asc";
  const state = { q: "", group: "all", year: "all", prog: "all", sort: DEFAULT_SORT, view: "grid" };

  /* ---------- Smart search: typo-tolerant, abbreviation-aware, ranked ---------- */
  const STOP = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "the", "to", "with", "prof", "dr", "mr", "mrs"]);
  const PLACEHOLDER = /^(yyyy|prof\.? supervisor name|prof\.? co-supervisor name|current position|organisation name|phd thesis title goes here)$/i;
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const words = (t) => norm(t).split(" ").filter((w) => w && !STOP.has(w));
  // Rough "sounds-like" key for common spelling variants (Bhowmik/Bhowmick, Sreenjoy/Srinjoy, Choudhury/Chowdhury).
  const skel = (w) => w.replace(/(.)\1+/g, "$1").replace(/ph/g, "f").replace(/sh/g, "s").replace(/ck|q/g, "k")
    .replace(/w/g, "v").replace(/ou|ow/g, "u").replace(/ee|y/g, "i").replace(/([kgcjtdbp])h/g, "$1").replace(/(.)\1+/g, "$1");

  // Optimal-string-alignment distance (edits incl. swapped letters), with early exit above `max`.
  function osa(a, b, max) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > max) return max + 1;
    let prev2 = null, prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= n; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      prev2 = prev;
      prev = cur;
    }
    return prev[n];
  }

  // Build a weighted word index for one person. Acronyms of multi-word phrases
  // ("Natural Language Processing" → "nlp") let abbreviations match.
  function buildIndex(s) {
    const map = new Map();
    const add = (w, weight, acr = false) => {
      const old = map.get(w);
      if (!old || old.weight < weight) map.set(w, { w, s: skel(w), weight, acr });
    };
    const field = (value, weight, acronyms = false) => {
      [].concat(value || []).forEach((v) => {
        if (!v || PLACEHOLDER.test(String(v).trim())) return;
        words(v).forEach((w) => add(w, weight));
        if (!acronyms) return;
        String(v).split(/[,;/+()&]|\band\b/i).forEach((seg) => {
          const ws = words(seg).filter((w) => /^[a-z]/.test(w));
          for (let i = 0; i < ws.length; i++)
            for (let len = 2; len <= Math.min(5, ws.length - i); len++)
              add(ws.slice(i, i + len).map((w) => w[0]).join(""), weight, true);
        });
      });
    };
    field(s.name, 3);
    field(s.programLabel, 1.2);
    field(s.status, 1.2);
    field(s.supervisors, 2);
    field(s.lab, 1.6, true);
    field(s.position, 1.6, true);
    field(s.organisation, 1.6, true);
    field(s.group, 1.4, true);
    field(s.topic, 1.4, true);
    field(s.thesis, 1.4, true);
    field(s.speaker, 2);
    field(s.affiliation, 1.4, true);
    field(s.summary, 1.2, true);
    field(s.venue, 1);
    if (s.year) field(s.yearLabel, 1);
    return [...map.values()];
  }

  function tokenScore(q, e) {
    const w = e.w;
    if (w === q) return 1;
    if (e.acr) return 0; // abbreviations only match exactly
    if (w.startsWith(q)) return q.length >= 2 ? 0.9 : 0.5;
    if (q.length >= 3 && w.includes(q)) return 0.72;
    if (/^[0-9]+$/.test(q)) return 0; // years and numbers: no typo tolerance
    const qs = skel(q);
    if (qs.length >= 2 && qs === e.s) return 0.85;
    if (qs.length >= 4 && e.s.startsWith(qs)) return 0.78;
    // Typos rarely change the first letter, so allow one edit fewer when it differs ("sanjay" ≠ "ranjan").
    const max = (q.length >= 9 ? 3 : q.length >= 6 ? 2 : q.length >= 4 ? 1 : 0) - (q[0] !== w[0] ? 1 : 0);
    if (max <= 0) return 0;
    const d = osa(q, w, max);
    if (d <= max) return 0.8 - 0.12 * d;
    if (q.length >= 5 && w.length > q.length) { // half-typed word with a typo: "reinfro" → "reinforcement"
      const dp = osa(q, w.slice(0, q.length), max);
      if (dp <= max) return 0.66 - 0.12 * dp;
    }
    return 0;
  }

  // Score a person against all query words: { all: every word matched, n: words matched, score }.
  function scoreCard(c, tokens) {
    let score = 0, n = 0;
    tokens.forEach((q) => {
      let best = 0, raw = 0;
      c.index.forEach((e) => {
        const t = tokenScore(q, e);
        if (t * e.weight > best) { best = t * e.weight; raw = t; }
      });
      if (raw >= 0.5) { n++; score += best; }
    });
    return { all: n === tokens.length, n, score };
  }

  /* ---------- Cards ---------- */
  const icon = (id, size = 16) => `<svg width="${size}" height="${size}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  // data-tip / data-email feed the hover popup (see "Link popups" below).
  // A "#" placeholder shows as a faded, non-clickable icon so every card keeps the same row of links.
  const linkIcon = (href, id, label, name, email = "") =>
    href === "#" ? `<span class="c-link-off" title="${label} not added yet" aria-hidden="true">${icon(id)}</span>`
    : href ? `<a href="${esc(href)}" ${href.startsWith("#") ? "" : 'target="_blank" rel="noopener"'} data-tip="${label}"${email ? ` data-email="${esc(email)}"` : ""} aria-label="${label} - ${esc(name)}">${icon(id)}</a>` : "";

  // "Dr. Name" ("Prof. Name" for PROFESSORS), linked to the homepage in data/supervisors.js when known.
  const SUP_SITES = window.SUPERVISORS || {};
  const PROFS = new Set(window.PROFESSORS || []);
  function supervisorHTML(name) {
    if (PLACEHOLDER.test(name)) return esc(name);
    const label = /^(dr|prof)\.?\s/i.test(name) ? name : `${PROFS.has(name) ? "Prof." : "Dr."} ${name}`;
    const url = safeUrl(SUP_SITES[name]);
    return url && url !== "#"
      ? `<a class="sup-link" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`
      : esc(label);
  }

  // Lab name(s), each linked to its website in data/labs.js when known ("SEAL Lab, SHADES Lab" links both).
  const LAB_SITES = window.LABS || {};
  function labHTML(labs) {
    return labs.split(",").map((n) => n.trim()).filter(Boolean).map((name) => {
      const url = safeUrl(LAB_SITES[name]);
      return url && url !== "#"
        ? `<a class="sup-link" href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`
        : esc(name);
    }).join(", ");
  }

  // Arrow icons for link pills (same stroke as the page's "See our …" arrows); diagonal for links that leave the site.
  const pillArrow = (external) => `<svg class="pill-arrow${external ? " is-ext" : ""}" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="${external ? "M7 17 17 7M9 7h8v8" : "M5 12h14M13 6l6 6-6 6"}"/></svg>`;
  function eventCardHTML(s) {
    const big = s.day ? s.day : s.year && s.month !== null && /[a-z]/i.test(s.yearLabel) ? MONTHS[s.month] : s.year ? s.year : "TBA";
    const small = s.day ? `${MONTHS[s.month]} ${s.year}` : s.year && /[a-z]/i.test(s.yearLabel) ? s.year : "";
    const meta = [s.speaker && `<b>${esc(s.speaker)}</b>${s.affiliation ? `, ${esc(s.affiliation)}` : ""}`, s.venue && esc(s.venue)]
      .filter(Boolean).join(" · ");
    const detail = s.id ? `event.html?id=${encodeURIComponent(s.id)}` : "";
    const pills = (detail ? `<a class="c-pill c-pill-main" href="${detail}">Photos &amp; details ${pillArrow(false)}</a>` : "") + s.links.map((l) => {
      const href = safeUrl(l.url);
      return href ? `<a class="c-pill" href="${esc(href)}" ${href.startsWith("#") ? "" : 'target="_blank" rel="noopener"'}>${esc(l.label || "Link")} ${pillArrow(!href.startsWith("#"))}</a>` : "";
    }).join("");
    // Highlight photos (a copy of the first at the end lets the strip loop seamlessly).
    const hl = s.highlights;
    const mediaHref = detail || s.slidesLink;
    const external = !detail && s.slidesLink ? ' target="_blank" rel="noopener"' : "";
    const media = mediaHref && hl.length
      ? `<a class="c-media" href="${esc(mediaHref)}"${external} tabindex="-1" aria-hidden="true">
          <span class="cm-track">${[...hl, ...(hl.length > 1 ? [hl[0]] : [])].map((h) => `<img src="${esc(h.thumb)}" data-full="${esc(h.full)}" alt="" loading="lazy" decoding="async" onerror="if (this.dataset.full) { this.src = this.dataset.full; this.removeAttribute('data-full'); }">`).join("")}</span>
          ${hl.length > 1 ? `<span class="cm-dots">${hl.map((_, i) => `<span class="cm-dot${i ? "" : " on"}"></span>`).join("")}</span>` : ""}
        </a>`
      : "";
    return `${media}
      <div class="c-photo c-date" aria-hidden="true"><span class="d-big">${esc(big)}</span>${small ? `<span class="d-small">${esc(small)}</span>` : ""}</div>
      <span class="c-joined c-tag">${esc(s.group)}</span>
      <div class="c-id">
        <h3 class="c-name">${mediaHref ? `<a class="c-title-link" href="${esc(mediaHref)}"${external}>${esc(s.title)}</a>` : esc(s.title)}</h3>
        ${meta ? `<p class="c-pos">${icon(s.speaker ? "mic" : "pin", 15)}<span>${meta}</span></p>` : ""}
      </div>
      <p class="c-topic">${esc(s.summary || "")}</p>
      <div class="c-links">${pills}</div>`;
  }

  function cardHTML(s) {
    if (cfg.kind === "event") return eventCardHTML(s);
    const alumni = cfg.kind === "alumni";
    const sups = s.supervisors;
    // Alumni: their research interest; the thesis title only when no research interest is given.
    const noThesis = alumni && !!s.topic;
    const text = alumni && !noThesis ? s.thesis : s.topic;
    const label = alumni ? (noThesis ? "Research" : "Thesis") : "";
    const links = [
      s.email ? linkIcon(`mailto:${s.email}`, "mail", "Email", s.name, s.email) : "",
      linkIcon(safeUrl(s.linkedin), "linkedin", "LinkedIn", s.name),
      linkIcon(safeUrl(s.website), "globe", "Website", s.name),
      linkIcon(safeUrl(s.scholar), "scholar", "Google Scholar", s.name),
      linkIcon(safeUrl(s.github), "github", "GitHub", s.name),
    ].join("");
    const position = alumni && (s.position || s.organisation)
      ? `<p class="c-pos">${icon("briefcase", 15)}<span>${s.position ? `<b>${esc(s.position)}</b>` : ""}${s.position && s.organisation ? " at " : ""}${esc(s.organisation || "")}</span></p>`
      : "";
    return `
      <div class="c-photo" aria-hidden="true">${esc(initials(s.name))}${s.photo ? `<img src="${esc(s.photo)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('loaded')" onerror="this.remove()">` : ""}</div>
      ${s.status ? `<span class="c-joined"><b>${esc(s.status)}</b></span>` : s.yearLabel ? `<span class="c-joined">${esc(cfg.year.label)} <b>${esc(s.yearLabel)}</b></span>` : ""}
      <div class="c-id">
        <h3 class="c-name">${esc(s.name)}</h3>
        ${s.programLabel && s.programLabel !== "PhD" ? `<p class="c-prog">${esc(s.programLabel)}</p>` : ""}
        ${s.lab ? `<p class="c-pos c-lab">${icon("lab", 15)}<span>${labHTML(s.lab)}</span></p>` : ""}
        ${position}
      </div>
      <p class="c-topic">${text ? `${label ? `<span class="c-label">${label}</span>` : ""}${esc(text)}` : ""}</p>
      ${sups.length ? `<div class="c-sup"><span class="c-label">${sups.length > 1 ? "Supervisors" : "Supervisor"}</span>${sups.map(supervisorHTML).join(", ")}</div>` : ""}
      <div class="c-links">${links}</div>`;
  }

  const grid = $("#grid");
  const cards = ITEMS.map((s, i) => {
    const el = document.createElement("article");
    el.className = "card reveal" + (s.supervisors.length ? "" : " no-sup") + (cfg.kind === "event" ? " is-event" : cfg.kind === "scholar" ? " is-scholar" : "")
      + (s.highlights && s.highlights.length ? " has-media" : "");
    el.style.setProperty("--area", HUE.get(s.group));
    el.innerHTML = cardHTML(s);
    return { s, el, i, index: buildIndex(s), hit: null };
  });

  /* ---------- Event cards: highlight photos sliding by ---------- */
  // Each card moves to its next photo every few seconds while on screen; hovering or focusing the card pauses it.
  const SLIDE_MS = 3800;
  const strips = cards.map(({ el }, k) => {
    const track = el.querySelector(".cm-track");
    if (!track || track.children.length < 3) return null; // single photo: nothing to slide
    return { el, track, dots: [...el.querySelectorAll(".cm-dot")], n: track.children.length - 1, i: 0, k, onScreen: false, paused: false };
  }).filter(Boolean);
  function slideTo(st, i) {
    if (i > st.n) { // the jump back was missed (e.g. card hidden mid-slide): restart from the first photo
      st.track.classList.add("no-anim");
      st.track.style.transform = "translateX(0)";
      void st.track.offsetWidth;
      i = 1;
    }
    st.i = i;
    st.track.classList.remove("no-anim");
    st.track.style.transform = `translateX(${-100 * i}%)`;
    st.dots.forEach((d, j) => d.classList.toggle("on", j === i % st.n));
  }
  strips.forEach((st) => {
    // After sliding onto the copy of the first photo, jump back to the real first one unseen.
    st.track.addEventListener("transitionend", (e) => {
      if (e.target !== st.track || st.i < st.n) return;
      st.track.classList.add("no-anim");
      st.track.style.transform = "translateX(0)";
      st.i = 0;
    });
    const pause = (on) => () => { st.paused = on; };
    st.el.addEventListener("pointerenter", pause(true));
    st.el.addEventListener("pointerleave", pause(false));
    st.el.addEventListener("focusin", pause(true));
    st.el.addEventListener("focusout", pause(false));
    // Stagger the cards so they don't all move at once.
    setTimeout(() => setInterval(() => {
      if (st.onScreen && !st.paused && !document.hidden && !st.el.hidden) slideTo(st, st.i + 1);
    }, SLIDE_MS), st.k * 650);
  });
  if (strips.length && "IntersectionObserver" in window) {
    const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
      const st = strips.find((x) => x.el === e.target);
      if (st) st.onScreen = e.isIntersecting;
    }), { threshold: 0.4 });
    strips.forEach((st) => seen.observe(st.el));
  } else strips.forEach((st) => { st.onScreen = true; });

  /* ---------- Scroll reveal (first appearance only) ---------- */
  let settled = false;
  const io = "IntersectionObserver" in window && !reduceMotion
    ? new IntersectionObserver((entries) => {
        let k = 0;
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.style.setProperty("--d", `${Math.min(k++, 8) * 60}ms`);
          e.target.classList.add("in");
          io.unobserve(e.target);
        });
      }, { rootMargin: "0px 0px -6% 0px" })
    : null;

  cards.forEach(({ el }) => {
    if (io) io.observe(el); else el.classList.remove("reveal");
    el.addEventListener("animationend", (e) => {
      if (e.animationName === "rise") el.classList.remove("reveal", "in");
    });
  });

  // Once the visitor starts filtering, view transitions take over from the reveal.
  function settle() {
    if (settled) return;
    settled = true;
    cards.forEach(({ el }) => {
      if (el.classList.contains("reveal") && !el.classList.contains("in")) {
        el.classList.remove("reveal");
        io && io.unobserve(el);
      }
    });
  }

  /* ---------- Dropdown (custom popup over a hidden native <select>) ---------- */
  const dropdowns = [];
  function closeDropdowns(except) { dropdowns.forEach((d) => d !== except && d.close(false)); }

  function Dropdown(select, { showCount = false } = {}) {
    const wrap = select.closest(".select");
    const label = select.getAttribute("aria-label") || "";
    const uid = `dd-${select.id}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dd-trigger";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", uid);
    btn.innerHTML = `<span class="dd-value"></span><span class="dd-count" hidden></span>${icon("chevron", 16)}`;
    const panel = document.createElement("div");
    panel.className = "dd-panel";
    panel.id = uid;
    panel.setAttribute("role", "listbox");
    panel.setAttribute("aria-label", label);
    wrap.append(btn, panel);

    const options = () => [...panel.querySelectorAll(".dd-option")];
    const isOpen = () => wrap.classList.contains("open");

    function sync() {
      const opts = [...select.options];
      panel.innerHTML = opts.map((o) => `
        <div class="dd-option" role="option" tabindex="-1" data-value="${esc(o.value)}" aria-selected="${o.value === select.value}">
          ${o.dataset.hue ? `<span class="dd-dot" style="--area:${o.dataset.hue}"></span>` : ""}
          <span class="dd-label">${esc(o.textContent)}</span>
          ${o.dataset.count != null ? `<span class="dd-n">${esc(o.dataset.count)}</span>` : ""}
          <svg class="dd-check" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.5 4.5L19 7.5"/></svg>
        </div>${o.value === "all" && opts.length > 1 ? '<div class="dd-sep" role="separator"></div>' : ""}`).join("");
      const cur = select.options[select.selectedIndex];
      btn.querySelector(".dd-value").textContent = cur ? cur.textContent : "";
      const count = btn.querySelector(".dd-count");
      count.hidden = !(showCount && cur && cur.dataset.count != null);
      if (!count.hidden) count.textContent = cur.dataset.count;
      btn.setAttribute("aria-label", `${label}: ${cur ? cur.textContent : ""}`);
      options().forEach((el) => el.classList.toggle("is-empty", el.querySelector(".dd-n")?.textContent === "0"));
    }

    function open() {
      closeDropdowns(api);
      wrap.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
      // Keep the panel on screen: flip to right-aligned if it would overflow.
      panel.classList.remove("align-right", "drop-up");
      const r = panel.getBoundingClientRect();
      if (r.right > document.documentElement.clientWidth - 8) panel.classList.add("align-right");
      if (r.bottom > window.innerHeight - 8 && btn.getBoundingClientRect().top > r.height + 16) panel.classList.add("drop-up");
      const sel = panel.querySelector('[aria-selected="true"]') || options()[0];
      if (!sel) return;
      sel.scrollIntoView({ block: "nearest" });
      sel.focus({ preventScroll: true });
      // The panel may not be focusable until its opening styles apply.
      if (document.activeElement !== sel) requestAnimationFrame(() => isOpen() && sel.focus({ preventScroll: true }));
    }

    function close(returnFocus) {
      if (!isOpen()) return;
      wrap.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      if (returnFocus) btn.focus({ preventScroll: true });
    }

    function choose(value) {
      close(true);
      if (select.value !== value) {
        select.value = value;
        select.dispatchEvent(new Event("change"));
      }
    }

    function move(el, step) {
      const list = options();
      const i = list.indexOf(el);
      const next = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + step))];
      next && next.focus();
    }

    btn.addEventListener("click", () => (isOpen() ? close(true) : open()));
    btn.addEventListener("keydown", (e) => {
      if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); open(); }
    });
    panel.addEventListener("click", (e) => {
      const opt = e.target.closest(".dd-option");
      if (opt) choose(opt.dataset.value);
    });
    panel.addEventListener("mousemove", (e) => {
      const opt = e.target.closest(".dd-option");
      if (opt && document.activeElement !== opt) opt.focus({ preventScroll: true });
    });
    panel.addEventListener("keydown", (e) => {
      const el = document.activeElement;
      const list = options();
      switch (e.key) {
        case "ArrowDown": e.preventDefault(); move(el, 1); break;
        case "ArrowUp": e.preventDefault(); move(el, -1); break;
        case "Home": e.preventDefault(); list[0]?.focus(); break;
        case "End": e.preventDefault(); list[list.length - 1]?.focus(); break;
        case "Enter": case " ": e.preventDefault(); if (el.classList.contains("dd-option")) choose(el.dataset.value); break;
        case "Escape": e.preventDefault(); e.stopPropagation(); close(true); break;
        case "Tab": close(false); break;
        default:
          // Type-ahead: jump to the first option starting with the typed letter.
          if (e.key.length === 1) {
            const k = e.key.toLowerCase();
            const hit = list.find((o) => o.querySelector(".dd-label").textContent.trim().toLowerCase().startsWith(k));
            hit && hit.focus();
          }
      }
    });

    const api = { sync, close, wrap };
    dropdowns.push(api);
    return api;
  }

  document.addEventListener("pointerdown", (e) => {
    if (!(e.target instanceof Element && e.target.closest(".select"))) closeDropdowns();
  });

  /* ---------- Controls ---------- */
  const qInput = $("#q");
  const groupSel = $("#group");
  const yearSel = $("#year");
  const sortSel = $("#sort");
  // Programme tabs under the heading. "All" leaves out working professionals, who have their own tab.
  // The third entry is the shorter label shown on phones.
  const progTabs = $("#progTabs");
  const PROG_TABS = [["all", "All", "All"], ["PhD", "Regular PhD", "PhD"], ["MS by Research", "MS by Research", "MS"], ["Working Professional", "Working Professional", "Working"]];
  const PROGS = progTabs ? PROG_TABS.slice(1).map(([v]) => v) : [];
  const inProg = (s, prog) => (prog === "all" ? s.progKey !== "Working Professional" : s.progKey === prog);
  if (progTabs) progTabs.innerHTML = PROG_TABS.map(([v, label, short]) =>
    `<button type="button" data-prog="${esc(v)}" aria-pressed="false"><span class="pt-l">${esc(label)}</span><span class="pt-s">${esc(short)}</span><span class="pt-n"></span></button>`).join("");
  const progBtns = progTabs ? [...progTabs.querySelectorAll("button")] : [];

  groupSel.innerHTML = [`<option value="all">${esc(cfg.group.all)}</option>`, ...GROUPS.map((g) => `<option value="${esc(g)}" data-hue="${HUE.get(g)}">${esc(g)}</option>`)].join("");
  const groupOpts = [...groupSel.options];

  yearSel.innerHTML = `<option value="all">${esc(cfg.year.all)}</option>` +
    YEARS.map((y) => `<option value="${y}">${esc(`${cfg.year.label} ${y}`.trim())}</option>`).join("");
  if (!YEARS.length) yearSel.closest(".select").hidden = true;

  sortSel.innerHTML = cfg.sorts.map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join("");

  const groupDD = Dropdown(groupSel, { showCount: true });
  const yearDD = Dropdown(yearSel);
  const sortDD = Dropdown(sortSel);

  /* ---------- Apply state ---------- */
  let searchMode = "all"; // "all" words must match; falls back to "any" when nothing matches all
  let searching = false;

  function runSearch() {
    const tokens = words(state.q);
    searching = tokens.length > 0;
    cards.forEach((c) => { c.hit = searching ? scoreCard(c, tokens) : null; });
    searchMode = "all";
    if (searching && !cards.some((c) => c.hit.all && passesFilters(c))) searchMode = "any";
  }

  const passesFilters = (c, ignore = "") =>
    (ignore === "group" || state.group === "all" || c.s.group === state.group)
    && (state.year === "all" || String(c.s.year) === state.year)
    && (ignore === "prog" || !progTabs || inProg(c.s, state.prog));

  function matches(c, ignore = "") {
    if (!passesFilters(c, ignore)) return false;
    if (!c.hit) return true;
    return searchMode === "all" ? c.hit.all : c.hit.n > 0;
  }

  function update() {
    hideTip();
    runSearch();
    const sorter = SORTERS[state.sort] || SORTERS[DEFAULT_SORT];
    // While searching, best matches come first; the chosen sort breaks ties.
    const ordered = [...cards].sort((a, b) =>
      (searching ? (b.hit.all - a.hit.all) || (b.hit.n - a.hit.n) || (b.hit.score - a.hit.score) : 0) || sorter(a, b));
    let shown = 0;
    ordered.forEach((c) => {
      const ok = matches(c);
      c.el.hidden = !ok;
      if (ok) shown++;
      grid.appendChild(c.el);
    });

    grid.classList.toggle("is-list", state.view === "list");
    grid.hidden = shown === 0;
    $("#empty").hidden = shown !== 0;

    // Option counts reflect the current search and the other filters.
    groupOpts.forEach((o) => {
      const g = o.value;
      o.dataset.count = cards.filter((c) => matches(c, "group") && (g === "all" || c.s.group === g)).length;
    });
    progBtns.forEach((b) => {
      const n = cards.filter((c) => matches(c, "prog") && inProg(c.s, b.dataset.prog)).length;
      b.dataset.count = n;
      b.querySelector(".pt-n").textContent = n;
      b.classList.toggle("is-empty", !n);
      b.setAttribute("aria-pressed", String(b.dataset.prog === state.prog));
    });
    groupSel.value = state.group;
    yearSel.value = state.year;
    sortSel.value = state.sort;
    [groupDD, yearDD, sortDD].forEach((d) => d.sync());
    groupSel.closest(".select").classList.toggle("is-active", state.group !== "all");
    yearSel.closest(".select").classList.toggle("is-active", state.year !== "all");
    document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
    const vf = $("#viewFab");
    if (vf) {
      const next = state.view === "grid" ? "list" : "grid";
      vf.dataset.view = state.view;
      vf.setAttribute("aria-label", `Switch to ${next} view`);
      vf.title = `Switch to ${next} view`;
    }

    const [one, many] = cfg.noun;
    // The programme tab picks which people count; search and dropdowns filter within it.
    const total = progTabs ? cards.filter((c) => inProg(c.s, state.prog)).length : cards.length;
    const filtered = state.q.trim() || state.group !== "all" || state.year !== "all";
    $("#resultText").innerHTML = searching && searchMode === "any" && shown
      ? `No exact match - showing <b>${shown}</b> close ${shown === 1 ? "match" : "matches"}`
      : filtered
        ? `Showing <b>${shown}</b> of ${total} ${total === 1 ? one : many}${searching && shown > 1 ? " · best matches first" : ""}`
        : `<b>${total}</b> ${total === 1 ? one : many}`;
    $("#clearBtn").hidden = !filtered;
    $("#searchClear").hidden = !filtered;
    $("#clearFab").classList.toggle("active", !!filtered);
    $("#sheetCount").textContent = filtered ? `${shown} of ${total}` : `${total} ${many}`;
    const active = [state.q.trim(), state.group !== "all", state.year !== "all"].filter(Boolean).length;
    // No match (or only close matches) in this tab, but a full match in another - e.g. a working
    // professional's name searched under "All": offer to switch tabs.
    const tabHint = $("#tabHint");
    if (tabHint) {
      const exactIn = (prog) => cards.filter((c) => (!searching || c.hit.all) && passesFilters(c, "prog") && inProg(c.s, prog)).length;
      const other = shown && searchMode === "all" ? null
        : progBtns.find((b) => b.dataset.prog !== state.prog && b.dataset.prog !== "all" && exactIn(b.dataset.prog));
      tabHint.hidden = !other;
      if (other) {
        tabHint.dataset.prog = other.dataset.prog;
        tabHint.textContent = `${exactIn(other.dataset.prog)} found in ${other.firstChild.textContent}`;
      }
    }
    // Keep the chosen tab in view when the row scrolls sideways (phones).
    const activeTab = progBtns.find((b) => b.dataset.prog === state.prog);
    if (activeTab && (activeTab.offsetLeft < progTabs.scrollLeft || activeTab.offsetLeft + activeTab.offsetWidth > progTabs.scrollLeft + progTabs.clientWidth)) {
      progTabs.scrollLeft = activeTab.offsetLeft - 4;
    }
    const badge = $("#fabBadge");
    badge.hidden = !active;
    badge.textContent = active;

    syncUrl();
  }

  // Filtering, sorting and view changes: update at once, then fade the cards in (no per-card morphing).
  function fadeIn() {
    if (reduceMotion) return;
    grid.classList.remove("swap");
    void grid.offsetWidth; // restart the fade
    grid.classList.add("swap");
  }
  function apply(animate = true) {
    if (animate) settle();
    update();
    if (animate) fadeIn();
  }

  function setState(patch, animate = true) {
    Object.assign(state, patch);
    if (qInput.value !== state.q) qInput.value = state.q;
    apply(animate);
  }

  /* ---------- URL state (shareable filtered links) ---------- */
  const P = cfg.group.param;
  function syncUrl() {
    const p = new URLSearchParams();
    if (state.q.trim()) p.set("q", state.q.trim());
    if (state.group !== "all") p.set(P, state.group);
    if (state.year !== "all") p.set("year", state.year);
    if (state.prog !== "all") p.set("programme", state.prog);
    if (state.sort !== DEFAULT_SORT) p.set("sort", state.sort);
    if (state.view !== "grid") p.set("view", state.view);
    const qs = p.toString();
    try { history.replaceState(null, "", qs ? `?${qs}` : location.pathname); } catch (e) {}
  }

  const VIEW_KEY = "doai-view";
  try { localStorage.removeItem(VIEW_KEY); } catch (e) {} // older versions remembered the view for good
  // The events page always opens in grid view and doesn't change what the other pages remember.
  const REMEMBER_VIEW = cfg.kind !== "event";
  const rememberView = (v) => { if (REMEMBER_VIEW) try { sessionStorage.setItem(VIEW_KEY, v); } catch (e) {} };

  function readUrl() {
    const p = new URLSearchParams(location.search);
    const group = p.get(P), year = p.get("year"), sort = p.get("sort"), view = p.get("view");
    if (group && GROUPS.includes(group) && !groupSel.closest(".select").hidden) state.group = group; // the events page has no category filter
    if (year && YEARS.includes(Number(year))) state.year = year;
    const prog = p.get("programme");
    if (prog && PROGS.includes(prog)) state.prog = prog;
    if (sort && SORTERS[sort] && cfg.sorts.some(([v]) => v === sort)) state.sort = sort;
    // A new visit opens in grid view; a switch to list lasts for the rest of the visit
    // (refreshes and other pages) via sessionStorage, and ?view=list in shared links.
    if (view === "list" || view === "grid") state.view = view;
    else if (REMEMBER_VIEW) { try { const v = sessionStorage.getItem(VIEW_KEY); if (v === "list" || v === "grid") state.view = v; } catch (e) {} }
    state.q = p.get("q") || "";
  }

  /* ---------- Events ---------- */
  groupSel.addEventListener("change", () => setState({ group: groupSel.value }));
  yearSel.addEventListener("change", () => setState({ year: yearSel.value }));
  progBtns.forEach((b) => b.addEventListener("click", () => setState({ prog: b.dataset.prog })));
  const tabHint = $("#tabHint");
  if (tabHint) tabHint.addEventListener("click", () => setState({ prog: tabHint.dataset.prog }));
  sortSel.addEventListener("change", () => setState({ sort: sortSel.value }));

  let qTimer;
  qInput.addEventListener("input", () => {
    clearTimeout(qTimer);
    // Typing updates in place; a page-wide transition per keystroke feels laggy.
    qTimer = setTimeout(() => { settle(); setState({ q: qInput.value }, false); }, 120);
  });
  qInput.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (qInput.value) { e.stopPropagation(); qInput.value = ""; setState({ q: "" }, false); }
    else qInput.blur();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) {
      e.preventDefault();
      qInput.focus();
    }
  });

  // Grid ↔ list (toolbar buttons and the phone button), keeping the card you were looking at in place.
  function switchView(view) {
    if (view === state.view) return;
    const top = $("#siteHeader").getBoundingClientRect().bottom;
    const anchor = [...grid.children].find((el) => !el.hidden && el.getBoundingClientRect().bottom > top + 8); // first card on screen
    const before = anchor ? anchor.getBoundingClientRect().top : 0;
    rememberView(view);
    settle();
    setState({ view }, false);
    if (anchor) window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: "instant" });
    fadeIn();
  }
  document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));

  const clearAll = () => setState({ q: "", group: "all", year: "all" }); // keeps the programme tab
  $("#clearBtn").addEventListener("click", clearAll);
  document.querySelector("[data-clear]").addEventListener("click", clearAll);

  /* ---------- Theme ---------- */
  let themeTimer;
  $("#themeBtn").addEventListener("click", () => {
    const root = document.documentElement;
    const current = root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    // Fade colours in place. (A page-snapshot view transition here briefly hid
    // the sticky header behind the card layers when scrolled mid-list.)
    if (!reduceMotion) {
      root.classList.add("theme-anim");
      clearTimeout(themeTimer);
      themeTimer = setTimeout(() => root.classList.remove("theme-anim"), 450);
    }
    root.dataset.theme = next;
    try { localStorage.setItem("doai-theme", next); } catch (e) {}
  });

  /* ---------- Phones: floating search button opens search as a panel ---------- */
  const phone = matchMedia("(max-width: 720px)");
  const toolbar = $("#toolbar");
  const spacer = $("#toolbarSpacer");
  const fab = $("#searchFab");
  const viewFab = $("#viewFab");
  const backdrop = $("#sheetBackdrop");
  let sheetOpen = false;
  let sheetSnapshot = "";

  function updateFab() {
    const headerH = $("#siteHeader").getBoundingClientRect().bottom; // its visible edge: the bar slides up once scrolled
    const past = !sheetOpen && phone.matches && toolbar.getBoundingClientRect().bottom < headerH;
    fab.classList.toggle("show", past);
    viewFab.classList.toggle("show", past);
    $("#clearFab").classList.toggle("show", past);
  }

  function openSheet() {
    if (sheetOpen) return;
    sheetOpen = true;
    sheetSnapshot = JSON.stringify([state.q, state.group, state.year, state.prog, state.sort]);
    spacer.style.height = `${toolbar.offsetHeight + parseFloat(getComputedStyle(toolbar).marginBottom)}px`; // no layout jump
    toolbar.classList.add("as-sheet");
    toolbar.setAttribute("role", "dialog");
    toolbar.setAttribute("aria-modal", "true");
    document.documentElement.classList.add("sheet-open");
    backdrop.hidden = false;
    requestAnimationFrame(() => backdrop.classList.add("show"));
    fab.setAttribute("aria-expanded", "true");
    updateFab();
    qInput.focus({ preventScroll: true });
  }

  function closeSheet(toResults = false) {
    if (!sheetOpen) return;
    closeDropdowns();
    toolbar.classList.add("closing");
    backdrop.classList.remove("show");
    fab.setAttribute("aria-expanded", "false");
    const changed = toResults || sheetSnapshot !== JSON.stringify([state.q, state.group, state.year, state.prog, state.sort]);
    setTimeout(() => {
      toolbar.classList.remove("as-sheet", "closing");
      toolbar.removeAttribute("role");
      toolbar.removeAttribute("aria-modal");
      spacer.style.height = "";
      backdrop.hidden = true;
      document.documentElement.classList.remove("sheet-open");
      sheetOpen = false;
      // Show the updated results from the top of the list.
      if (changed) $("#directory").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
      updateFab();
      if (!changed) fab.focus({ preventScroll: true });
    }, reduceMotion ? 0 : 190);
  }

  fab.addEventListener("click", openSheet);

  // The × in the search box and the floating "Clear" on phones: clear everything and,
  // if you were down in the results, go back to the top of the list.
  function clearFromBar() {
    const deep = $("#directory").getBoundingClientRect().top < 0;
    clearAll();
    if (deep && !sheetOpen) $("#directory").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    if (sheetOpen || !phone.matches) qInput.focus({ preventScroll: true }); // no surprise keyboard on phones
  }
  $("#searchClear").addEventListener("click", clearFromBar);
  $("#clearFab").addEventListener("click", clearFromBar);

  viewFab.addEventListener("click", () => switchView(state.view === "grid" ? "list" : "grid"));
  $("#sheetDone").addEventListener("click", () => closeSheet());
  backdrop.addEventListener("click", () => closeSheet());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetOpen && !document.querySelector(".select.open")) closeSheet();
  });
  qInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    // Enter = "show me the results": apply the text now (skip the typing delay),
    // then close the panel / hide the phone keyboard and jump to the list.
    e.preventDefault();
    clearTimeout(qTimer);
    settle();
    if (qInput.value !== state.q) setState({ q: qInput.value }, false);
    qInput.blur();
    if (sheetOpen) closeSheet(true);
    else if (phone.matches) $("#directory").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  });
  phone.addEventListener("change", () => { if (!phone.matches) closeSheet(); updateFab(); });
  window.addEventListener("resize", updateFab, { passive: true });

  /* ---------- Header / toolbar / back-to-top ---------- */
  const header = $("#siteHeader");
  const toTop = $("#toTop");
  const onScroll = () => {
    const y = window.scrollY;
    header.classList.toggle("scrolled", y > 8);
    toTop.classList.toggle("show", y > 900);
    updateFab();
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }));

  if ("IntersectionObserver" in window) {
    const headerH = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--header-h"), 10) || 64;
    new IntersectionObserver(([e]) => $("#toolbar").classList.toggle("stuck", !e.isIntersecting && e.boundingClientRect.top < headerH + 20), {
      rootMargin: `-${headerH + 9}px 0px 0px 0px`,
    }).observe($("#toolbarSentinel"));
  }

  /* ---------- Hero numbers ---------- */
  function countUp(el, to) {
    if (reduceMotion) { el.textContent = to; return; }
    const start = performance.now(), dur = 1100;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  // Like the "All" tab, the headline numbers leave out working professionals.
  const CORE = ITEMS.filter((s) => s.progKey !== "Working Professional");
  const coreYears = YEARS.filter((y) => CORE.some((s) => s.year === y));
  const stats = cfg.stats && cfg.stats({ items: CORE, groups: GROUPS.filter((g) => g !== NONE && CORE.some((s) => s.group === g)), years: coreYears });
  document.querySelectorAll("[data-count]").forEach((el) => {
    const v = stats[el.dataset.count];
    if (v == null) el.closest("li").hidden = true;
    else countUp(el, v);
  });
  const batchLabel = $("#batchLabel");
  if (batchLabel && coreYears.length > 1) batchLabel.textContent += ` · ${coreYears[coreYears.length - 1]}-${coreYears[0]}`;

  /* ---------- Link popups ---------- */
  // One floating popup (cards clip overflow) naming the hovered link; for email it shows the
  // address with a copy button, and stays open while the pointer moves onto it.
  const COPY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/></g></svg>';
  const CHECK_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const tip = document.createElement("div");
  tip.className = "link-tip";
  tip.id = "linkTip";
  tip.setAttribute("role", "tooltip");
  document.body.appendChild(tip);
  let tipFor = null, tipTimer = 0, copiedTimer = 0;

  function showTip(a) {
    clearTimeout(tipTimer);
    if (tipFor === a) return;
    if (tipFor) tipFor.removeAttribute("aria-describedby");
    tipFor = a;
    const email = a.dataset.email;
    tip.classList.toggle("is-email", !!email);
    tip.innerHTML = email
      ? `<span class="lt-text">${esc(email)}</span><button class="lt-copy" type="button" aria-label="Copy email address" title="Copy">${COPY_SVG}</button>`
      : `<span class="lt-text">${esc(a.dataset.tip)}</span>`;
    a.setAttribute("aria-describedby", tip.id);
    // Centre above the link, kept inside the viewport; flip below when it would hide under the header.
    const r = a.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
    const below = r.top - h - 10 < 72;
    tip.classList.toggle("is-below", below);
    tip.style.left = `${left}px`;
    tip.style.top = `${below ? r.bottom + 10 : r.top - h - 10}px`;
    tip.style.setProperty("--arrow-x", `${r.left + r.width / 2 - left}px`);
    tip.classList.add("show");
  }
  function hideTip() {
    clearTimeout(tipTimer);
    if (!tipFor) return;
    tipFor.removeAttribute("aria-describedby");
    tipFor = null;
    tip.classList.remove("show");
  }
  const hideTipSoon = () => { clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 160); };
  const tipLink = (el) => el && el.closest && el.closest(".c-links a[data-tip]");

  grid.addEventListener("pointerover", (e) => { const a = tipLink(e.target); if (a && e.pointerType !== "touch") showTip(a); });
  grid.addEventListener("pointerout", (e) => { const a = tipLink(e.target); if (a && !a.contains(e.relatedTarget)) hideTipSoon(); });
  grid.addEventListener("focusin", (e) => { const a = tipLink(e.target); if (a) showTip(a); });
  grid.addEventListener("focusout", (e) => { if (tipLink(e.target) && !tip.contains(e.relatedTarget)) hideTipSoon(); });
  tip.addEventListener("pointerenter", () => clearTimeout(tipTimer));
  tip.addEventListener("pointerleave", hideTipSoon);
  tip.addEventListener("focusout", (e) => { if (!tip.contains(e.relatedTarget) && e.relatedTarget !== tipFor) hideTipSoon(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && tipFor) { const a = tipFor; hideTip(); if (tip.contains(document.activeElement)) a.focus(); } });
  window.addEventListener("scroll", hideTip, { passive: true });
  window.addEventListener("resize", hideTip);

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok ? Promise.resolve() : Promise.reject(new Error("copy failed"));
  }
  tip.addEventListener("click", (e) => {
    const btn = e.target.closest(".lt-copy");
    if (!btn || !tipFor) return;
    copyText(tipFor.dataset.email).then(() => {
      btn.innerHTML = CHECK_SVG;
      btn.classList.add("copied");
      btn.setAttribute("aria-label", "Copied");
      btn.title = "Copied";
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        if (!btn.isConnected) return;
        btn.innerHTML = COPY_SVG;
        btn.classList.remove("copied");
        btn.setAttribute("aria-label", "Copy email address");
        btn.title = "Copy";
      }, 1600);
    }).catch(() => {});
  });

  /* ---------- Footer ---------- */
  $("#yearNow").textContent = new Date().getFullYear();
  $("#lastUpdated").textContent = cfg.lastUpdated || "";

  /* ---------- Init ---------- */
  readUrl();
  qInput.value = state.q;
  apply(false);
})();
