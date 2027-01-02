// Úkoly pro Scriptable. Vzhled: skupiny, karty, terminy, dnes.
const DESIGN = "skupiny";
// Parametr widgetu: 2 ukáže další skupiny nebo úkoly, název skupiny (třeba Nákup) ukáže jen ji.
const BASE = "https://your-app.example"; // stránka /widget sem doplní svoji adresu
// Hned na začátku, aby šla opravit i verze, která dál spadne.
if (!args.widgetAction) await update("// Úkoly pro Scriptable", "/widget.js");
const OPEN = BASE; // co otevře klepnutí
const SMALL = config.widgetFamily === "small";
const PARAMETER = String(args.widgetParameter ?? "").trim();
const PAGE = Number(PARAMETER) || 1;
const ONLY = PARAMETER && !Number(PARAMETER) ? PARAMETER.toLowerCase() : null;
const WIDTH = SMALL ? 67 : 75; // šířka sloupce v bodech
const ROWS = 6; // řádků v seznamu
const MAX = 5; // víc úkolů se do sloupce nevejde
const TEXT = new Color("#f2f3f5"); // barvy jako v index.html
const DIM = new Color("#989da8");
const RED = new Color("#ff7a70");
const BACK = new Color("#101216");
const INK = new Color("#101216");

// Novou verzi si skript stáhne sám a použije ji při příštím obnovení. Ikona, DESIGN, BASE a OPEN zůstanou, jak je máš.
async function update(name, path) {
  try {
    const request = new Request(BASE + path);
    request.timeoutInterval = 5;
    const code = await request.loadString();
    if (!code.startsWith(name) || !code.endsWith("Script.complete();\n")) return; // chyba serveru, nebo jen kus skriptu
    const local = FileManager.local(), fm = local.isFileStoredIniCloud(module.filename) ? FileManager.iCloud() : local;
    const old = fm.readString(module.filename);
    const head = old.slice(0, Math.max(0, old.indexOf(name))); // sem si Scriptable ukládá ikonu
    const fresh = head + code.replace(/^const (DESIGN|BASE|OPEN) = .*$/gm, line => old.match(new RegExp("^" + line.split("=")[0] + "=.*$", "m"))?.[0] ?? line);
    if (fresh !== old) fm.writeString(module.filename, fresh);
  } catch {} // bez spojení zůstane dosavadní verze
}

// Ťuknutí na ↻ spustí skript dvakrát: napřed jako akci, která ho jen spočítá, a hned potom znovu, aby vykreslil nová data.
async function load() {
  const fm = FileManager.local();
  const cache = fm.joinPath(fm.cacheDirectory(), "ukoly.json");
  if (args.widgetAction && fm.fileExists(cache)) return JSON.parse(fm.readString(cache));
  try {
    const request = new Request(BASE + "/tasks.json");
    request.timeoutInterval = 10;
    const data = await request.loadJSON();
    if (!Array.isArray(data.tasks)) throw new Error("unexpected answer");
    fm.writeString(cache, JSON.stringify(data));
    return data;
  } catch {
    return fm.fileExists(cache) ? {...JSON.parse(fm.readString(cache)), offline: true} : {problem: "Appka neodpovídá. Zkontroluj připojení."};
  }
}

const iso = days => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-");
};
const today = iso(0);
const late = t => t.due && t.due < today;
const more = n => "+" + n + (n > 4 ? " dalších" : " další");

function dueText(due) {
  if (due === today) return "dnes";
  if (due === iso(1)) return "zítra";
  const day = new Date(due + "T00:00");
  return day.toLocaleDateString("cs-CZ", due > today && due < iso(7) ? {weekday: "short"} : {day: "numeric", month: "numeric", ...(due > iso(300) && {year: "numeric"})});
}

function addLeft(stack, string, font, color, lines = 1) {
  const line = stack.addStack();
  const text = line.addText(string);
  text.font = font;
  text.textColor = color;
  text.lineLimit = lines;
  line.addSpacer();
}

function addCenter(stack, string, font, color) {
  const line = stack.addStack();
  line.size = new Size(WIDTH, 12); // bez pevné výšky by iOS název v plném sloupci zmenšil
  line.addSpacer();
  const text = line.addText(string);
  text.font = font;
  text.textColor = color;
  text.lineLimit = 1;
  text.minimumScaleFactor = 0.7; // mezery po stranách uberou místo, delší název se radši zmenší
  line.addSpacer();
}

function addDot(stack, color, size) {
  const dot = stack.addStack();
  dot.size = new Size(size, size);
  dot.cornerRadius = size / 2;
  dot.backgroundColor = color;
}

// Proužek je barevné pozadí, které vlevo vykukuje, takže je vždy vysoký jako text.
function drawBar(column, t, color, lines) {
  const bar = column.addStack();
  bar.size = new Size(WIDTH, 0);
  bar.setPadding(0, 3, 0, 0);
  bar.backgroundColor = new Color(color);
  const box = bar.addStack();
  box.layoutVertically();
  box.size = new Size(WIDTH - 3, 0);
  box.setPadding(0, 5, 0, 0);
  box.backgroundColor = BACK;
  addLeft(box, t.title, Font.semiboldSystemFont(11), TEXT, lines);
  if (t.due) addLeft(box, dueText(t.due), Font.systemFont(10), late(t) ? RED : DIM);
}

function drawCard(column, t, color, lines) {
  const box = column.addStack();
  box.layoutVertically();
  box.size = new Size(WIDTH, 0);
  box.setPadding(2, 5, 2, 3);
  box.cornerRadius = 5;
  box.backgroundColor = new Color(color);
  addLeft(box, t.title, Font.semiboldSystemFont(10), INK, lines);
  if (t.due) addLeft(box, dueText(t.due), Font.systemFont(9), INK);
}

function drawColumns(widget, groups, offline) {
  const count = SMALL ? 2 : 4;
  const row = widget.addStack();
  row.topAlignContent();
  row.spacing = 6;
  let spacing = DESIGN === "karty" ? 3 : 5;
  const columns = groups.slice((PAGE - 1) * count, PAGE * count).map(({name, color, tasks}, i) => {
    const column = row.addStack();
    column.layoutVertically();
    column.size = new Size(WIDTH, 0);
    addCenter(column, offline && i === 0 ? "OFFLINE" : name.toUpperCase(), Font.boldSystemFont(9), offline && i === 0 ? RED : new Color(color));
    // Úkol s termínem zabere dva řádky, proto se počítají řádky a ne úkoly.
    const room = DESIGN === "karty" ? 5 : 6;
    let used = 0, shown = 0;
    while (shown < tasks.length && shown < MAX && used + (tasks[shown].due ? 2 : 1) <= room - (shown < tasks.length - 1 ? 1 : 0)) used += tasks[shown++].due ? 2 : 1;
    const rest = tasks.length - shown;
    // Pod nadpisem je na úkoly 99 bodů. Vyšší obsah by iOS vystředil a tlačítko ↻ by sjelo dolů, proto se mezery zmenší podle nejplnějšího sloupce.
    spacing = Math.min(spacing, (99 - 1.23 * (11 * shown + 10 * (used - shown) + 9 * (rest > 0))) / (shown + (rest > 0)));
    for (const t of tasks.slice(0, shown)) (DESIGN === "karty" ? drawCard : drawBar)(column, t, color, tasks.length > 2 ? 1 : 2);
    if (rest) addLeft(column, more(rest), Font.systemFont(9), DIM);
    return column;
  });
  for (const column of columns) column.spacing = spacing;
  if (columns.length < count) row.addSpacer(); // plná řada by se s ní nevešla na šířku a posunula by tlačítko
}

function drawList(parent, tasks, width, skip) {
  for (const t of tasks.slice(skip, skip + ROWS)) {
    const line = parent.addStack();
    line.size = new Size(width, 18.5);
    line.centerAlignContent();
    addDot(line, new Color(t.color), 7);
    line.addSpacer(6);
    const title = line.addText(t.title);
    title.font = Font.semiboldSystemFont(11);
    title.textColor = TEXT;
    title.lineLimit = 1;
    line.addSpacer();
    if (!t.due) continue;
    const slot = line.addStack();
    slot.size = new Size(36, 0);
    slot.addSpacer();
    const due = slot.addText(dueText(t.due));
    due.font = Font.systemFont(10);
    due.textColor = late(t) ? RED : DIM;
    due.lineLimit = 1;
    due.minimumScaleFactor = 0.7; // s rokem
  }
}

function drawToday(widget, tasks, offline) {
  const now = tasks.filter(t => t.due && t.due <= today);
  const row = widget.addStack();
  row.topAlignContent();
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(SMALL ? 140 : 72, 0);
  addLeft(left, offline ? "OFFLINE" : "NA DNES", Font.boldSystemFont(9), offline ? RED : DIM);
  addLeft(left, String(now.length), Font.lightSystemFont(48), now.some(late) ? RED : TEXT);
  addLeft(left, "celkem " + tasks.length, Font.systemFont(10), DIM);
  if (SMALL) return;
  row.addSpacer(8);
  const list = row.addStack();
  list.layoutVertically();
  drawList(list, tasks, 238, (PAGE - 1) * ROWS);
}

// Kolem šipky po každém ťuknutí jednou oběhne kroužek, ve všech widgetech, protože iOS pak obnoví všechny. Otočit obrázek Scriptable neumí, změnu hodnoty kruhu ale animuje sám iOS.
function addArrow(button) {
  const fm = FileManager.local(), file = fm.joinPath(fm.libraryDirectory(), "sipka.txt"); // cache se mezi ťuknutím a vykreslením sdílet nemusí
  let taps = fm.fileExists(file) ? Number(fm.readString(file)) : 0;
  if (args.widgetAction) try { fm.writeString(file, String(++taps)); } catch {} // kvůli šipce nesmí spadnout obnovení
  // Čtyři kruhy přes sebe se po ťuknutích střídají: čeká na začátku, oběhne, zprůhlední a neviditelně se vrátí.
  // Hodnoty nejsou 0 a 100, aby to pro iOS byl pořád stejný tvar, jinak by ho mohl jen prolnout.
  let ring = button;
  if (button.addProgress) for (let i = 0; i < 4; i++) {
    const phase = (taps + i) % 4;
    ring = ring.addProgress(phase === 1 || phase === 2 ? 99.9 : 0.1, {progressColor: new Color("#c9cdd4", phase < 2 ? 1 : 0), trackColor: new Color("#262a32", 0), thickness: 1.5});
    ring.size = new Size(20, 20);
  }
  const text = ring.addText("↻");
  text.font = Font.semiboldSystemFont(11);
  text.textColor = TEXT;
}

function addNote(row, string) {
  const text = row.addText(string);
  text.font = Font.systemFont(9);
  text.textColor = DIM;
}

// Klepnutí spustí skript znovu přímo ve widgetu. Umí to Scriptable 1.8 a novější, ve starším tlačítko není.
function addRefresh(widget, note) {
  const row = widget.addStack();
  row.centerAlignContent();
  if (note) addNote(row, note);
  if (typeof row.setAction !== "function") return;
  row.addSpacer();
  const button = row.addStack();
  button.size = new Size(56, 24);
  button.backgroundColor = new Color("#262a32", 0.01); // neviditelné, drží plochu pro prst: úplně průhledná místa iOS ťuknutí neberou
  button.centerAlignContent();
  button.setAction("Obnovit", {id: "refresh"});
  button.addSpacer();
  addArrow(button);
  button.addSpacer(13);
}

function draw({groups = [], tasks = [], offline, problem}) {
  const widget = new ListWidget();
  widget.backgroundColor = BACK;
  widget.setPadding(8, 10, 7, 0); // až ke kraji sahá plocha tlačítka, aby šlo v rohu dobře trefit
  const body = widget.addStack(); // ostatní obsah má vpravo odstup
  body.layoutVertically();
  body.setPadding(0, 0, 0, 8);
  widget.url = OPEN;
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  const colors = Object.fromEntries(groups.map(g => [g.name, g.color]));
  const open = tasks
    .filter(t => !t.done && (!ONLY || t.group.toLowerCase() === ONLY))
    .map(t => ({...t, color: colors[t.group]}))
    .sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
  let note;
  const full = groups.map(g => ({...g, tasks: open.filter(t => t.group === g.name)})).filter(g => g.tasks.length);
  if (problem) addLeft(body, problem, Font.systemFont(11), DIM, 4);
  else if (!open.length) addLeft(body, "Nic nečeká" + (offline ? " · OFFLINE" : ""), Font.systemFont(11), DIM);
  else if (DESIGN === "dnes") drawToday(body, open, offline);
  else if (DESIGN === "terminy" || ONLY) {
    drawList(body, open, SMALL ? 140 : 318, (PAGE - 1) * ROWS);
    const rest = open.length - PAGE * ROWS;
    note = [rest > 0 && more(rest), offline && "OFFLINE"].filter(Boolean).join(" · ");
  }
  else drawColumns(body, full, offline);
  widget.addSpacer();
  addRefresh(widget, note);
  return widget;
}

const widget = draw(await load());
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
