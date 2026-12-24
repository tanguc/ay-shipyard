// Small runtime: keeps the page in step with the state below. No dependencies.
class DCLogic {
  constructor(props) { this.props = props; }
  setState(next) { Object.assign(this.state, next); paint(); }
}
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { i: 3, pos: 3, out: [], from: null, acc: 1, t: 268 }; }
  componentWillUnmount() { cancelAnimationFrame(this.raf); }
  go(i, more) {
    cancelAnimationFrame(this.raf);
    this.setState(more || { from: null });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.setState({ i, pos: i }); return; }
    this.setState({ i });
    const step = () => {
      const d = i - this.state.pos;
      if (Math.abs(d) < 0.01) { this.setState({ pos: i }); return; }
      this.setState({ pos: this.state.pos + d * 0.2 });
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  renderVals() {
    const plans = [['Codex', 'Work', '88%'], ['Codex', 'Personal', '31%'], ['Copilot', 'Work', '72%'], ['Claude', 'Work', '64%'], ['Claude', 'Personal', '97%']];
    const { i: cur, out, from } = this.state;
    // ay-claude-all uses both Claude accounts; every other command stays on one
    const claude = [3, 4].filter((i) => !out.includes(i));
    const pooled = plans[cur][0] === 'Claude';
    const other = claude.find((i) => i !== cur);
    const full = (i) => `${plans[i][0]}, ${plans[i][1]}`;
    const x = 10 + 20 * this.state.pos;
    const s = 16 * Math.max(0, 1 - Math.abs(x - 50) / 20);
    const line = (dy) => `M50 ${dy}V${20 + dy}C${50 + s} ${120 + dy} ${x - s} ${50 + dy} ${x} ${160 + dy}V${192}`;
    const ok = '#f7efeb', warn = '#f3bb62', crit = '#ff6a45', mute = '#c7b8b1';
    const rows = [
      { name: 'Client', five: '21%', week: '5%', left: '21h 26m', run: '87%', fiveInk: warn, weekInk: crit, fiveReset: 'Resets 10:31', fiveVerdict: 'Lasts until reset', fiveSay: mute, weekReset: 'Resets tomorrow 07:07', weekVerdict: 'Runs out ~17:24, 13h 43m early', weekSay: crit },
      { name: 'Work', five: '72%', week: '64%', left: '2d 12h', run: '64%', fiveInk: ok, weekInk: ok, fiveReset: 'Resets 12:51', fiveVerdict: 'Lasts until reset', fiveSay: mute, weekReset: 'Resets Fri 21:41', weekVerdict: 'Lasts until reset', weekSay: mute },
      { name: 'Personal', five: '100%', week: '97%', left: '5d 9h', run: '23%', fiveInk: ok, weekInk: ok, fiveReset: 'Not started', fiveVerdict: '', fiveSay: mute, weekReset: 'Resets Mon 18:41', weekVerdict: 'Lasts until reset', weekSay: mute }
    ];
    const blocks = (v) => { const p = parseInt(v, 10); const n = Math.max(1, Math.round(p / 20)); return [0, 1, 2, 3, 4].map((k) => ({ c: k < n ? (p < 25 ? '#ff6a45' : '#ffffff') : '#85786f', b: k < n ? (p < 25 ? '#ff6a45' : '#f7efeb') : '#6b3a2c' })); };
    // example week: work hours drain the active Claude account, nights are flat
    const used = (d) => [24, 27, 31, 22, 24].reduce((sum, u, k) => sum + u * Math.min(1, Math.max(0, (d - k - 0.15) / 0.65)), 0);
    const workAt = (d) => Math.max(0, 64 - used(d)), homeAt = (d) => 97 - Math.max(0, used(d) - 64);
    const swap = 2.15 + 0.65 * 13 / 31;
    const knots = [0, 1, 2, 3, 4].flatMap((k) => [k + 0.15, k + 0.8]);
    const trace = (list, f) => list.map((d) => `L${(d * 100).toFixed(1)} ${(100 - f(d)).toFixed(1)}`).join('');
    const day = this.state.t / 100, onWork = day < swap, pct = (v) => `${Math.round(v)}%`;
    const wk = {
      t: this.state.t, x: `${day * 20}%`, y: `${100 - (onWork ? workAt(day) : homeAt(day))}%`, dot: onWork ? '#f7efeb' : '#ff6a45',
      work: pct(workAt(day)), home: pct(homeAt(day)),
      say: `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][Math.min(4, Math.floor(day))]}, using ${onWork ? 'Work' : 'Personal'}. Work ${pct(workAt(day))} left, Personal ${pct(homeAt(day))} left`,
      standby: `M0 3H${(swap * 100 - 1).toFixed(1)}`,
      workArea: `M0 100L0 36${trace(knots.filter((d) => d < swap), workAt)}L${(swap * 100).toFixed(1)} 100Z`,
      homeArea: `M${(swap * 100 + 0.4).toFixed(1)} 100L${(swap * 100 + 0.4).toFixed(1)} 3${trace(knots.filter((d) => d > swap), homeAt)}L500 ${(100 - homeAt(5)).toFixed(1)}L500 100Z`,
      move: (e) => this.setState({ t: Number(e.target.value) })
    };
    return {
      wk,
      cable: line(0), shade: line(9), plug: `M${x} 166V192`,
      by: full(cur),
      cmd: pooled ? 'ay-claude-all' : `ay-${plans[cur][0]}-${plans[cur][1]}`.toLowerCase(),
      story: !pooled ? 'only. This command never switches.' : from === null ? 'is answering.' : 'took over.',
      actLabel: !pooled ? 'Try ay-claude-all' : other === undefined ? 'Refill the accounts' : 'Use it up',
      act: () => !pooled ? this.go(claude[0]) : other === undefined ? this.setState({ out: [], from: null }) : this.go(other, { out: [...out, cur], from: cur }),
      plans: plans.map((p, i) => ({ id: `${p[0]}-${p[1]}`, name: p[0], who: p[1], left: out.includes(i) ? '0%' : p[2], out: out.includes(i), ring: out.includes(i) ? '#2e2420' : i === cur ? '#ff6a45' : '#7d675d', on: i === this.state.i, pick: () => this.go(i) })),
      sel: { ...rows[this.state.acc], fiveBlocks: blocks(rows[this.state.acc].five), weekBlocks: blocks(rows[this.state.acc].week) },
      accounts: rows.map((r, k) => { const on = k === this.state.acc; return { ...r, on: on ? 'true' : 'false', line: on ? '#ff8a6b' : '#4d3e37', fill: on ? '#2e221d' : '#1a1310', pick: () => this.setState({ acc: k }) }; })
    };
  }
}
const page = new Component({});
const BINDS = [["1","text","{cmd}"],["2","attr:d","{shade}"],["3","attr:d","{cable}"],["4","attr:d","{cable}"],["5","attr:d","{plug}"],["6","prop:checked","plans.0.on"],["6","prop:disabled","plans.0.out"],["6","on:change","plans.0.pick"],["7","css:border","8px solid {plans.0.ring}"],["8","text","{plans.0.name}"],["9","text","{plans.0.who}"],["10","text","{plans.0.left}"],["11","prop:checked","plans.1.on"],["11","prop:disabled","plans.1.out"],["11","on:change","plans.1.pick"],["12","css:border","8px solid {plans.1.ring}"],["13","text","{plans.1.name}"],["14","text","{plans.1.who}"],["15","text","{plans.1.left}"],["16","prop:checked","plans.2.on"],["16","prop:disabled","plans.2.out"],["16","on:change","plans.2.pick"],["17","css:border","8px solid {plans.2.ring}"],["18","text","{plans.2.name}"],["19","text","{plans.2.who}"],["20","text","{plans.2.left}"],["21","prop:checked","plans.3.on"],["21","prop:disabled","plans.3.out"],["21","on:change","plans.3.pick"],["22","css:border","8px solid {plans.3.ring}"],["23","text","{plans.3.name}"],["24","text","{plans.3.who}"],["25","text","{plans.3.left}"],["26","prop:checked","plans.4.on"],["26","prop:disabled","plans.4.out"],["26","on:change","plans.4.pick"],["27","css:border","8px solid {plans.4.ring}"],["28","text","{plans.4.name}"],["29","text","{plans.4.who}"],["30","text","{plans.4.left}"],["31","text","{by}"],["32","text","{story}"],["33","on:click","act"],["34","text","{actLabel}"],["35","text","{wk.work}"],["36","text","{wk.home}"],["37","attr:d","{wk.standby}"],["38","attr:d","{wk.workArea}"],["39","attr:d","{wk.homeArea}"],["40","css:left","{wk.x}"],["41","css:left","{wk.x}"],["41","css:top","{wk.y}"],["41","css:background","{wk.dot}"],["42","prop:value","{wk.t}"],["42","on:input","wk.move"],["42","attr:aria-valuetext","{wk.say}"],["43","text","{sel.five}"],["44","css:background","{sel.fiveBlocks.0.b}"],["45","css:background","{sel.fiveBlocks.1.b}"],["46","css:background","{sel.fiveBlocks.2.b}"],["47","css:background","{sel.fiveBlocks.3.b}"],["48","css:background","{sel.fiveBlocks.4.b}"],["49","text","{sel.week}"],["50","css:background","{sel.weekBlocks.0.b}"],["51","css:background","{sel.weekBlocks.1.b}"],["52","css:background","{sel.weekBlocks.2.b}"],["53","css:background","{sel.weekBlocks.3.b}"],["54","css:background","{sel.weekBlocks.4.b}"],["55","css:background","{sel.fiveBlocks.0.c}"],["56","css:background","{sel.fiveBlocks.1.c}"],["57","css:background","{sel.fiveBlocks.2.c}"],["58","css:background","{sel.fiveBlocks.3.c}"],["59","css:background","{sel.fiveBlocks.4.c}"],["60","css:background","{sel.weekBlocks.0.c}"],["61","css:background","{sel.weekBlocks.1.c}"],["62","css:background","{sel.weekBlocks.2.c}"],["63","css:background","{sel.weekBlocks.3.c}"],["64","css:background","{sel.weekBlocks.4.c}"],["65","attr:aria-pressed","{accounts.0.on}"],["65","on:click","accounts.0.pick"],["65","css:border","1px solid {accounts.0.line}"],["65","css:background","{accounts.0.fill}"],["66","css:background","{accounts.0.weekInk}"],["67","text","{accounts.0.name}"],["68","css:color","{accounts.0.fiveInk}"],["69","text","{accounts.0.five}"],["70","css:color","{accounts.0.weekInk}"],["71","text","{accounts.0.week}"],["72","text","{accounts.0.left}"],["73","css:width","{accounts.0.run}"],["74","attr:aria-pressed","{accounts.1.on}"],["74","on:click","accounts.1.pick"],["74","css:border","1px solid {accounts.1.line}"],["74","css:background","{accounts.1.fill}"],["75","css:background","{accounts.1.weekInk}"],["76","text","{accounts.1.name}"],["77","css:color","{accounts.1.fiveInk}"],["78","text","{accounts.1.five}"],["79","css:color","{accounts.1.weekInk}"],["80","text","{accounts.1.week}"],["81","text","{accounts.1.left}"],["82","css:width","{accounts.1.run}"],["83","attr:aria-pressed","{accounts.2.on}"],["83","on:click","accounts.2.pick"],["83","css:border","1px solid {accounts.2.line}"],["83","css:background","{accounts.2.fill}"],["84","css:background","{accounts.2.weekInk}"],["85","text","{accounts.2.name}"],["86","css:color","{accounts.2.fiveInk}"],["87","text","{accounts.2.five}"],["88","css:color","{accounts.2.weekInk}"],["89","text","{accounts.2.week}"],["90","text","{accounts.2.left}"],["91","css:width","{accounts.2.run}"],["92","text","{sel.five}"],["93","css:width","{sel.five}"],["93","css:background","{sel.fiveInk}"],["94","text","{sel.fiveReset}"],["95","css:color","{sel.fiveSay}"],["96","text","{sel.fiveVerdict}"],["97","text","{sel.week}"],["98","css:width","{sel.week}"],["98","css:background","{sel.weekInk}"],["99","text","{sel.weekReset}"],["100","css:color","{sel.weekSay}"],["101","text","{sel.weekVerdict}"]];
const at = (values, path) => path.split('.').reduce((x, key) => x == null ? x : x[key], values);
const fill = (values, text) => text.replace(/\{(.*?)\}/g, (_, path) => at(values, path));
const els = new Map([...document.querySelectorAll('[data-b]')].map((el) => [el.dataset.b, el]));
const last = [];
let values = page.renderVals();
function paint() {
  values = page.renderVals();
  BINDS.forEach(([id, kind, text], i) => {
    if (kind.startsWith('on:')) return;
    const el = els.get(id), name = kind.slice(kind.indexOf(':') + 1);
    if (kind.startsWith('prop:') && !text.startsWith('{')) { el[name] = Boolean(at(values, text)); return; }
    const next = fill(values, text);
    if (last[i] === next) return;
    last[i] = next;
    if (kind === 'text') el.textContent = next;
    else if (kind.startsWith('css:')) el.style.setProperty(name, next);
    else if (kind.startsWith('prop:')) el[name] = next;
    else el.setAttribute(name, next);
  });
}
BINDS.forEach(([id, kind, path]) => { if (kind.startsWith('on:')) els.get(id).addEventListener(kind.slice(3), (e) => at(values, path)(e)); });
paint();
