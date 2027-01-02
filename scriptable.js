// Stránky /widget úkolů, kalendáře a financí. Náhled kreslí přímo skript widgetu z opravdových dat, tady je jen náhrada za Scriptable.
document.head.append(Object.assign(document.createElement('style'), {textContent: `
.stack { display:flex; min-width:0; box-sizing:border-box; }
.column { flex-direction:column; }
.column > * { flex-shrink:0; }
.stack span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:pre; line-height:normal; }
.stack .lines { display:-webkit-box; -webkit-box-orient:vertical; white-space:pre-wrap; overflow-wrap:anywhere; }
.ring { position:relative; justify-content:center; align-items:center; }
.ring > i { position:absolute; inset:0; border-radius:50%; }
.widget { justify-content:center; width:338px; height:158px; margin:0 auto; border-radius:24px; overflow:hidden; }
`}));

const px = n => n + 'px';
class Size { constructor(width, height) { Object.assign(this, {width, height}); } }
class Color { constructor(hex, alpha = 1) { this.hex = hex; this.css = hex + Math.round(alpha * 255).toString(16).padStart(2, '0'); } }
const font = weight => size => `${weight} ${size}px system-ui`;
const Font = {lightSystemFont: font(300), systemFont: font(400), mediumSystemFont: font(500), semiboldSystemFont: font(600), boldSystemFont: font(700)};

class Stack {
  constructor() { this.el = document.createElement('div'); this.el.className = 'stack'; }
  put(el) { this.el.append(el); return el; }
  set backgroundColor(color) { this.el.style.background = color.css; }
  set cornerRadius(radius) { this.el.style.borderRadius = px(radius); this.el.style.overflow = 'hidden'; }
  set spacing(length) { this.el.style.gap = px(length); }
  set size({width, height}) { if (width) this.el.style.flex = '0 0 auto'; if (width) this.el.style.width = px(width); if (height) this.el.style.height = px(height); }
  layoutVertically() { this.el.classList.add('column'); }
  topAlignContent() { this.el.style.alignItems = 'flex-start'; }
  centerAlignContent() { this.el.style.alignItems = 'center'; }
  bottomAlignContent() { this.el.style.alignItems = 'flex-end'; }
  setPadding(top, left, bottom, right) { this.el.style.padding = [top, right, bottom, left].map(px).join(' '); }
  setAction() {}
  addStack() { const stack = new Stack(); this.put(stack.el); return stack; }
  addSpacer(length) { // pružná mezera má na iPhonu aspoň 8 bodů; flex-basis by Safari nezapočítal do šířky bubliny
    const side = this.el.classList.contains('column') ? 'height' : 'width';
    this.put(document.createElement('i')).style.cssText = length ? `flex:none; ${side}:${length}px` : 'flex:1 0 8px';
  }
  addText(string) {
    const el = this.put(document.createElement('span'));
    el.textContent = string;
    return {
      set font(font) { el.style.font = font; }, set textColor(color) { el.style.color = color.css; }, set minimumScaleFactor(factor) { el.least = factor; },
      set lineLimit(n) { el.classList.toggle('lines', n > 1); el.style.webkitLineClamp = n; },
    };
  }
  addProgress(value, {progressColor, trackColor, thickness}) { // jen kruh, pruh ze Scriptable widgety nepoužívají
    const ring = this.addStack(), line = ring.put(document.createElement('i'));
    ring.el.classList.add('ring');
    line.style.background = `conic-gradient(${progressColor.css} ${value}%, ${trackColor.css} 0)`;
    line.style.mask = `radial-gradient(farthest-side, #0000 calc(100% - ${thickness}px), #000 0)`;
    return ring;
  }
}
class ListWidget extends Stack { constructor() { super(); this.el.classList.add('column', 'widget'); } }


// Nakreslí widget do prvku parent. Data si skript stáhne sám, stejně jako na iPhonu.
async function draw(code, parent) {
  let widget;
  const scriptable = {Size, Color, Font, ListWidget, args: {}, config: {widgetFamily: 'medium', runsInWidget: true},
    Script: {setWidget({el}) { widget = el; }, complete() {}}, Request: class { constructor(url) { this.path = new URL(url).pathname; } async loadJSON() { return (await fetch(this.path)).json(); } }, // ani na iPhonu není chybový stav výjimka
    FileManager: {local: () => ({cacheDirectory() {}, libraryDirectory() {}, joinPath() {}, writeString() {}, fileExists() {}})}};
  await new (async () => {}).constructor(...Object.keys(scriptable), code)(...Object.values(scriptable));
  widget.role = 'img';
  widget.ariaLabel = 'Náhled widgetu';
  parent.replaceChildren(widget);
  // Když není dost výšky, ubere iPhone víceřádkovému textu řádky, a na šířku text zmenší.
  const texts = [...widget.querySelectorAll('span')], tall = () => [...widget.children].reduce((sum, part) => sum + part.getBoundingClientRect().height, 0) > 143.5;
  for (const n of [2, 1]) for (const text of texts) if (text.style.webkitLineClamp > n && tall()) text.style.webkitLineClamp = n;
  for (const text of texts) for (let size = parseFloat(text.style.fontSize), least = size * (text.least ?? 1); text.scrollWidth > text.clientWidth && size > least;) text.style.fontSize = px(size -= 0.5);
}

// Stránka má <main> na náhled a tlačítko #copy. Skript se načte předem, protože iPhone dovolí kopírovat jen hned po klepnutí.
async function showWidget(path) {
  const copy = document.querySelector('#copy'), main = document.querySelector('main');
  try {
    const r = await fetch(path);
    if (!r.ok) throw r.status;
    const code = await r.text();
    copy.disabled = false;
    copy.onclick = () => navigator.clipboard.writeText(code.replace('https://your-app.example', location.origin)).then(
      () => { copy.textContent = 'Zkopírováno ✓'; setTimeout(() => copy.textContent = 'Zkopírovat skript', 3000); },
      () => copy.textContent = 'Kopírování selhalo, zkus to znovu');
    await draw(code, main);
  } catch { main.textContent = 'Náhled se nenačetl, obnov stránku.'; }
}
