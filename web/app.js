// Midterm flashcards, web version. Same Leitner scheduling as quiz.py; progress lives in
// this browser's localStorage, one key per deck, so it never leaves the device.

const BASE = [8, 4, 2, 1, 0.5, 0.25];   // pull of each box
const GAP = [4, 10, 25, 60, 150, 400];  // cards shown before a box is "ready" again
const FIRST_TRY_BOX = 3, MASTERED = 4, COOLDOWN = 10;
const LETTERS = "abcd";

const app = document.getElementById("app");
let decks = [], deck = null, cards = [], prog = null, session = null, current = null, settings = null, view = "home";
function setView(v) { view = v; app.classList.toggle("playing", v === "play"); }

// ---------------------------------------------------------------- storage

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: play without saving */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
};
const progKey = k => `mq:${(decks.find(d => d.key === k) || {}).store || k}:progress`;
const setKey = k => `mq:${k}:settings`;
const emptyProg = () => ({ version: 1, turn: 0, recent: [], cards: {} });

// ---------------------------------------------------------------- cards

function unitOf(c) {            // "2", "2b", "10" …
  const [head, tail] = c.id.split("-");
  return head.slice(2) + (tail.startsWith("b") ? "b" : "");
}
function chnum(c) { return parseInt(c.id.split("-")[0].slice(2), 10); }
function courseOrder(a, b) {
  const ka = [chnum(a), a.id.split("-")[1].startsWith("b") ? 1 : 0, parseInt(a.id.split("-")[1].replace("b", ""), 10)];
  const kb = [chnum(b), b.id.split("-")[1].startsWith("b") ? 1 : 0, parseInt(b.id.split("-")[1].replace("b", ""), 10)];
  for (let i = 0; i < 3; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
  return 0;
}
function units() {
  const seen = new Map();
  for (const c of [...cards].sort(courseOrder)) if (!seen.has(unitOf(c))) seen.set(unitOf(c), c.chapter);
  return [...seen.entries()];
}

// ---------------------------------------------------------------- scheduling (ported from quiz.py)

function topicWeights(pool) {
  const tally = {};
  for (const c of pool) {
    const st = prog.cards[c.id];
    if (!st) continue;
    const t = tally[c.topic] ||= [0, 0];
    t[0] += st.right; t[1] += st.right + st.wrong;
  }
  const w = {};
  for (const [topic, [r, n]] of Object.entries(tally)) if (n) w[topic] = 2 - r / n;
  return w;
}

function chapterWeights(pool) {
  if (!deck.share) return {};
  const groupOf = {};
  deck.share.forEach(([chs], i) => chs.forEach(ch => (groupOf[ch] = i)));
  const sizes = {};
  for (const c of pool) { const g = groupOf[chnum(c)]; if (g !== undefined) sizes[g] = (sizes[g] || 0) + 1; }
  const raw = {};
  deck.share.forEach(([chs, share], i) => { if (sizes[i]) chs.forEach(ch => (raw[ch] = share / sizes[i])); });
  const mean = pool.reduce((s, c) => s + (raw[chnum(c)] ?? 1), 0) / pool.length;
  const out = {};
  for (const [ch, w] of Object.entries(raw)) out[ch] = w / mean;
  return out;
}

function weightedChoice(items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[Math.floor(Math.random() * items.length)];
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

function pick(pool) {
  const turn = prog.turn, states = prog.cards;
  const tw = topicWeights(pool), cw = settings.mix ? chapterWeights(pool) : {};
  const due = pool.filter(c => states[c.id] && states[c.id].box === 0 && turn - states[c.id].last >= Math.min(GAP[0], pool.length - 1));
  if (due.length && Math.random() < 0.6) return due.reduce((a, b) => (states[a.id].last <= states[b.id].last ? a : b));

  const recent = pool.length > 3 ? new Set(prog.recent.slice(-Math.min(COOLDOWN, Math.floor(pool.length / 3)))) : new Set();
  let avail = pool.filter(c => !recent.has(c.id));
  if (!avail.length) avail = pool;
  const fresh = avail.filter(c => !states[c.id]);
  const review = avail.filter(c => states[c.id]);

  const learning = pool.filter(c => states[c.id] && states[c.id].box <= 1).length;
  const pNew = learning < 15 ? 0.6 : learning < 30 ? 0.4 : 0.2;
  if (fresh.length && (!review.length || Math.random() < pNew)) {
    if (!settings.mix) return [...fresh].sort(courseOrder)[0];
    return weightedChoice(fresh, fresh.map(c => (cw[chnum(c)] ?? 1) * (tw[c.topic] ?? 1)));
  }
  return weightedChoice(review, review.map(c => {
    const st = states[c.id];
    const ready = Math.min(2, (turn - st.last) / GAP[st.box]);
    return BASE[st.box] * Math.max(ready, 0.02) * (cw[chnum(c)] ?? 1) * (tw[c.topic] ?? 1);
  }));
}

function record(card, right) {
  const st = prog.cards[card.id] ||= { box: 0, right: 0, wrong: 0, last: 0 };
  const first = st.right + st.wrong === 0;
  if (right) { st.right++; st.box = first ? FIRST_TRY_BOX : Math.min(BASE.length - 1, st.box + 1); }
  else { st.wrong++; st.box = 0; }
  st.last = prog.turn;
}

function statusTag(st) {
  if (!st) return `<span class="tag new">NEW</span>`;
  if (st.box === 0) return `<span class="tag missed">MISSED BEFORE</span>`;
  if (st.box >= MASTERED) return `<span class="tag mastered">MASTERED</span>`;
  return `<span class="tag review">REVIEW</span>`;
}

// ---------------------------------------------------------------- views

const esc = s => String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const unitLabel = u => `${deck.unit === "Ch." ? "Ch." : deck.unit} ${u}`;

function deckStats(d) {
  const p = store.get(progKey(d.key), emptyProg());
  const states = Object.values(p.cards);
  return { seen: states.length, mastered: states.filter(s => s.box >= MASTERED).length };
}

function home() {
  deck = null; current = null; setView("home");
  app.innerHTML = `
    <h1>Midterm flashcards</h1>
    <p class="muted">Inha University in Tashkent · Fall 2026. Cards are written from the professors' own study guides.
    Your progress is saved in this browser only.</p>
    ${decks.map(d => {
      const s = deckStats(d);
      return `<button class="card deck" data-deck="${d.key}">
        <div class="top"><h2>${esc(d.title)}</h2><span class="meta">${d.count} cards</span></div>
        <div class="meta">${esc(d.subtitle)}</div>
        <div class="meta">${esc(d.exam)}</div>
        <div class="bar"><span style="width:${pct(s.seen, d.count)}%"></span></div>
        <div class="meta" style="margin-top:6px">${s.seen} seen · ${s.mastered} mastered</div>
      </button>`;
    }).join("")}
    <div class="keys">Keyboard: <kbd>1</kbd>–<kbd>${decks.length}</kbd> opens a deck, in the order shown</div>
    <footer>Not official course material: unofficial study aid made by students, checked against each guide but it can still be wrong.
    Questions and fixes: <a href="https://github.com/kamol1dn/dlcv-midterm-quiz">GitHub</a>.</footer>`;
  app.querySelectorAll("[data-deck]").forEach(b => (b.onclick = () => openDeck(b.dataset.deck)));
  history.replaceState(null, "", location.pathname);
}

async function openDeck(key) {
  deck = decks.find(d => d.key === key);
  if (!deck) return home();
  setView("loading");
  app.innerHTML = `<p class="muted">Loading ${esc(deck.title)}…</p>`;
  cards = await (await fetch(`decks/${key}.json`)).json();
  prog = store.get(progKey(key), emptyProg());
  settings = { units: [], mix: false, missed: false, starred: true, ...store.get(setKey(key), {}) };  // ★ on by default
  location.hash = key;
  setup();
}

function setup() {
  current = null; setView("setup");
  const all = units();
  const states = prog.cards;
  const rows = all.map(([u, chapter]) => {
    const cs = cards.filter(c => unitOf(c) === u);
    const sts = cs.map(c => states[c.id]).filter(Boolean);
    const r = sts.reduce((a, s) => a + s.right, 0), n = sts.reduce((a, s) => a + s.right + s.wrong, 0);
    return `<tr><td>${esc(chapter)}</td>
      <td class="num">${cs.length}</td><td class="num">${sts.length}</td>
      <td class="num">${sts.filter(s => s.box >= MASTERED).length}</td><td class="num">${n ? pct(r, n) + "%" : "–"}</td></tr>`;
  }).join("");
  const missedCount = cards.filter(c => states[c.id] && states[c.id].box <= 1).length;
  const starCount = cards.filter(c => c.star).length;
  app.innerHTML = `
    <button class="btn link" id="back">← All decks</button>
    <h1>${esc(deck.title)}</h1>
    <p class="muted">${esc(deck.subtitle)} · ${esc(deck.exam)}</p>
    <div class="card">
      <h2>What to drill</h2>
      <p class="meta">Tap ${deck.unit === "Ch." ? "chapters" : deck.unit.toLowerCase() + "s"} to pick some, or leave all off for everything.</p>
      <div class="row">${all.map(([u]) => `<button class="chip" data-unit="${u}" aria-pressed="${settings.units.includes(u)}">${esc(unitLabel(u))}</button>`).join("")}</div>
      <div class="row" style="margin-top:14px">
        <button class="chip" id="order" aria-pressed="${!settings.mix}">In course order</button>
        <button class="chip" id="mix" aria-pressed="${settings.mix}">Random mix</button>
        <button class="chip" id="missed" aria-pressed="${settings.missed}">Only missed (${missedCount})</button>
        ${starCount ? `<button class="chip" id="starred" aria-pressed="${settings.starred}">★ Only prof-stressed (${starCount})</button>` : ""}
      </div>
      <p class="meta" style="margin-top:10px">Course order teaches from the first idea to the last. Random mix spreads cards by
      how much of the exam each part covers: best for the last drill before the exam.</p>
      <button class="btn primary" id="start" style="margin-top:4px">Start</button>
      <div class="keys"><kbd>Enter</kbd> start · <kbd>o</kbd> course order · <kbd>m</kbd> mix · <kbd>x</kbd> only missed${cards.some(c => c.star) ? " · <kbd>s</kbd> ★ only" : ""} · <kbd>Esc</kbd> back</div>
    </div>
    ${deck.practice ? `<div class="card">
      <h2>Practice open questions</h2>
      <p class="meta">${deck.practice} exam-style questions with worked solutions. Answer on paper first, then reveal the solution and mark yourself.</p>
      <button class="btn" id="practice">Open practice questions</button>
      <div class="keys"><kbd>p</kbd> practice</div>
    </div>` : ""}
    <div class="card">
      <h2>Progress</h2>
      <table><thead><tr><th></th><th class="num">cards</th><th class="num">seen</th><th class="num">mastered</th><th class="num">right</th></tr></thead>
      <tbody>${rows}</tbody></table>
      ${weakTopics()}
      <button class="btn link" id="reset" style="margin-top:8px">Reset progress for this deck</button>
    </div>`;
  app.querySelector("#back").onclick = home;
  app.querySelectorAll("[data-unit]").forEach(b => (b.onclick = () => {
    const u = b.dataset.unit;
    settings.units = settings.units.includes(u) ? settings.units.filter(x => x !== u) : [...settings.units, u];
    b.setAttribute("aria-pressed", settings.units.includes(u)); store.set(setKey(deck.key), settings);
  }));
  app.querySelector("#order").onclick = () => { settings.mix = false; store.set(setKey(deck.key), settings); setup(); };
  app.querySelector("#mix").onclick = () => { settings.mix = true; store.set(setKey(deck.key), settings); setup(); };
  app.querySelector("#missed").onclick = () => { settings.missed = !settings.missed; store.set(setKey(deck.key), settings); setup(); };
  app.querySelector("#starred")?.addEventListener("click", () => { settings.starred = !settings.starred; store.set(setKey(deck.key), settings); setup(); });
  app.querySelector("#start").onclick = start;
  app.querySelector("#practice")?.addEventListener("click", () => openPractice());
  app.querySelector("#reset").onclick = () => {
    if (confirm(`Wipe all progress for ${deck.title}? This can't be undone.`)) { prog = emptyProg(); store.remove(progKey(deck.key)); setup(); }
  };
}

function weakTopics() {
  const tw = topicWeights(cards), weak = [];
  for (const [topic, w] of Object.entries(tw)) {
    const tries = cards.filter(c => c.topic === topic && prog.cards[c.id])
      .reduce((a, c) => a + prog.cards[c.id].right + prog.cards[c.id].wrong, 0);
    if (tries >= 3 && w > 1) weak.push([w, topic]);
  }
  if (!weak.length) return "";
  weak.sort((a, b) => b[0] - a[0]);
  return `<p class="meta" style="margin:12px 0 4px">Weakest topics</p>` +
    weak.slice(0, 8).map(([w, t]) => `<div class="small">${100 - Math.round(100 * (w - 1))}% · ${esc(t)}</div>`).join("");
}

function poolNow() {
  let pool = settings.units.length ? cards.filter(c => settings.units.includes(unitOf(c))) : cards;
  if (settings.missed) pool = pool.filter(c => prog.cards[c.id] && prog.cards[c.id].box <= 1);
  if (settings.starred && cards.some(c => c.star)) pool = pool.filter(c => c.star);
  return pool;
}

function start() {
  if (!poolNow().length) { alert(settings.missed ? "Nothing missed here. Turn off \"Only missed\"." : "No cards for that choice."); return; }
  session = { n: 0, right: 0, masteredBefore: Object.values(prog.cards).filter(s => s.box >= MASTERED).length };
  next();
}

function next() {
  const pool = poolNow();
  if (!pool.length) return summary();
  const card = pick(pool);
  const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
  current = { card, order, tag: statusTag(prog.cards[card.id]), done: false, before: prog.cards[card.id] ? { ...prog.cards[card.id] } : null };
  drawCard();
}

function drawCard() {
  setView("play");
  const { card, order, tag } = current;
  const states = prog.cards;
  const seen = cards.filter(c => states[c.id]).length, mastered = cards.filter(c => states[c.id] && states[c.id].box >= MASTERED).length;
  app.innerHTML = `
    <div class="top"><button class="btn link" id="quit">← Stop</button><span class="meta" id="sess">session ${session.n} · ${session.right} right</span></div>
    <div class="card enter">
      <div class="top"><span class="meta">${esc(card.chapter)} · ${esc(card.topic)}</span><span>${card.star ? `<span class="tag star" title="The professor stressed this in the lecture">★ PROF STRESSED</span> ` : ""}${tag}</span></div>
      <div class="question">${esc(card.q)}</div>
      ${order.map((idx, pos) => `<button class="choice" data-pos="${pos}"><span class="key">${LETTERS[pos]}</span><span>${esc(card.choices[idx])}</span></button>`).join("")}
      <div id="feedback"></div>
      <div class="keys"><kbd>a</kbd>–<kbd>d</kbd> answer · <kbd>Enter</kbd> show / next · <kbd>k</kbd> mis-tap · <kbd>Esc</kbd> stop</div>
    </div>
    <p class="meta">${seen}/${cards.length} seen · ${mastered} mastered</p>
    <div class="dock" id="dock"><div class="dock-inner"><button class="btn wide" id="show">Don't know, show me</button></div></div>`;
  app.querySelector("#quit").onclick = summary;
  app.querySelectorAll(".choice").forEach(b => (b.onclick = () => answer(+b.dataset.pos)));
  app.querySelector("#show").onclick = () => answer(null);
  window.scrollTo(0, 0);
}

// Show the result in place: no re-render, so the page doesn't jump and the dock's Next stays under the thumb.
function reveal(chosen) {
  const { card, order } = current;
  const right = chosen !== null && order[chosen] === 0;
  app.querySelectorAll(".choice").forEach((b, pos) => {
    b.disabled = true;
    b.classList.add(order[pos] === 0 ? "right" : pos === chosen ? "wrong" : "dim");
  });
  app.querySelector("#sess").textContent = `session ${session.n} · ${session.right} right`;
  const fb = app.querySelector("#feedback");
  fb.innerHTML = `<div class="why">${esc(card.why)}${card.source ? `<div class="meta" style="margin-top:6px">${esc(card.source)}</div>` : ""}${card.star_note ? `<div class="meta star-note">★ ${esc(card.star_note)}</div>` : ""}</div>`;
  const cls = right ? "good" : chosen === null ? "show" : "bad";
  const head = right ? "Correct" : `${chosen === null ? "Answer" : "Wrong, it's"} ${LETTERS[order.indexOf(0)]}`;
  const dock = app.querySelector("#dock");
  dock.className = `dock ${cls}`;
  dock.innerHTML = `<div class="dock-inner"><div class="verdict ${cls}">${head}</div>
    <div class="dock-row">${chosen !== null && !right ? `<button class="btn" id="typo">Mis-tap, I knew it</button>` : ""}<button class="btn primary wide" id="next">Next</button></div></div>`;
  // A quick second tap on the same spot ("show me", then Next) shouldn't skip the card unread.
  const readyAt = performance.now() + 300;
  const guard = fn => () => { if (performance.now() >= readyAt) fn(); };
  dock.querySelector("#next").onclick = guard(next);
  dock.querySelector("#typo")?.addEventListener("click", guard(typo));
  if (!right && navigator.vibrate) navigator.vibrate(30);
  fb.firstElementChild.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function answer(pos) {
  if (current.done) return;
  const right = pos !== null && current.order[pos] === 0;
  prog.turn++;
  prog.recent = [...prog.recent, current.card.id].slice(-50);
  record(current.card, right);
  store.set(progKey(deck.key), prog);
  session.n++; session.right += right;
  current.done = true; current.chosen = pos;
  reveal(pos);
}

function typo() {
  const { card, before } = current;
  if (before) prog.cards[card.id] = before; else delete prog.cards[card.id];
  record(card, true);
  store.set(progKey(deck.key), prog);
  session.right++;
  next();
}

function summary() {
  if (!session || !session.n) { session = null; return setup(); }
  current = null; setView("summary");
  const mastered = Object.values(prog.cards).filter(s => s.box >= MASTERED).length;
  app.innerHTML = `
    <h1>Session done</h1>
    <div class="card">
      <p><b>${session.n}</b> cards · <b>${session.right}</b> right (${pct(session.right, session.n)}%)</p>
      <p class="muted">Mastered ${mastered}/${cards.length} (+${mastered - session.masteredBefore}). Saved on this device.</p>
      <div class="row"><button class="btn primary" id="again">Keep going</button><button class="btn" id="menu">Deck menu</button></div>
      <div class="keys"><kbd>Enter</kbd> keep going · <kbd>Esc</kbd> deck menu</div>
    </div>`;
  session = null;
  app.querySelector("#again").onclick = start;
  app.querySelector("#menu").onclick = setup;
}

// ---------------------------------------------------------------- practice (open questions)

let practice = null;  // { items, i, shown, marks }
const practiceKey = k => `mq:${k}:practice`;

// Just enough markdown for the worked solutions: code fences, tables, **bold**, `code`, paragraphs.
function md(text) {
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const out = []; const lines = text.split("\n"); let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.trim().startsWith("```")) {
      const buf = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) buf.push(lines[i++]);
      i++; out.push(`<pre>${esc(buf.join("\n"))}</pre>`); continue;
    }
    if (l.trim().startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(lines[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const body = rows.filter(r => !cells(r).every(c => /^:?-+:?$/.test(c) || c === ""));
      out.push(`<div class="scroll"><table>${body.map((r, j) => `<tr>${cells(r).map(c => j === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</table></div>`);
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !lines[i].trim().startsWith("```") && !lines[i].trim().startsWith("|")) para.push(lines[i++]);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("");
}

async function openPractice() {
  setView("loading");
  const items = await (await fetch(`decks/${deck.key}-practice.json`)).json();
  practice = { items, i: 0, shown: false, marks: store.get(practiceKey(deck.key), {}) };
  drawPractice();
}

function drawPractice() {
  setView("practice");
  const { items, i, shown, marks } = practice, it = items[i];
  const got = items.filter(x => marks[x.id] === "got").length;
  const tag = marks[it.id] === "got" ? `<span class="meta" style="color:var(--good, #1a7f37)">got it before</span>`
    : marks[it.id] === "miss" ? `<span class="meta" style="color:var(--bad, #c62828)">missed before</span>` : `<span class="meta">new</span>`;
  app.innerHTML = `
    <div class="top"><button class="btn link" id="pback">← Deck menu</button><span class="meta">${i + 1} / ${items.length} · ${got} got it</span></div>
    <div class="card">
      <div class="meta">L${it.lecture} · ${esc(it.source)} ${tag}${it.star ? ` · <span class="star-note">★ board topic</span>` : ""}</div>
      <h2>${esc(it.title.replace(/★/g, "").replace(/\s+:/, ":"))}</h2>
      ${md(it.q)}
      ${shown ? `<div class="why">${md(it.a)}</div>` : ""}
      <div class="row" style="margin-top:12px">
        ${shown ? `<button class="btn" id="pmiss">Not yet</button><button class="btn primary" id="pgot">I got it</button>`
                : `<button class="btn primary" id="pshow">Show solution</button>`}
      </div>
      <div class="row" style="margin-top:8px"><button class="btn link" id="pprev">← Previous</button><button class="btn link" id="pnext">Next →</button></div>
      <div class="keys"><kbd>Enter</kbd> ${shown ? "I got it" : "show solution"}${shown ? " · <kbd>n</kbd> not yet" : ""} · <kbd>←</kbd>/<kbd>→</kbd> move · <kbd>Esc</kbd> back</div>
    </div>`;
  const move = d => { practice.i = (practice.i + d + items.length) % items.length; practice.shown = false; drawPractice(); window.scrollTo(0, 0); };
  const mark = m => { marks[it.id] = m; store.set(practiceKey(deck.key), marks); move(1); };
  app.querySelector("#pback").onclick = setup;
  app.querySelector("#pprev").onclick = () => move(-1);
  app.querySelector("#pnext").onclick = () => move(1);
  app.querySelector("#pshow")?.addEventListener("click", () => { practice.shown = true; drawPractice(); });
  app.querySelector("#pgot")?.addEventListener("click", () => mark("got"));
  app.querySelector("#pmiss")?.addEventListener("click", () => mark("miss"));
}

// Keyboard, CLI style: every screen can be driven without the mouse. Held keys don't repeat.
document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const k = e.key.toLowerCase();
  const tap = sel => { const b = app.querySelector(sel); if (b) { e.preventDefault(); b.click(); } };
  const go = k === "enter" || k === " ";
  if (view === "home") {
    const i = parseInt(k, 10);
    if (i >= 1 && i <= decks.length) openDeck(decks[i - 1].key);
  } else if (view === "setup") {
    const toggles = { o: "#order", m: "#mix", x: "#missed", s: "#starred" };
    if (go) tap("#start");
    else if (k === "escape" || k === "backspace") tap("#back");
    else if (toggles[k]) tap(toggles[k]);
    else if (k === "p") tap("#practice");
  } else if (view === "practice") {
    if (k === "escape" || k === "backspace") tap("#pback");
    else if (k === "arrowright") tap("#pnext");
    else if (k === "arrowleft") tap("#pprev");
    else if (go) tap(practice.shown ? "#pgot" : "#pshow");
    else if (k === "n" && practice.shown) tap("#pmiss");
  } else if (view === "summary") {
    if (go) tap("#again");
    else if (k === "escape" || k === "backspace") tap("#menu");
  } else if (view === "play" && current) {
    if (k === "escape" || k === "q") return summary();
    if (!current.done) {
      const i = "abcd".indexOf(k) >= 0 ? "abcd".indexOf(k) : "1234".indexOf(k);
      if (i >= 0) answer(i);
      else if (go) { e.preventDefault(); answer(null); }
    } else if (go || k === "n" || k === "arrowright") { e.preventDefault(); next(); }
    else if (k === "k" && current.chosen !== null && current.order[current.chosen] !== 0) typo();
  }
});

window.addEventListener("hashchange", () => { const k = location.hash.slice(1); if (k && (!deck || deck.key !== k)) openDeck(k); else if (!k) home(); });

(async () => {
  try {
    decks = await (await fetch("decks/index.json")).json();
  } catch {
    app.innerHTML = `<p>Couldn't load the decks. Check your connection and reload.</p>`;
    return;
  }
  const k = location.hash.slice(1);
  if (k && decks.some(d => d.key === k)) openDeck(k); else home();
})();
