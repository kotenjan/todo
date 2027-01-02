// Chat s historií, stejný v kalendáři, úkolech, financích i receptech. Historii drží server (chatlog.py), stránka ji jen ukazuje.
// Stránka má formulář #new s políčkem #text a barvy v :root.
function makeChat({examples, body = () => ({}), url = p => p, done = () => {}, refresh = () => {}, undo, cards = () => [], failed = () => null, photos = () => [], reload = true}) {
  document.head.append(Object.assign(document.createElement('style'), {textContent: `
#new { position:relative; }
#talk { flex:none; position:relative; display:grid; place-items:center; width:44px; height:48px; margin-right:-4px; padding:0; border-radius:50%; color:var(--dim); }
#talk svg { width:25px; height:25px; }
#talk.new::after { content:""; position:absolute; top:9px; right:6px; width:10px; height:10px; border-radius:50%; background:#5aa9ff; border:2px solid var(--bg); box-sizing:content-box; }
#chat { position:absolute; left:0; right:0; bottom:100%; z-index:5; display:flex; flex-direction:column; max-height:calc(var(--vh, 100dvh) * .62); border-top:1px solid var(--line); border-radius:22px 22px 0 0; background:#16191f; box-shadow:0 -12px 40px #000a; animation:chat-up .18s ease-out; }
@keyframes chat-up { from { transform:translateY(24px); opacity:0; } }
#chat header { flex:none; display:flex; align-items:center; gap:4px; padding:8px 8px 6px 20px; border:0; }
#chat header b { flex:1; font-size:17px; }
#chat header button { min-width:44px; min-height:44px; padding:0 12px; color:var(--dim); font-size:14px; font-weight:600; text-align:center; }
#chat header .x { font-size:18px; }
#talks { position:relative; flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; display:flex; flex-direction:column; gap:8px; padding:4px 12px 12px; }
#talks > * { flex:none; }
#talks .when { align-self:center; padding:8px 0 2px; color:var(--dim); font-size:13px; }
#talks .bub { max-width:86%; padding:10px 15px; border-radius:20px 20px 20px 6px; background:#262b34; align-self:flex-start; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; -webkit-user-select:text; }
#talks .bub.me { align-self:flex-end; border-radius:20px 20px 6px 20px; background:var(--fg); color:var(--bg); }
#talks .bub.bad { box-shadow:inset 0 0 0 1px var(--red); }
#talks .bub a { color:#8ec5ff; }
#talks .bub small { display:block; margin-top:4px; color:var(--dim); font-size:13px; }
#talks .do { display:flex; flex-wrap:wrap; gap:8px; margin:0; }
#talks .do button, #talks .try { min-height:44px; padding:8px 16px; border-radius:20px; background:var(--field); border:1px solid var(--line); font-size:15px; font-weight:600; }
#talks .try { align-self:flex-start; font-weight:400; text-align:left; }
#talks .chat-wait::before { content:"•••"; letter-spacing:3px; animation:chat-dots 1.2s infinite; }
@keyframes chat-dots { 50% { opacity:.25; } }
body.typing #new { padding-bottom:10px; }
body.typing dialog { margin-top:12px; max-height:calc(var(--vh) - 24px); overflow-y:auto; }
@media (prefers-reduced-motion:reduce) { #chat, #talks .chat-wait::before { animation:none; } }`}));

  const $ = s => document.querySelector(s), form = $('#new'), text = $('#text');
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); e.className = cls; if (tag === 'button') e.type = 'button'; e.append(...kids.filter(k => k != null)); return e; };
  const button = (label, action, cls = '') => { const b = el('button', cls, label); b.onclick = action; return b; };
  const store = (key, value) => { try { return value === undefined ? JSON.parse(localStorage.getItem(key)) : localStorage.setItem(key, JSON.stringify(value)); } catch { return null; } };
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const GONE = 'Zpráva se neodeslala, appka neodpovídá. Zkontroluj připojení.';
  let list = [], running = 0, undoable = null, undone = null, spent = null, drawn = '', version;
  let lost = store('unsent') ?? []; // zprávy, které na server nedošly
  const bodies = new Map(); // celé zprávy i s fotkami, aby šly poslat znovu
  const keepUnsent = () => store('unsent', lost.map(m => ({...m, state: 'failed', reply: m.reply || GONE}))); // kdyby se okno zavřelo dřív, než zpráva odejde
  const write = value => { text.value = value; store('draft', value); }; // rozepsaná zpráva přežije zavření appky

  const talk = button('', () => show(sheet.hidden));
  talk.id = 'talk';
  talk.setAttribute('aria-label', 'Historie chatu');
  talk.innerHTML = '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M20 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3v4l5-4h8a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1z"/><path d="M8 9h8M8 12.5h5"/></svg>';
  const wipe = button('Smazat historii', async () => {
    if (!wipe.sure) { wipe.sure = Date.now(); wipe.textContent = 'Opravdu smazat?'; setTimeout(calm, 4000); return; }
    if (Date.now() - wipe.sure < 600) return; // dvojité klepnutí není odpověď
    calm();
    if (await forget({})) { lost = []; keepUnsent(); draw(); }
  });
  const calm = () => { wipe.sure = false; wipe.textContent = 'Smazat historii'; };
  const close = button('✕', () => show(false), 'x');
  close.setAttribute('aria-label', 'Zavřít chat');
  const talks = el('div', '');
  talks.id = 'talks';
  talks.setAttribute('role', 'log');
  const sheet = el('section', '', el('header', '', el('b', '', 'Chat'), wipe, close), talks);
  sheet.id = 'chat';
  sheet.hidden = true;
  sheet.setAttribute('aria-label', 'Chat');
  form.prepend(sheet, talk);

  function show(open) {
    sheet.hidden = !open;
    talk.setAttribute('aria-expanded', open);
    calm();
    if (open) { draw(); latest(); if (!running) sync().then(() => follow()); }
    mark();
  }
  // Poslední zpráva i s odpovědí; když se nevejde celá, je vidět od začátku.
  const latest = () => { talks.scrollTop = ([...talks.querySelectorAll('.me')].at(-1)?.offsetTop ?? 0) - 8; };
  function mark() {
    const last = list.findLast(m => m.state !== 'wait')?.id ?? null;
    if (!sheet.hidden) store('seen', last);
    talk.classList.toggle('new', !!last && last !== store('seen'));
  }

  const time = m => m.state === 'wait' ? Infinity : +new Date(m.at); // na co se čeká, je vždycky dole
  const all = () => [...list, ...lost.filter(m => !list.some(o => o.id === m.id))].sort((a, b) => time(a) - time(b) || 0);
  function links(s) {
    return s.split(/(https?:\/\/[^\s"„“<>]*[^\s"„“<>.,;:!?)])/).map((part, i) => i % 2 ? Object.assign(el('a', '', part), {href: part, target: '_blank', rel: 'noopener'}) : part);
  }
  function day(at) {
    const d = new Date(at), n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
    return (n === 0 ? 'Dnes' : n === 1 ? 'Včera' : d.toLocaleDateString('cs-CZ', {weekday: 'long', day: 'numeric', month: 'long'})) + ' ' + d.toLocaleTimeString('cs-CZ', {hour: 'numeric', minute: '2-digit'});
  }
  function answer(m, first) {
    if (m.state === 'wait') {
      const note = m !== first ? 'Přijde na řadu po předchozí zprávě.' : Date.now() - new Date(m.at) < 7000 ? null
        : list.includes(m) ? 'Pracuje na tom. Okno můžeš zavřít, odpověď tu počká.' : 'Zpráva ještě neodešla, čeká na spojení.';
      const dots = el('div', 'bub chat-wait', note && el('small', '', note));
      dots.setAttribute('aria-label', 'Claude pracuje');
      return [dots];
    }
    const out = [el('div', m.state === 'done' ? 'bub' : 'bub bad', ...links(m.reply || 'Hotovo.')), ...cards(m)], acts = [];
    if (m.state !== 'done') {
      if (!m.photos || bodies.has(m.id)) acts.push(button('Zkusit znovu', () => run(m)));
      else out.push(el('small', 'when', 'Fotky přidej prosím znovu.'));
      acts.push(failed(m));
    } else if (m.id === undoable) {
      const back = button('Vrátit', async () => { back.disabled = true; const ok = await undo(); if (ok != null) { undoable = null; if (ok) undone = m.id; else spent = m.id; } draw(true); }); // null: server neodpověděl
      back.disabled = running > 0;
      acts.push(back);
    }
    else if (m.id === undone) out.push(el('small', 'when', 'Vráceno ✓'));
    else if (m.id === spent) out.push(el('small', 'when', 'Tohle už vrátit nejde.'));
    if (acts.some(Boolean)) out.push(el('div', 'do', ...acts));
    return out;
  }
  function draw(force) {
    mark();
    if (sheet.hidden) return;
    const messages = all(), first = messages.find(m => m.state === 'wait'), slow = first && Date.now() - new Date(first.at) > 7000;
    const look = JSON.stringify([new Date().toDateString(), messages, undoable, undone, spent, slow, list.includes(first), running > 0]);
    if (look === drawn && !force) return;
    drawn = look;
    const low = talks.scrollHeight - talks.scrollTop - talks.clientHeight < 80;
    let last = 0;
    talks.replaceChildren(...messages.flatMap(m => {
      const at = +new Date(m.at), when = at - last > 36e5 ? [el('div', 'when', day(m.at))] : []; // čas po každé delší pauze
      last = at;
      const shots = m.photos ? '📷 ' + m.photos + (m.photos === 1 ? ' fotka' : m.photos < 5 ? ' fotky' : ' fotek') : '';
      return [...when, el('div', 'bub me', [m.text, shots].filter(Boolean).join('\n')), ...answer(m, first)];
    }));
    if (!messages.length) talks.append(el('p', 'when', 'Napiš, co chceš. Třeba:'), ...examples.map(x => button(x, () => { write(x); text.focus(); }, 'try')));
    wipe.hidden = !messages.length;
    if (low) latest();
  }

  async function forget(what) {
    try {
      const r = await fetch('/forget', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(what)});
      if (!r.ok) return false;
      list = (await r.json()).messages;
      return true;
    } catch { return false; }
  }
  async function sync() {
    try {
      const r = await fetch('/history');
      if (!r.ok) return false;
      const got = await r.json();
      list = got.messages;
      version ??= got.version;
      // Nová verze stránky: otevřené okno se samo načte znovu, jen ne uprostřed práce.
      if (reload && got.version !== version && !running && sheet.hidden && !text.value && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea:not(#text), select')) location.reload();
      const kept = lost.filter(m => !list.some(o => o.id === m.id));
      if (kept.length !== lost.length) { lost = kept; keepUnsent(); }
      draw();
      return true;
    } catch { return false; }
  }
  // Čeká, dokud Claude neodpoví na zprávu, která už je na serveru, i když se mezitím spojení přerušilo.
  async function follow(id) {
    let waited = false;
    while (list.some(m => m.state === 'wait' && (!id || m.id === id))) { waited = true; await pause(2000); await sync(); draw(); }
    if (waited) refresh();
  }

  async function run(m) {
    running++;
    const {id} = m, content = bodies.get(id) ?? {...m.context, message: m.text};
    const mine = {id, text: m.text, photos: m.photos, context: m.context, at: new Date().toISOString(), state: 'wait', reply: ''};
    list = list.filter(o => o.id !== id);
    lost = [...lost.filter(o => o.id !== id), mine];
    keepUnsent();
    show(true);
    const slow = setInterval(async () => { await Promise.race([sync(), pause(2000)]); draw(); }, 7500); // došla zpráva na server?
    let out = null, why = GONE;
    try {
      const r = await fetch(url('/chat'), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...content, id})});
      if (r.ok) out = await r.json(); else why = 'Tuhle zprávu server nepřijal.';
    } catch {}
    // Co je na serveru, platí. Po výpadku signálu to ještě chvíli zkouší, odpověď tam mohla vzniknout.
    let reached = await sync();
    for (let n = 0; !reached && !out && n < 4; n++) { await pause(2500); reached = await sync(); }
    clearInterval(slow);
    if (out) {
      if (out.made > 0 && undo) undoable = id;
      done(out, m);
    }
    if (list.some(o => o.id === id)) { await follow(id); if (!out) refresh(); }
    if (!list.some(o => o.id === id)) {
      Object.assign(mine, out ? {state: out.ok ? 'done' : 'failed', reply: out.reply} : {state: 'failed', reply: why});
      keepUnsent();
    } else if (list.find(o => o.id === id).state === 'done') bodies.delete(id);
    if (!reached && !out) { const again = setInterval(async () => { if (await sync()) { clearInterval(again); follow(); } }, 5000); } // až se spojení vrátí, ukáže se, jestli zpráva přece jen došla
    running--;
    if (!running) follow(); // na zprávu z jiného okna by jinak nikdo nečekal
    if (sheet.hidden && all().find(o => o.id === id)?.state === 'failed') show(true);
    draw(true);
  }
  function ask(message) {
    const extra = photos(), context = body(), id = crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
    if (extra.length) bodies.set(id, {...context, message, images: extra});
    return run({id, text: message, photos: extra.length, context});
  }
  function submit() {
    if ($('#send').disabled) return; // stránka ještě zmenšuje fotky
    const message = text.value.trim();
    if (!message && !photos(true).length) return;
    write('');
    ask(message);
  }

  text.value ||= store('draft') ?? '';
  text.addEventListener('input', () => write(text.value));
  form.addEventListener('submit', e => { e.preventDefault(); submit(); });
  text.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) show(false); });
  document.addEventListener('click', e => { if (!sheet.hidden && !form.contains(e.target)) show(false); }, true); // klepnutí do appky chat zavře
  // iOS stránku pod klávesnicí nezmenší, jen ji posune a kus pole nechá schovaný. Výška se proto nastavuje tady.
  const view = window.visualViewport;
  function fit() {
    if (view.scale > 1.01) return; // přiblíženo prsty, to není klávesnice
    const typing = view.height < document.documentElement.clientHeight - 100, began = typing && !document.body.classList.contains('typing');
    document.documentElement.style.setProperty('--vh', view.height + 'px');
    document.body.style.height = typing ? view.height + 'px' : '';
    document.body.classList.toggle('typing', typing);
    if (began && document.activeElement?.closest('dialog')) document.activeElement.scrollIntoView({block: 'nearest'});
    window.scrollTo(0, 0);
  }
  if (view) { fit(); view.addEventListener('resize', fit); view.addEventListener('scroll', fit); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !running) sync().then(() => follow()); });
  sync().then(() => follow());
  return {ask, draw: () => draw(true), changed() { undoable = null; draw(); }, // stránka změnila něco sama a „Vrátit“ by teď vrátilo tohle
     drop: async m => { lost = lost.filter(o => o.id !== m.id); keepUnsent(); await forget({id: m.id}); draw(true); }, hide: () => show(false), arrived: async m => { await sync(); follow(); return list.some(o => o.id === m.id && o.state !== 'failed'); }, get busy() { return running > 0; }};
}
