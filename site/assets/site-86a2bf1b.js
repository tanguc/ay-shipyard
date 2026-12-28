// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project
// the scenes run by themselves while they are on screen. pause stops a scene where it is
(() => {
const FULL = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const NS = 'http://www.w3.org/2000/svg';
const svg = (t, c) => { const e = document.createElementNS(NS, t); if (c) e.setAttribute('class', c); return e; };
const p = (html, cls = '') => { const e = document.createElement('p'); e.className = cls; e.innerHTML = html; return e; };
const user = text => { const e = p('<span class="pr">❯</span>', 'u'); e.append(text); return e; };

class Scene {
  constructor(sel, watch) {
    this.root = document.querySelector(sel); this.stage = this.$('.stage'); this.on = true; this.seen = false; this.anims = new Set(); this.wires = []; this.skip = false;
    if (this.stage) {
      this.svg = svg('svg', 'wires'); this.svg.setAttribute('aria-hidden', 'true'); this.stage.prepend(this.svg);
      new ResizeObserver(() => this.layout()).observe(this.stage); document.fonts?.ready.then(() => this.layout());
    }
    const b = this.$('.pp');
    if (b) b.addEventListener('click', () => { this.on = !this.on; b.textContent = this.on ? 'Pause' : 'Play'; b.setAttribute('aria-pressed', String(!this.on)); this.hold(); });
    new IntersectionObserver(list => { this.seen = list.at(-1).isIntersecting; this.hold(); }, { threshold: .25 }).observe(watch ? this.$(watch) : this.stage);
  }
  get live() { return this.on && this.seen && !document.hidden; }
  hold() { this.root.classList.toggle('held', !this.live); for (const a of this.anims) this.live ? a.play() : a.pause(); }
  $(s) { return this.root.querySelector(s); }
  all(s) { return [...this.root.querySelectorAll(s)]; }
  say(html) { const e = this.$('.say'); if (e.innerHTML !== html) e.innerHTML = html; }
  // leave the running step at once
  jump() { this.skip = true; for (const a of [...this.anims]) a.finish(); }
  // time that only passes while the scene is live
  async sleep(ms) {
    let last = performance.now();
    while (ms > 0 && !this.skip) { await new Promise(r => setTimeout(r, Math.min(ms, 40))); const now = performance.now(); if (this.live) ms -= Math.min(now - last, 80); else ms = Math.max(ms, 1); last = now; }
  }
  wire(a, b, cls = '') { const g = svg('g', cls), base = svg('path', 'base'), lit = svg('path', 'lit'); g.append(base, lit); this.svg.append(g); const w = { a, b, g, base, lit, c: g.classList }; this.wires.push(w); return w; }
  layout() {
    const o = this.stage.getBoundingClientRect();
    for (const w of this.wires) {
      const A = w.a.getBoundingClientRect(), B = w.b.getBoundingClientRect(); let d;
      if (B.left >= A.right - 1) { const x1 = A.right - o.left, x2 = B.left - o.left, m = (x1 + x2) / 2, y1 = A.top + A.height / 2 - o.top, y2 = B.top + B.height / 2 - o.top; d = `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; }
      else { const x1 = A.left + A.width / 2 - o.left, x2 = B.left + B.width / 2 - o.left, y1 = A.bottom - o.top, y2 = B.top - o.top, m = (y1 + y2) / 2; d = `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${y2}`; }
      w.base.setAttribute('d', d); w.lit.setAttribute('d', d);
    }
  }
  run(e, frames, ms) { const a = e.animate(frames, { duration: ms, easing: 'linear', fill: 'both' }); this.anims.add(a); if (!this.live) a.pause(); return a.finished.finally(() => this.anims.delete(a)); }
  // a light that runs along the cable
  async send(w, ms = 360, warn = false) {
    if (this.skip) return; if (!FULL) { await this.sleep(ms); return; }
    const len = w.base.getTotalLength(); if (!len) return;
    await Promise.all([[46, 8, ''], [16, 4, 'core']].map(async ([size, width, c]) => {
      const l = Math.min(size, len * .5), e = svg('path', `lamp ${c} ${warn ? 'w' : ''}`); e.setAttribute('d', w.base.getAttribute('d')); e.style.strokeWidth = width; e.style.strokeDasharray = `${l} ${2 * len + 100}`; this.svg.append(e);
      await this.run(e, [{ strokeDashoffset: l }, { strokeDashoffset: l - len }], ms); e.remove();
    }));
  }
  async grow(w) { w.c.remove('gone', 'dim'); w.c.add('on'); if (!FULL) return; const l = w.lit.getTotalLength(), a = this.run(w.lit, [{ strokeDasharray: `0 ${l}` }, { strokeDasharray: `${l} 0` }], 450); await a; w.lit.getAnimations().forEach(x => x.cancel()); }
  flash(e) { e.classList.remove('flash'); if (!FULL) return; void e.offsetWidth; e.classList.add('flash'); }
  async type(e, text, ms = 18) { if (!FULL) { e.append(text); return; } for (const c of text) { e.append(c); await this.sleep(ms); } }
  async loop(fn) { for (;;) await fn(); }
}

// 1: the cable goes from account to account
function top() {
  const s = new Scene('#top', '.s9'), jacks = s.all('.jack'), path = n => s.$('.w-' + n), PLANS = [['Codex', 'Work', 'GPT-6.2 Sol'], ['Codex', 'Personal', 'GPT-6 Luna'], ['Copilot', 'Work', 'Sonnet 5.5'], ['Claude', 'Work', 'Opus 5.6'], ['Claude', 'Personal', 'Opus 5.6']];
  let pos = 3;
  const draw = () => {
    const x = 10 + 20 * pos, c = 16 * Math.max(0, 1 - Math.abs(x - 50) / 20), line = dy => `M50 ${dy}V${20 + dy}C${50 + c} ${120 + dy} ${x - c} ${50 + dy} ${x} ${160 + dy}V192`;
    path('shade').setAttribute('d', line(9)); path('main').setAttribute('d', line(0)); path('core').setAttribute('d', line(0)); path('plug').setAttribute('d', `M${x} 166V192`);
  };
  const show = i => { const [who, name, model] = PLANS[i]; jacks.forEach((e, k) => e.classList.toggle('on', k === i)); s.$('.cmd1').textContent = `ay-${who}-${name}`.toLowerCase(); s.$('.su').textContent = `${who}, ${name}`; s.$('.ccst b').textContent = `${who} ${name.toLowerCase()}`; s.$('.mo').textContent = model; };
  async function go(i) { show(i); const from = pos, ms = 420; for (let t = 0; FULL && t < ms; t += 16) { pos = i + (from - i) * (1 - t / ms) ** 3; draw(); await s.sleep(16); } pos = i; draw(); }
  draw(); show(3);
  s.loop(async () => { for (const i of [0, 2, 4, 1, 3]) { await s.sleep(i ? 1900 : 2600); await go(i); } });
}

// 7: pictures of the app
function bar() { const s = new Scene('#ay-bar', '.shots'), P = s.all('.shots img'); s.loop(async () => { for (const p of P) { P.forEach(x => x.classList.toggle('on', x === p)); await s.sleep(4200); } }); }

// 2: one account stops at its limit, two go on
function limit() {
  const s = new Scene('#limit'), log = s.$('.log'), term = s.$('.cc'), inp = s.$('.in'), A = { work: s.$('.a-work'), personal: s.$('.a-personal'), client: s.$('.a-client') };
  const W = { work: s.wire(term, A.work), personal: s.wire(term, A.personal) };
  const left = (k, n) => { const i = A[k].querySelector('i'); i.style.width = n + '%'; i.className = n < 8 ? 'low' : n < 25 ? 'mid' : ''; A[k].querySelector('small').textContent = n ? `${n}% left` : 'at its limit'; };
  const by = who => { for (const k in W) { W[k].c.toggle('on', k === who); A[k].classList.toggle('on', k === who); } };
  const T = [['Add a test for the login page', '3 tests added, all passing', 6], ['Now the signup page', '2 tests added, all passing', 0], ['And the password reset', '4 tests added, all passing']];
  async function go(two) {
    s.all('.cases span').forEach(e => e.classList.toggle('now', (e.dataset.m === 'on') === two));
    s.$('.c').innerHTML = two ? 'ay-<em>claude-hybrid</em>' : 'ay-<em>claude-work</em>'; s.$('.ccst b').textContent = two ? 'Claude hybrid' : 'Claude work';
    W.personal.c.toggle('gone', !two); A.personal.classList.toggle('grey', !two); A.work.classList.remove('warn'); left('work', 12); left('personal', 88); left('client', 54); by('work'); log.replaceChildren(); inp.textContent = '';
    s.say(two ? 'This command has two accounts: <b>Work</b> first, then <b>Personal</b>.' : 'This command has one account: <b>Work</b>.'); await s.sleep(1300);
    for (let i = 0; i < 3; i++) {
      await s.type(inp, T[i][0]); await s.sleep(200); inp.textContent = ''; log.append(user(T[i][0])); const wk = p('Working…', 'wk'); log.append(wk);
      const done = (t, c) => { wk.remove(); log.append(p(t, c)); };
      if (i < 2) { await s.send(W.work); await s.sleep(250); done(T[i][1], 'a'); left('work', T[i][2]); await s.sleep(650); continue; }
      await s.send(W.work, 360, true); A.work.classList.add('warn');
      if (!two) { by(''); done("You've hit your 5-hour limit · resets in 2h 17m", 'bad'); s.say('Work is at its limit, so this command <b>stops</b>. It never takes another account.'); }
      else { s.say('Work is at its limit. The same message goes to <b>Personal</b>.'); await s.sleep(700); by('personal'); await s.send(W.personal); await s.sleep(300); done(T[i][1], 'a'); left('personal', 84); s.flash(A.personal); await s.sleep(900); s.say('<b>Personal</b> answered, and the chat goes on. Client is not on the list, so it is never used.'); }
    }
    await s.sleep(4200);
  }
  s.loop(async () => { await go(false); await go(true); });
}

// 4: the cable comes out of the line with the key
function keys() {
  const s = new Scene('#keys'), P = {}, A = {}; s.all('.app').forEach(e => { P[e.dataset.k] = e; }); s.all('.acc').forEach(e => { A[e.dataset.a] = e; });
  const reach = { my: ['cw', 'cp'], rep: ['cp'], sam: ['xw'] }, max = { my: 5, rep: 2, sam: 3 }; let used;
  const from = k => P[k].classList.contains('on') ? P[k].querySelector('.key1') : P[k].querySelector('.ah'), W = [];
  for (const k in reach) for (const a of reach[k]) W.push(Object.assign(s.wire(P[k], A[a].querySelector('.disc'), 'on dim'), { k, to: a }));
  const count = k => { P[k].querySelector('.use2').innerHTML = `${used[k].toFixed(1)}M of ${max[k]}M<span class="cx"> tokens</span> today`; };
  const open = k => {
    for (const x in P) { P[x].classList.toggle('on', x === k); P[x].classList.remove('warn'); }
    for (const w of W) { w.a = from(w.k); w.c.toggle('dim', w.k !== k); w.c.remove('warn'); if (w.k === k) s.svg.append(w.g); }
    for (const a in A) A[a].classList.toggle('on', reach[k].includes(a)); s.layout();
  };
  const heads = Object.fromEntries(Object.keys(P).map(k => [k, P[k].querySelector('.ah')])), start = { my: 0, rep: .3, sam: .4 }, order = Object.keys(start);
  const steps = { my: [5, 1, '<b>my-app</b> can use Claude Work and Claude Personal, and nothing else.'], rep: [4, .2, 'The <b>report</b> script has its own key, for Claude Personal only.'], sam: [4, .2, '<b>Sam</b> is another person. You give them a key too, and take it back when you want.'] };
  let next = 'my', picked = false;
  // a click opens that one. without a click they take turns
  for (const k of order) heads[k].addEventListener('click', () => { next = k; picked = true; s.jump(); });
  used = { ...start }; order.forEach(count);
  s.loop(async () => {
    s.skip = false; const k = next, stay = picked ? 5000 : 0, [n, step, text] = steps[k]; picked = false; next = order[(order.indexOf(k) + 1) % order.length];
    used[k] = start[k]; count(k); open(k); for (const x of order) heads[x].setAttribute('aria-expanded', String(x === k)); s.say(text); await s.sleep(1500); const mine = W.filter(w => w.k === k);
    for (let i = 0; i < n && !s.skip; i++) { const w = mine[i % mine.length]; await s.send(w, 520); if (s.skip) return; s.flash(A[w.to].querySelector('.disc')); used[k] = Math.min(max[k], used[k] + step); count(k); await s.sleep(160); }
    if (s.skip) return;
    if (k === 'my') { P.my.classList.add('warn'); mine.forEach(w => w.c.add('warn')); s.say('<b>my-app</b> has used its 5M tokens for today. Its next request stops here, the others go on.'); await s.sleep(2000); }
    await s.sleep(1600 + stay);
  });
}

// 5: a command for each family of models
function families() {
  const s = new Scene('#fam'), acct = s.$('.acc'), menu = s.$('.menu'), rows = s.$('.rows'), log = s.$('.top .log'), B = {}, In = {}, Out = {};
  const M = { claude: ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5'], gpt: ['GPT-6.2 Astra', 'GPT-6.2 Sol', 'GPT-6.1 Terra', 'GPT-6 Luna'], gemini: ['Gemini 4 Carbon', 'Gemini 4 Neon', 'Gemini 4 Hydrogen'] }, L = { claude: 'Claude', gpt: 'GPT', gemini: 'Gemini' };
  for (const k in M) { B[k] = s.$(`[data-f=${k}]`); In[k] = s.wire(acct.querySelector('.disc'), B[k], 'gone'); Out[k] = s.wire(B[k], menu, 'gone'); }
  s.loop(async () => {
    for (const k in M) { B[k].classList.add('wait'); B[k].classList.remove('now'); In[k].c.remove('on'); In[k].c.add('gone'); Out[k].c.add('gone'); }
    menu.classList.remove('on'); rows.replaceChildren(); log.replaceChildren(); s.say('Sign in once.');
    const l = p('$ ', 'cur'); log.append(l); await s.sleep(400); await s.type(l, 'ay login', 45); await s.sleep(400); l.classList.remove('cur'); s.flash(acct.querySelector('.disc')); await s.sleep(400);
    for (const k in M) { In[k].c.remove('gone'); await s.send(In[k], 260); In[k].c.add('on'); B[k].classList.remove('wait'); }
    log.append(p('Copilot, Work: signed in. 3 commands made.', 'd')); s.say('ay sorts the models of the account and makes <b>a command for each family</b>.'); await s.sleep(2600);
    for (const k in M) {
      for (const x in M) { B[x].classList.toggle('now', x === k); Out[x].c.toggle('gone', x !== k); } menu.classList.add('on'); await s.grow(Out[k]);
      rows.replaceChildren(...M[k].map((n, i) => p(`<span>${i ? '&nbsp;' : '❯'} ${i + 1}.</span><span>${n}${i ? '' : ' ✓'}</span>`, i ? '' : 'pick'))); s.say(`Start <b>ay-copilot-work-${k}</b>, type /model, and you see the ${L[k]} models of your Copilot.`); await s.sleep(2900);
    }
  });
}

// 6: six everyday moments, three at a time
function say() {
  const s = new Scene('#say', '.panes'), panes = s.all('.pane');
  const nb = t => t.replace(/\b(my-app|ay-[a-z-]*[a-z])/g, '<span class="nb">$1</span>');
  const ROUNDS = [[
    ['Something stopped', 'my-app has stopped. Why?', 'Work is at its limit until 14:00. Go on with Personal?', 'Yes, always.', 'Done.', 'my-app: Work, then Personal'],
    ['Someone wants in', 'Sam wants to use my Codex.', 'I can make a key that only reaches Codex. How much a day?', '3 million tokens.', 'The key is ready.', 'Sam: Codex Work, 3M a day'],
    ['Too long to type', 'ay-copilot-work-gpt is way too long.', 'How about ay-gpt?', 'Perfect.', 'Type it in a new terminal.', 'ay-gpt'],
  ], [
    ['What is left?', 'How much is left on my Claude plans?', 'Work 12%, Personal 97%.', 'Then start with Personal.', 'OK. Just type ay.', 'ay: Claude Personal'],
    ['A new model', 'Is there a new GPT in my Copilot?', 'Yes, GPT-6.2 Sol. Shall ay-gpt use it?', 'Yes please.', 'From the next start.', 'ay-gpt: GPT-6.2 Sol'],
    ['Time to clean up', 'Sam is done with the project.', 'Shall I take back the key?', 'Yes.', 'Done. All other keys still work.', 'Sam: key deleted'],
  ]];
  async function add(pane, cls, html) {
    const e = document.createElement('div'), view = pane.querySelector('.chat'); e.className = 'm ' + cls; e.innerHTML = html; pane.querySelector('.cl').append(e); view.scrollTop = view.scrollHeight;
    if (FULL) await s.run(e, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 160); return e;
  }
  async function ai(pane, html, wait) { const e = await add(pane, 'ai dots', '<i></i><i></i><i></i>'); await s.sleep(650); e.classList.remove('dots'); e.innerHTML = html; const v = pane.querySelector('.chat'); v.scrollTop = v.scrollHeight; await s.sleep(wait); }
  s.loop(async () => { for (const round of ROUNDS) {
    panes.forEach((p, i) => { p.querySelector('h3').textContent = round[i][0]; p.querySelector('.cl').replaceChildren(); p.classList.toggle('on', !i); }); await s.sleep(500);
    for (const [i, [, ask, back, yes, done, result]] of round.entries()) {
      const p = panes[i]; panes.forEach(x => x.classList.toggle('on', x === p));
      await add(p, 'me', nb(ask)); await s.sleep(800); await ai(p, nb(back), 1500); await add(p, 'me', nb(yes)); await s.sleep(600);
      await ai(p, `${nb(done)}<span class="did">✓ ${result}</span>`, 1700);
    }
    await s.sleep(2600);
  } });
}
// 2: copy one of the two lines
document.querySelectorAll('.cp2').forEach(b => b.addEventListener('click', async () => { const line = b.parentElement.querySelector('.ln'); try { await navigator.clipboard.writeText(b.dataset.c); b.textContent = 'Copied'; } catch { getSelection().selectAllChildren(line); b.textContent = 'Press Cmd C'; } setTimeout(() => { b.textContent = 'Copy'; }, 2000); }));
// 8: the line to copy, plugged into the providers
function end() {
  const s = new Scene('#end'), from = s.$('.endt'), b = s.$('.cp'); s.all('.disc').forEach(d => s.wire(from, d, 'on'));
  b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(from.querySelector('p').textContent.slice(2)); b.textContent = 'Copied'; } catch { getSelection().selectAllChildren(from.querySelector('p')); b.textContent = 'Press Cmd C'; } setTimeout(() => { b.textContent = 'Copy'; }, 2000); });
}
top(); limit(); keys(); families(); say(); bar(); end();
})();
