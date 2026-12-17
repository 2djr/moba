// 한 방(room)의 게임 시뮬레이션. 서버가 모든 판정을 합니다.
const D = require('./data');
const { botThink } = require('./bot');

const TICK = 1 / 30;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const XP_NEED = (lv) => 180 + lv * 100; // 다음 레벨까지 필요 경험치
const VISION = { hero: 1100, minion: 700, tower: 1000, nexus: 1100, inhib: 600, fountain: 1000 };

function pathLen(p) { let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]); return L; }
function pointAt(p, d) {
  for (let i = 1; i < p.length; i++) {
    const seg = dist(p[i - 1], p[i]);
    if (d <= seg) { const t = d / seg; return { x: p[i - 1].x + (p[i].x - p[i - 1].x) * t, y: p[i - 1].y + (p[i].y - p[i - 1].y) * t }; }
    d -= seg;
  }
  return { ...p[p.length - 1] };
}
const mirror = (p) => ({ x: D.S - p.x, y: D.S - p.y });

class Game {
  constructor(settings) {
    this.settings = settings;
    this.ents = new Map();
    this.nextId = 1;
    this.projs = [];
    this.aoes = [];
    this.fx = [];
    this.events = [];
    this.time = 0;
    this.over = false;
    this.winner = null;
    this.firstBlood = false;
    this.teamBuffs = [{ dragon: 0, baronUntil: 0 }, { dragon: 0, baronUntil: 0 }];
    this.score = [0, 0];
    this.buildMap();
  }

  id() { return this.nextId++; }
  add(e) { e.id = this.id(); e.alive = true; this.ents.set(e.id, e); return e; }
  log(type, data) { this.events.push({ type, ...data, t: this.time }); }
  addFx(type, x, y, r, team, dur = 0.5) { this.fx.push({ type, x: Math.round(x), y: Math.round(y), r, team, until: this.time + dur }); }

  buildMap() {
    const towerHp = { outer: 2500, inner: 3000, inhibT: 3200 };
    for (let team = 0; team < 2; team++) {
      const nexus = this.add({ kind: 'nexus', team, ...D.NEXUS[team], r: 80, hp: 5000, maxHp: 5000, armor: 0, mr: 0, req: [] });
      this.nexusId = this.nexusId || [];
      this.nexusId[team] = nexus.id;
      const inhibs = [];
      for (const lane of ['top', 'mid', 'bot']) {
        const path = team === 0 ? D.LANES[lane] : [...D.LANES[lane]].reverse();
        const L = pathLen(path);
        const inhib = this.add({ kind: 'inhib', team, lane, ...pointAt(path, L * 0.08), r: 55, hp: 2500, maxHp: 2500, armor: 20, mr: 20, req: [] });
        const t3 = this.add({ kind: 'tower', tier: 'inhibT', team, lane, ...pointAt(path, L * 0.12), r: 45, hp: towerHp.inhibT, maxHp: towerHp.inhibT, armor: 45, mr: 45, req: [] });
        const t2 = this.add({ kind: 'tower', tier: 'inner', team, lane, ...pointAt(path, L * 0.22), r: 45, hp: towerHp.inner, maxHp: towerHp.inner, armor: 45, mr: 45, req: [] });
        const t1 = this.add({ kind: 'tower', tier: 'outer', team, lane, ...pointAt(path, L * 0.34), r: 45, hp: towerHp.outer, maxHp: towerHp.outer, armor: 45, mr: 45, req: [] });
        t2.req = [t1.id]; t3.req = [t2.id]; inhib.req = [t3.id];
        inhibs.push(inhib.id);
      }
      const n = D.NEXUS[team], s = team === 0 ? 1 : -1;
      const nt1 = this.add({ kind: 'tower', tier: 'nexusT', team, x: n.x + 260 * s, y: n.y - 70 * s, r: 45, hp: 2700, maxHp: 2700, armor: 45, mr: 45, req: inhibs, reqAny: true });
      const nt2 = this.add({ kind: 'tower', tier: 'nexusT', team, x: n.x + 70 * s, y: n.y - 260 * s, r: 45, hp: 2700, maxHp: 2700, armor: 45, mr: 45, req: inhibs, reqAny: true });
      nexus.req = [nt1.id, nt2.id];
    }
    this.camps = [];
    for (const c of D.CAMPS) {
      this.camps.push({ def: c, x: c.x, y: c.y, mid: null, respawnAt: 30, respawn: c.buff ? 150 : 100 });
      const m = mirror(c);
      this.camps.push({ def: c, x: m.x, y: m.y, mid: null, respawnAt: 30, respawn: c.buff ? 150 : 100 });
    }
    for (const e of D.EPIC) this.camps.push({ def: e, x: e.x, y: e.y, mid: null, respawnAt: e.firstAt, respawn: e.respawn, epic: true });
    this.nextWave = 15;
    this.wave = 0;
  }

  // ---------- 영웅 ----------
  spawnHero(player) {
    const def = D.HEROES[player.hero];
    const f = D.FOUNTAIN[player.team];
    const h = this.add({
      kind: 'hero', team: player.team, x: f.x + (Math.random() - 0.5) * 120, y: f.y + (Math.random() - 0.5) * 120, r: 30,
      heroKey: player.hero, name: player.name, playerId: player.id, isBot: player.isBot,
      level: 1, xp: 0, gold: this.settings.startGold, items: [], potions: 0,
      skillLv: [0, 0, 0, 0], skillPts: 1, cd: [0, 0, 0, 0], spellCd: [0, 0],
      buffs: [], shields: [], stunUntil: 0, rootUntil: 0, slowUntil: 0, slowPct: 0, stealthUntil: 0,
      cmd: null, atkCd: 0, recall: null, dash: null, respawnAt: 0, damagers: {},
      kills: 0, deaths: 0, assists: 0, cs: 0, towerHits: {}, potionUntil: 0, healOverTime: 0,
      lastCombat: -99, bot: player.isBot ? { lane: player.lane, next: 0 } : null,
    });
    h.stats = this.calcStats(h);
    h.hp = h.stats.maxHp; h.mp = h.stats.maxMp;
    return h;
  }

  calcStats(h) {
    const b = D.HEROES[h.heroKey].base, L = h.level - 1;
    const s = { maxHp: b.hp + b.hpG * L, maxMp: b.mp + b.mpG * L, ad: b.ad + b.adG * L, ap: 0, armor: b.armor + b.armorG * L, mr: b.mr + b.mrG * L,
      asBonus: b.asG * L, msFlat: 0, msPct: 0, crit: 0, ls: 0, ah: 0, hpRegen: b.hpRegen + L * 0.6, mpRegen: b.mpRegen + L * 0.4, range: b.range };
    for (const k of h.items) {
      const it = D.ITEMS[k];
      s.maxHp += it.hp || 0; s.maxMp += it.mp || 0; s.ad += it.ad || 0; s.ap += it.ap || 0; s.armor += it.armor || 0; s.mr += it.mr || 0;
      s.asBonus += it.as || 0; s.msFlat += it.ms || 0; s.crit += it.crit || 0; s.ls += it.ls || 0; s.ah += it.ah || 0; s.hpRegen += it.hpRegen || 0;
    }
    for (const bf of h.buffs) {
      s.ad += bf.ad || 0; s.ap += bf.ap || 0; s.asBonus += bf.as || 0; s.msPct += bf.msPct || 0; s.ah += bf.ah || 0; s.mpRegen += bf.mpRegen || 0; s.hpRegen += bf.hpRegen || 0;
    }
    const tb = this.teamBuffs[h.team];
    if (tb.baronUntil > this.time) { s.ad += 40; s.ap += 40; }
    s.as = Math.min(2.5, b.as * (1 + s.asBonus));
    let ms = (b.ms + s.msFlat) * (1 + s.msPct);
    if (this.time < h.slowUntil) ms *= 1 - h.slowPct;
    s.ms = ms;
    s.crit = Math.min(1, s.crit);
    s.dmgMult = 1 + tb.dragon * 0.06;
    return s;
  }

  inFountain(h) { return dist(h, D.FOUNTAIN[h.team]) < 600; }

  command(h, c) {
    if (!h || !h.alive || this.over) return;
    if (c.type === 'move' || c.type === 'attack' || c.type === 'stop') {
      if (c.type === 'attack') {
        const t = this.ents.get(c.id);
        if (!t || !t.alive || t.team === h.team || !this.visibleTo(t, h.team)) return;
      }
      h.cmd = c.type === 'stop' ? null : { ...c };
      if (c.type !== 'attack' || true) h.recall = null;
    } else if (c.type === 'cast') this.castSkill(h, c.slot | 0, c);
    else if (c.type === 'level') this.levelSkill(h, c.slot | 0);
    else if (c.type === 'spell') this.castSpell(h, c.slot | 0, c);
    else if (c.type === 'recall') { if (!h.recall && !this.inFountain(h)) h.recall = { until: this.time + (this.teamBuffs[h.team].baronUntil > this.time ? 4 : 8) }; h.cmd = null; }
    else if (c.type === 'buy') this.buy(h, c.item);
    else if (c.type === 'sell') this.sell(h, c.idx | 0);
    else if (c.type === 'potion') this.usePotion(h);
  }

  canShop(h) { return !h.alive || this.inFountain(h); }
  buy(h, key) {
    const it = D.ITEMS[key];
    if (!it || !this.canShop(h) || h.gold < it.cost) return false;
    if (key === 'potion') { if (h.potions >= 5) return false; h.potions++; h.gold -= it.cost; return true; }
    if (h.items.length >= 6) return false;
    if (it.boots && h.items.some((k) => D.ITEMS[k].boots)) {
      const idx = h.items.findIndex((k) => D.ITEMS[k].boots);
      const old = D.ITEMS[h.items[idx]];
      if (old.cost >= it.cost) return false;
      h.gold += old.cost; h.items.splice(idx, 1); // 장화는 업그레이드: 이전 장화 값 차감
    }
    h.gold -= it.cost; h.items.push(key);
    return true;
  }
  sell(h, idx) {
    if (!this.canShop(h) || !h.items[idx]) return;
    h.gold += Math.floor(D.ITEMS[h.items[idx]].cost * 0.7);
    h.items.splice(idx, 1);
  }
  usePotion(h) {
    if (!h.alive || h.potions <= 0 || h.potionUntil > this.time) return;
    h.potions--; h.potionUntil = this.time + 10; h.healOverTime = 15; // 10초간 150
  }

  levelSkill(h, slot) {
    if (h.skillPts <= 0 || slot < 0 || slot > 3) return;
    const max = slot === 3 ? 3 : 5;
    if (h.skillLv[slot] >= max) return;
    if (slot === 3 && h.skillLv[3] >= [6, 11, 16].filter((l) => h.level >= l).length) return;
    if (slot !== 3 && h.skillLv[slot] >= Math.ceil(h.level / 2)) return;
    h.skillLv[slot]++; h.skillPts--;
  }

  canAct(h) { return h.alive && this.time >= h.stunUntil && !h.dash; }

  castSkill(h, slot, c) {
    if (slot < 0 || slot > 3 || !this.canAct(h)) return false;
    const lv = h.skillLv[slot];
    if (!lv || h.cd[slot] > this.time) return false;
    const sk = D.HEROES[h.heroKey].skills[slot];
    if (h.mp < sk.mana) return false;
    const st = h.stats, i = lv - 1;
    const val = (arr) => (Array.isArray(arr) ? arr[Math.min(i, arr.length - 1)] : arr || 0);
    const dmg = val(sk.dmg) + (sk.adR || 0) * st.ad + (sk.apR || 0) * st.ap;
    let tx = Number(c.x), ty = Number(c.y);
    if (!isFinite(tx) || !isFinite(ty)) { tx = h.x; ty = h.y; }
    let dx = tx - h.x, dy = ty - h.y, dl = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / dl, y: dy / dl };
    const effects = { stun: sk.stun, slow: sk.slow, slowDur: sk.slowDur, root: sk.root };

    switch (sk.type) {
      case 'skillshot':
        this.projs.push({ x: h.x, y: h.y, dir, speed: sk.speed, left: sk.range, width: sk.width, team: h.team, src: h.id, dmg, dtype: sk.dtype, effects, pierce: sk.pierce, heroOnly: sk.heroOnly, hit: new Set(), skill: true, kind: h.heroKey + slot });
        break;
      case 'aoe': {
        const d = Math.min(dl, sk.range);
        const p = { x: h.x + dir.x * d, y: h.y + dir.y * d };
        this.aoes.push({ ...p, r: sk.radius, at: this.time + sk.delay, team: h.team, src: h.id, dmg, dtype: sk.dtype, effects });
        this.addFx('warn', p.x, p.y, sk.radius, h.team, sk.delay);
        break;
      }
      case 'selfaoe': {
        let total = 0;
        for (const e of this.enemiesNear(h, h.team, sk.radius)) total += this.damage(h, e, dmg, sk.dtype, { effects });
        if (sk.healR) this.heal(h, total * sk.healR);
        this.addFx('blast', h.x, h.y, sk.radius, h.team);
        break;
      }
      case 'dash': {
        const d = Math.min(dl, sk.range);
        h.dash = { tx: h.x + dir.x * d, ty: h.y + dir.y * d, speed: sk.speed, dmg: sk.dmg ? dmg : 0, dtype: sk.dtype, effects, hit: new Set() };
        h.cmd = null;
        break;
      }
      case 'blink': {
        const d = Math.min(dl, sk.range);
        this.addFx('blink', h.x, h.y, 50, h.team);
        h.x = clamp(h.x + dir.x * d, 0, D.S); h.y = clamp(h.y + dir.y * d, 0, D.S);
        this.addFx('blink', h.x, h.y, 50, h.team);
        break;
      }
      case 'buff': {
        const bf = { until: this.time + sk.dur, ad: val(sk.ad), as: val(sk.as), msPct: sk.msPct || 0 };
        h.buffs.push(bf);
        if (sk.shield) h.shields.push({ amt: val(sk.shield) + (sk.hpR || 0) * st.maxHp, until: this.time + sk.dur });
        if (sk.stealth) h.stealthUntil = this.time + sk.dur;
        this.addFx('buff', h.x, h.y, 60, h.team);
        break;
      }
      case 'allybuff': {
        for (const a of this.heroesNear(h, sk.radius, h.team)) {
          a.buffs.push({ until: this.time + sk.dur, msPct: sk.msPct });
          a.shields.push({ amt: val(sk.shield) + (sk.apR || 0) * st.ap, until: this.time + sk.dur });
        }
        this.addFx('buff', h.x, h.y, sk.radius, h.team);
        break;
      }
      case 'heal': {
        const amt = val(sk.heal) + (sk.apR || 0) * st.ap;
        const p = { x: tx, y: ty };
        let best = null;
        for (const a of this.heroesNear(h, sk.range, h.team)) {
          if (dist(a, p) > 400 && a !== h) continue;
          if (!best || a.hp / a.stats.maxHp < best.hp / best.stats.maxHp) best = a;
        }
        best = best || h;
        this.heal(best, amt);
        this.addFx('heal', best.x, best.y, 60, h.team);
        break;
      }
      case 'teamheal': {
        const amt = val(sk.heal) + (sk.apR || 0) * st.ap;
        for (const a of this.heroesNear(h, sk.radius, h.team)) { this.heal(a, amt); this.addFx('heal', a.x, a.y, 60, h.team); }
        break;
      }
      case 'target': {
        const t = this.ents.get(c.targetId) || this.nearestEnemy(h, { x: tx, y: ty }, 250);
        if (!t || !t.alive || t.team === h.team || dist(h, t) > sk.range + t.r || !this.visibleTo(t, h.team) || t.kind === 'nexus' || t.kind === 'inhib' || t.kind === 'tower') return false;
        let d = dmg;
        if (sk.execute) d *= 1 + (1 - t.hp / t.maxHp) * 1.5;
        if (sk.jump) { const a = Math.atan2(h.y - t.y, h.x - t.x); h.x = t.x + Math.cos(a) * (t.r + h.r); h.y = t.y + Math.sin(a) * (t.r + h.r); }
        this.damage(h, t, d, sk.dtype, {});
        this.addFx('slash', t.x, t.y, 70, h.team);
        h.cmd = { type: 'attack', id: t.id };
        break;
      }
    }
    h.mp -= sk.mana;
    h.cd[slot] = this.time + val(sk.cd) * 100 / (100 + st.ah);
    h.recall = null;
    h.stealthUntil = sk.stealth ? h.stealthUntil : Math.min(h.stealthUntil, this.time);
    return true;
  }

  castSpell(h, slot, c) {
    if (!this.canAct(h) || h.spellCd[slot] > this.time) return;
    if (slot === 0) {
      let dx = c.x - h.x, dy = c.y - h.y, dl = Math.hypot(dx, dy) || 1, d = Math.min(dl, 400);
      if (!isFinite(dx) || !isFinite(dy)) return;
      this.addFx('blink', h.x, h.y, 50, h.team);
      h.x = clamp(h.x + dx / dl * d, 0, D.S); h.y = clamp(h.y + dy / dl * d, 0, D.S);
      this.addFx('blink', h.x, h.y, 50, h.team);
    } else {
      this.heal(h, 90 + 15 * h.level);
      h.buffs.push({ until: this.time + 1.5, msPct: 0.3 });
      this.addFx('heal', h.x, h.y, 60, h.team);
    }
    h.spellCd[slot] = this.time + D.SUMMONERS[slot].cd;
    h.recall = null;
  }

  heal(u, amt) { if (u.alive) u.hp = Math.min(u.stats ? u.stats.maxHp : u.maxHp, u.hp + amt); }

  // ---------- 판정 도우미 ----------
  isTargetable(e) {
    if (!e.alive) return false;
    if (e.req && e.req.length) {
      const deadOf = e.req.map((id) => !this.ents.get(id).alive);
      return e.reqAny ? deadOf.some(Boolean) : deadOf.every(Boolean);
    }
    return true;
  }
  enemiesNear(p, team, r) {
    const out = [];
    for (const e of this.ents.values()) {
      if (!e.alive || e.team === team || e.kind === 'nexus' || e.kind === 'inhib' || e.kind === 'tower') continue;
      if (dist(e, p) <= r + (e.r || 0)) out.push(e);
    }
    return out;
  }
  heroesNear(p, r, team) {
    const out = [];
    for (const e of this.ents.values()) if (e.kind === 'hero' && e.alive && e.team === team && dist(e, p) <= r) out.push(e);
    return out;
  }
  nearestEnemy(u, p, r, filter) {
    let best = null, bd = r;
    for (const e of this.ents.values()) {
      if (!e.alive || e.team === u.team || !this.isTargetable(e) || (filter && !filter(e))) continue;
      if (e.kind === 'hero' && !this.visibleTo(e, u.team)) continue;
      const d = dist(e, p) - (e.r || 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  damage(src, t, amount, dtype, opts = {}) {
    if (!t.alive || !this.isTargetable(t) || amount <= 0) return 0;
    if (t.kind === 'hero' && this.inFountain(t) && t.team !== src.team) return 0;
    if (src.stats) amount *= src.stats.dmgMult;
    if (src.kind === 'minion' && src.baron) amount *= 1.5;
    let def = 0;
    if (dtype === 'phys') def = t.stats ? t.stats.armor : t.armor;
    else if (dtype === 'magic') def = t.stats ? t.stats.mr : t.mr;
    const mult = def >= 0 ? 100 / (100 + def) : 2 - 100 / (100 - def);
    let dmg = amount * mult;
    if (t.kind === 'minion' && t.baron) dmg *= 0.7;
    // 보호막
    for (const s of t.shields || []) {
      if (s.until < this.time || dmg <= 0) continue;
      const a = Math.min(s.amt, dmg); s.amt -= a; dmg -= a;
    }
    t.hp -= dmg;
    if (t.kind === 'hero') {
      t.recall = null; t.lastCombat = this.time;
      if (src.kind === 'hero') t.damagers[src.id] = this.time;
    }
    if (src.kind === 'hero') {
      src.lastCombat = this.time;
      src.stealthUntil = Math.min(src.stealthUntil, this.time);
      // 적 영웅을 공격하면 근처 적 포탑/미니언의 표적이 됨
      if (t.kind === 'hero') {
        for (const e of this.ents.values()) {
          if (e.alive && e.team === t.team && (e.kind === 'tower' || e.kind === 'minion') && dist(e, src) < (e.kind === 'tower' ? 800 : 500)) e.aggro = { id: src.id, until: this.time + 2 };
        }
      }
    }
    const e = opts.effects;
    if (e && t.alive && t.kind !== 'tower') {
      if (e.stun) t.stunUntil = Math.max(t.stunUntil || 0, this.time + e.stun);
      if (e.root) t.rootUntil = Math.max(t.rootUntil || 0, this.time + e.root);
      if (e.slow) { t.slowUntil = this.time + (e.slowDur || 1.5); t.slowPct = e.slow; }
      if (e.stun && t.kind === 'hero') { t.dash = null; }
    }
    if (t.hp <= 0) this.kill(t, src);
    return dmg;
  }

  autoAttack(u, t) {
    if (u.kind === 'hero') {
      const st = u.stats;
      let amt = st.ad;
      if (Math.random() < st.crit) amt *= 1.75;
      const hit = () => {
        if (!t.alive) return;
        let d = amt;
        if (t.kind === 'tower' || t.kind === 'inhib' || t.kind === 'nexus') d *= 1.0;
        const dealt = this.damage(u, t, d, 'phys', {});
        if (st.ls) this.heal(u, dealt * st.ls);
        if (u.buffs.some((b) => b.red && b.until > this.time) && t.alive && !t.req) {
          this.damage(u, t, 8 + u.level * 2, 'true', { effects: { slow: 0.2, slowDur: 1.5 } });
        }
      };
      const b = D.HEROES[u.heroKey].base;
      if (b.range > 200) this.projs.push({ x: u.x, y: u.y, target: t.id, speed: b.projSpeed, team: u.team, onHit: hit, kind: 'auto' });
      else hit();
    } else if (u.kind === 'minion') {
      const def = D.MINIONS[u.type];
      let amt = u.ad;
      if (t.kind === 'tower') amt *= 0.6;
      const hit = () => this.damage(u, t, amt, 'phys', {});
      if (def.proj) this.projs.push({ x: u.x, y: u.y, target: t.id, speed: def.proj, team: u.team, onHit: hit, kind: 'mauto' });
      else hit();
    } else if (u.kind === 'tower') {
      let amt;
      if (t.kind === 'minion') amt = t.maxHp * (t.type === 'cannon' ? 0.15 : t.type === 'super' ? 0.08 : 0.45);
      else {
        const stack = u.lastTarget === t.id ? Math.min(2, (u.stack || 0) + 0.4) : 0;
        u.stack = stack; amt = (170 + this.time / 60 * 12) * (1 + stack);
      }
      u.lastTarget = t.id;
      this.projs.push({ x: u.x, y: u.y - 40, target: t.id, speed: 1300, team: u.team, kind: 'tower', onHit: () => this.damage(u, t, amt, t.kind === 'minion' ? 'true' : 'phys', {}) });
    } else if (u.kind === 'monster') {
      this.damage(u, t, u.ad * (1 + this.time / 600), 'phys', {});
    }
  }

  // 사망 처리, 골드/경험치 분배
  kill(t, src) {
    t.alive = false; t.hp = 0;
    const enemyTeam = 1 - t.team;
    const give = (h, g) => { if (h && h.kind === 'hero') h.gold += Math.round(g * this.settings.goldMult); };
    if (t.kind === 'hero') {
      t.deaths++;
      t.respawnAt = this.time + (6 + t.level * 2.2) * this.settings.respawnMult;
      t.recall = null; t.cmd = null; t.dash = null; t.buffs = []; t.shields = [];
      let killer = src.kind === 'hero' ? src : null;
      const recent = Object.entries(t.damagers).filter(([, tm]) => this.time - tm < 10).map(([id]) => this.ents.get(+id)).filter((h) => h && h.team !== t.team);
      if (!killer && recent.length) killer = recent.sort((a, b) => t.damagers[b.id] - t.damagers[a.id])[0];
      const assists = recent.filter((h) => h !== killer);
      if (killer) {
        killer.kills++;
        give(killer, this.firstBlood ? 300 : 400);
        this.firstBlood = true;
        this.score[killer.team]++;
      } else this.score[enemyTeam]++;
      for (const a of assists) { a.assists++; give(a, 150 / Math.max(1, assists.length) + 50); }
      this.shareXp(t, 140 + t.level * 25, enemyTeam);
      this.log('kill', { killer: killer ? killer.name : this.unitName(src), killerTeam: enemyTeam, victim: t.name, victimTeam: t.team });
      t.damagers = {};
    } else if (t.kind === 'minion') {
      const def = D.MINIONS[t.type];
      if (src.kind === 'hero') { give(src, def.gold + Math.floor(this.time / 90)); src.cs++; }
      this.shareXp(t, def.xp, enemyTeam);
      this.ents.delete(t.id);
    } else if (t.kind === 'monster') {
      const def = t.def;
      if (src.kind === 'hero') {
        src.cs += 4;
        give(src, def.gold);
        this.addXp(src, def.xp);
        const tm = src.team;
        if (def.buff === 'blue') src.buffs.push({ until: this.time + 90, ah: 20, mpRegen: 10, blue: true });
        if (def.buff === 'red') src.buffs.push({ until: this.time + 90, hpRegen: 8, red: true });
        if (def.key === 'dragon') { this.teamBuffs[tm].dragon++; this.log('obj', { team: tm, text: `${def.name} 처치! 팀 피해량 +6%` }); for (const h of this.heroesNear(src, 1e9, tm)) give(h, 50); }
        if (def.key === 'baron') { this.teamBuffs[tm].baronUntil = this.time + 180; this.log('obj', { team: tm, text: `${def.name} 처치! 3분간 강화` }); for (const h of this.heroesNear(src, 1e9, tm)) give(h, 300); }
      }
      t.camp.mid = null; t.camp.respawnAt = this.time + t.camp.respawn;
      this.ents.delete(t.id);
    } else if (t.kind === 'tower') {
      for (const h of this.ents.values()) if (h.kind === 'hero' && h.team === enemyTeam) give(h, 125);
      give(src, 150);
      this.log('obj', { team: enemyTeam, text: `${t.team === 0 ? '파랑' : '빨강'}팀 포탑 파괴` });
    } else if (t.kind === 'inhib') {
      t.respawnAt = this.time + 240;
      give(src, 50);
      this.log('obj', { team: enemyTeam, text: `${t.team === 0 ? '파랑' : '빨강'}팀 억제기 파괴! 슈퍼 미니언 등장` });
    } else if (t.kind === 'nexus') {
      this.over = true; this.winner = enemyTeam;
      this.log('end', { winner: enemyTeam });
    }
  }
  unitName(u) { return { minion: '미니언', tower: '포탑', monster: u.def ? u.def.name : '몬스터', fountain: '우물' }[u.kind] || '???'; }

  shareXp(victim, amount, team) {
    const near = this.heroesNear(victim, 1400, team);
    if (!near.length) return;
    const each = amount * (near.length > 1 ? 1.3 : 1) / near.length;
    for (const h of near) this.addXp(h, each);
  }
  addXp(h, amt) {
    if (h.level >= 18) return;
    h.xp += amt * this.settings.xpMult;
    while (h.level < 18 && h.xp >= XP_NEED(h.level)) {
      h.xp -= XP_NEED(h.level); h.level++; h.skillPts++;
      const before = h.stats.maxHp;
      h.stats = this.calcStats(h);
      h.hp += h.stats.maxHp - before;
      this.addFx('levelup', h.x, h.y, 60, h.team);
    }
  }

  // ---------- 시야 ----------
  computeVision() {
    this.vision = [[], []];
    for (let t = 0; t < 2; t++) this.vision[t].push({ x: D.FOUNTAIN[t].x, y: D.FOUNTAIN[t].y, r: VISION.fountain });
    for (const e of this.ents.values()) {
      if (!e.alive || e.team > 1) continue;
      const r = VISION[e.kind];
      if (r) this.vision[e.team].push({ x: e.x, y: e.y, r });
    }
  }
  visibleTo(e, team) {
    if (e.team === team || team > 1) return true;
    if (e.kind === 'tower' || e.kind === 'inhib' || e.kind === 'nexus') return true;
    if (e.kind === 'hero' && e.stealthUntil > this.time) {
      // 투명: 포탑 근처에서만 보임
      for (const v of this.ents.values()) if (v.kind === 'tower' && v.alive && v.team === team && dist(v, e) < 700) return true;
      return false;
    }
    for (const v of this.vision[team]) if ((v.x - e.x) ** 2 + (v.y - e.y) ** 2 < v.r * v.r) return true;
    return false;
  }

  // ---------- 메인 루프 ----------
  tick() {
    if (this.over) return;
    const dt = TICK;
    this.time += dt;
    const now = this.time;
    this.computeVision();

    // 미니언 웨이브
    if (now >= this.nextWave) {
      this.spawnWave();
      this.nextWave = now + this.settings.minionInterval;
    }
    // 정글 리스폰
    for (const c of this.camps) {
      if (!c.mid && now >= c.respawnAt) {
        const d = c.def, scale = 1 + now / 600;
        const m = this.add({ kind: 'monster', team: 2, x: c.x, y: c.y, r: d.r, hp: d.hp * scale, maxHp: d.hp * scale, ad: d.ad, armor: d.armor, mr: d.armor, as: 0.8, range: d.r + 60, ms: 160, def: d, camp: c, atkCd: 0, stunUntil: 0, slowUntil: 0, rootUntil: 0, name: d.name });
        c.mid = m.id; c.respawnAt = Infinity;
        if (c.epic) this.log('obj', { team: 2, text: `${d.name} 등장!` });
      }
    }
    // 억제기 재생성
    for (const e of this.ents.values()) {
      if (e.kind === 'inhib' && !e.alive && now >= e.respawnAt) { e.alive = true; e.hp = e.maxHp; }
    }

    for (const e of [...this.ents.values()]) {
      if (e.kind === 'hero') this.updateHero(e, dt);
      else if (!e.alive) continue;
      else if (e.kind === 'minion') this.updateMinion(e, dt);
      else if (e.kind === 'tower') this.updateTower(e, dt);
      else if (e.kind === 'monster') this.updateMonster(e, dt);
    }
    this.updateProjectiles(dt);
    for (const a of this.aoes) {
      if (now >= a.at) {
        const src = this.ents.get(a.src) || { kind: 'hero', team: a.team, id: a.src };
        for (const e of this.enemiesNear(a, a.team, a.r)) this.damage(src, e, a.dmg, a.dtype, { effects: a.effects });
        this.addFx('blast', a.x, a.y, a.r, a.team);
        a.done = true;
      }
    }
    this.aoes = this.aoes.filter((a) => !a.done);
    this.fx = this.fx.filter((f) => f.until > now);
    this.separate();
  }

  spawnWave() {
    this.wave++;
    const mscale = 1 + this.time / 900;
    for (let team = 0; team < 2; team++) {
      const baron = this.teamBuffs[team].baronUntil > this.time;
      for (const lane of ['top', 'mid', 'bot']) {
        const path = team === 0 ? D.LANES[lane] : [...D.LANES[lane]].reverse();
        const enemyInhib = [...this.ents.values()].find((e) => e.kind === 'inhib' && e.team !== team && e.lane === lane);
        const types = ['melee', 'melee', 'melee', 'caster', 'caster', 'caster'];
        if (this.wave % 3 === 0) types.splice(3, 0, 'cannon');
        if (enemyInhib && !enemyInhib.alive) types.unshift('super');
        types.forEach((type, i) => {
          const def = D.MINIONS[type];
          const back = i * 45;
          const start = pointAt(path, 120 - back);
          this.add({ kind: 'minion', type, team, lane, path, wp: 1, x: start.x + (Math.random() - 0.5) * 20, y: start.y + (Math.random() - 0.5) * 20, r: def.r,
            hp: def.hp * mscale, maxHp: def.hp * mscale, ad: def.ad * mscale, armor: def.armor, mr: def.mr, as: def.as, range: def.range, ms: def.ms,
            atkCd: 0, stunUntil: 0, slowUntil: 0, rootUntil: 0, target: null, retarget: 0, baron });
        });
      }
    }
  }

  moveToward(u, tx, ty, ms, dt) {
    const dx = tx - u.x, dy = ty - u.y, d = Math.hypot(dx, dy);
    if (d < 1) return true;
    const step = Math.min(d, ms * dt);
    u.x = clamp(u.x + dx / d * step, 0, D.S); u.y = clamp(u.y + dy / d * step, 0, D.S);
    return step >= d;
  }
  unitMs(u) { let ms = u.ms; if (this.time < u.slowUntil) ms *= 1 - (u.slowPct || 0); return ms; }
  inRange(u, t, range) { return dist(u, t) <= range + (u.r || 0) + (t.r || 0); }

  updateHero(h, dt) {
    const now = this.time;
    if (!h.alive) {
      if (now >= h.respawnAt && !this.over) {
        const f = D.FOUNTAIN[h.team];
        h.alive = true; h.x = f.x; h.y = f.y; h.stats = this.calcStats(h); h.hp = h.stats.maxHp; h.mp = h.stats.maxMp;
        h.stunUntil = h.rootUntil = h.slowUntil = 0;
      }
      if (h.bot) botThink(this, h);
      return;
    }
    h.buffs = h.buffs.filter((b) => b.until > now);
    h.shields = h.shields.filter((s) => s.until > now && s.amt > 0);
    h.stats = this.calcStats(h);
    const st = h.stats;
    // 회복
    const fountain = this.inFountain(h);
    h.hp = Math.min(st.maxHp, h.hp + (st.hpRegen / 5 + (fountain ? st.maxHp * 0.1 : 0) + (h.potionUntil > now ? h.healOverTime : 0)) * dt);
    h.mp = Math.min(st.maxMp, h.mp + (st.mpRegen / 5 + (fountain ? st.maxMp * 0.1 : 0)) * dt);
    if (now > 60) h.gold += 2 * dt * this.settings.goldMult;
    // 귀환
    if (h.recall && now >= h.recall.until) {
      const f = D.FOUNTAIN[h.team]; h.x = f.x; h.y = f.y; h.recall = null; h.cmd = null;
      this.addFx('blink', h.x, h.y, 60, h.team);
    }
    if (h.bot) botThink(this, h);
    // 돌진
    if (h.dash) {
      const d = h.dash;
      const done = this.moveToward(h, d.tx, d.ty, d.speed, dt);
      if (d.dmg) {
        for (const e of this.enemiesNear(h, h.team, h.r + 10)) {
          if (d.hit.has(e.id)) continue;
          d.hit.add(e.id); this.damage(h, e, d.dmg, d.dtype, { effects: d.effects });
        }
      }
      if (done) h.dash = null;
      return;
    }
    if (now < h.stunUntil) return;
    const rooted = now < h.rootUntil;
    h.atkCd -= dt;
    const c = h.cmd;
    if (!c) return;
    if (c.type === 'move') {
      if (!rooted && this.moveToward(h, c.x, c.y, st.ms, dt)) h.cmd = null;
    } else if (c.type === 'attack') {
      const t = this.ents.get(c.id);
      if (!t || !t.alive || !this.visibleTo(t, h.team)) { h.cmd = null; return; }
      if (this.inRange(h, t, st.range)) {
        if (h.atkCd <= 0 && this.isTargetable(t)) { this.autoAttack(h, t); h.atkCd = 1 / st.as; }
      } else if (!rooted) this.moveToward(h, t.x, t.y, st.ms, dt);
    }
  }

  updateMinion(m, dt) {
    const now = this.time;
    if (now < m.stunUntil) return;
    m.atkCd -= dt;
    if (now >= m.retarget) {
      m.retarget = now + 0.3;
      if (m.aggro && m.aggro.until > now) {
        const a = this.ents.get(m.aggro.id);
        if (a && a.alive && dist(a, m) < 700) m.target = a.id;
      }
      const cur = this.ents.get(m.target);
      if (!cur || !cur.alive || dist(cur, m) > 700) {
        const t = this.nearestEnemy(m, m, 500, (e) => e.kind !== 'monster');
        m.target = t ? t.id : null;
      }
    }
    const t = this.ents.get(m.target);
    if (t && t.alive && this.isTargetable(t)) {
      if (this.inRange(m, t, m.range)) {
        if (m.atkCd <= 0) { this.autoAttack(m, t); m.atkCd = 1 / m.as; }
      } else if (now >= m.rootUntil) this.moveToward(m, t.x, t.y, this.unitMs(m), dt);
      return;
    }
    // 라인 따라 이동
    const wp = m.path[m.wp];
    if (!wp) return;
    if (this.moveToward(m, wp.x, wp.y, this.unitMs(m), dt) || dist(m, wp) < 60) m.wp = Math.min(m.wp + 1, m.path.length - 1);
  }

  updateTower(t, dt) {
    if (!this.isTargetable(t) && t.tier !== 'outer') { /* 보호 중인 포탑도 공격은 함 */ }
    t.atkCd = (t.atkCd || 0) - dt;
    const range = 750;
    let target = this.ents.get(t.target);
    if (t.aggro && t.aggro.until > this.time) {
      const a = this.ents.get(t.aggro.id);
      if (a && a.alive && dist(a, t) <= range) target = a;
    }
    if (!target || !target.alive || dist(target, t) > range + target.r || (target.kind === 'hero' && !this.visibleTo(target, t.team))) {
      target = this.nearestEnemy(t, t, range, (e) => e.kind === 'minion') || this.nearestEnemy(t, t, range, (e) => e.kind === 'hero');
    }
    t.target = target ? target.id : null;
    if (target && t.atkCd <= 0) { this.autoAttack(t, target); t.atkCd = 0.9; }
    // 우물 레이저
    if (t.tier === 'nexusT') {
      const f = D.FOUNTAIN[t.team];
      for (const e of this.ents.values()) if (e.kind === 'hero' && e.alive && e.team !== t.team && dist(e, f) < 650) this.damage({ kind: 'fountain', team: t.team, id: 0 }, e, 600 * dt, 'true');
    }
  }

  updateMonster(m, dt) {
    const now = this.time;
    const c = m.camp;
    m.atkCd -= dt;
    let t = this.ents.get(m.target);
    if (dist(m, c) > 800 || (t && (!t.alive || dist(t, c) > 900))) { m.target = null; t = null; m.leashing = true; }
    if (m.leashing) {
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.2 * dt);
      if (this.moveToward(m, c.x, c.y, 300, dt)) m.leashing = false;
      return;
    }
    if (!t) {
      // 맞으면 반격: 가까운 영웅 중 최근 공격자 찾기
      if (m.hp < m.maxHp) {
        const h = this.nearestEnemy(m, m, 600, (e) => e.kind === 'hero');
        if (h) m.target = h.id; else m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.05 * dt);
      }
      return;
    }
    if (now < m.stunUntil) return;
    if (this.inRange(m, t, m.range - m.r)) { if (m.atkCd <= 0) { this.autoAttack(m, t); m.atkCd = 1 / m.as; } }
    else if (now >= m.rootUntil) this.moveToward(m, t.x, t.y, this.unitMs(m), dt);
  }

  updateProjectiles(dt) {
    for (const p of this.projs) {
      if (p.target) {
        const t = this.ents.get(p.target);
        if (!t || !t.alive) { p.done = true; continue; }
        if (this.moveToward(p, t.x, t.y, p.speed, dt) || dist(p, t) < (t.r || 10)) { p.done = true; p.onHit(); }
      } else {
        const step = p.speed * dt;
        p.x += p.dir.x * step; p.y += p.dir.y * step; p.left -= step;
        if (p.left <= 0) p.done = true;
        const src = this.ents.get(p.src) || { kind: 'hero', team: p.team, id: p.src };
        for (const e of this.ents.values()) {
          if (p.done || !e.alive || e.team === p.team || p.hit.has(e.id) || e.kind === 'tower' || e.kind === 'inhib' || e.kind === 'nexus') continue;
          if (p.heroOnly && e.kind !== 'hero') continue;
          if (dist(p, e) <= p.width / 2 + e.r) {
            p.hit.add(e.id);
            this.damage(src, e, p.dmg, p.dtype, { effects: p.effects });
            this.addFx('hit', e.x, e.y, 40, p.team);
            if (!p.pierce) p.done = true;
          }
        }
      }
    }
    this.projs = this.projs.filter((p) => !p.done);
  }

  // 유닛끼리 겹치지 않게 살짝 밀어냄
  separate() {
    const units = [...this.ents.values()].filter((e) => e.alive && (e.kind === 'minion' || e.kind === 'hero') && !e.dash);
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const a = units[i], b = units[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = (a.r + b.r) * 0.8;
        if (d > 0 && d < min) {
          const push = (min - d) / 2, nx = dx / d, ny = dy / d;
          const both = a.kind === b.kind; // 같은 종류끼리는 서로 밀고, 영웅은 미니언을 밀어냄
          if (both || a.kind === 'minion') { a.x -= nx * push; a.y -= ny * push; }
          if (both || b.kind === 'minion') { b.x += nx * push; b.y += ny * push; }
        }
      }
    }
  }

  // ---------- 네트워크 스냅샷 ----------
  snapshot(team) {
    // team: 0/1 = 해당 팀 시야, -1 = 관리자(전체)
    const vis = (e) => team < 0 || this.visibleTo(e, team);
    const r = Math.round;
    const heroes = [], units = [], structs = [];
    for (const e of this.ents.values()) {
      if (e.kind === 'hero') {
        const seen = e.alive && vis(e);
        heroes.push({ id: e.id, n: e.name, h: e.heroKey, t: e.team, lv: e.level, k: e.kills, d: e.deaths, a: e.assists, cs: e.cs, items: e.items, dead: !e.alive, rs: e.alive ? 0 : Math.ceil(e.respawnAt - this.time), bot: e.isBot,
          ...(seen ? { x: r(e.x), y: r(e.y), hp: r(e.hp), mhp: r(e.stats.maxHp), mp: r(e.mp), mmp: r(e.stats.maxMp), sh: r(e.shields.reduce((s, x) => s + x.amt, 0)),
            st: (this.time < e.stunUntil ? 1 : 0) | (this.time < e.rootUntil ? 2 : 0) | (this.time < e.slowUntil ? 4 : 0) | (e.stealthUntil > this.time ? 8 : 0) | (e.recall ? 16 : 0) } : {}) });
      } else if (e.kind === 'minion' || e.kind === 'monster') {
        if (!vis(e)) continue;
        units.push([e.id, e.kind === 'minion' ? e.type : 'm_' + e.def.key, e.team, r(e.x), r(e.y), r(e.hp), r(e.maxHp)]);
      } else {
        structs.push([e.id, e.kind, e.team, r(e.x), r(e.y), r(e.hp), r(e.maxHp), e.alive ? 1 : 0, this.isTargetable(e) ? 1 : 0, e.kind === 'tower' && e.target && vis(e) ? e.target : 0]);
      }
    }
    const projs = this.projs.filter((p) => vis(p.target ? this.ents.get(p.target) || p : { ...p, kind: 'proj' })).map((p) => [r(p.x), r(p.y), p.team, p.kind]);
    const fx = this.fx.filter((f) => team < 0 || f.team === team || this.visibleTo({ ...f, kind: 'fx' }, team));
    const vision = team < 0 ? null : this.vision[team].filter((v) => v.r >= 700).map((v) => [r(v.x), r(v.y), v.r]);
    const camps = this.camps.filter((c) => c.epic).map((c) => [c.def.key, c.mid ? 0 : Math.max(0, Math.ceil(c.respawnAt - this.time))]);
    return { time: Math.floor(this.time), heroes, units, structs, projs, fx, vision, score: this.score, tb: this.teamBuffs.map((b) => ({ d: b.dragon, b: Math.max(0, Math.ceil(b.baronUntil - this.time)) })), camps, over: this.over, winner: this.winner };
  }

  privateState(h) {
    const def = D.HEROES[h.heroKey];
    const r = Math.round;
    return {
      id: h.id, gold: Math.floor(h.gold), xp: r(h.xp), xpNeed: XP_NEED(h.level), skillLv: h.skillLv, skillPts: h.skillPts,
      cd: h.cd.map((c) => Math.max(0, +(c - this.time).toFixed(1))), spellCd: h.spellCd.map((c) => Math.max(0, Math.ceil(c - this.time))),
      mana: def.skills.map((s) => s.mana), potions: h.potions, canShop: this.canShop(h), recall: h.recall ? +(h.recall.until - this.time).toFixed(1) : 0,
      stats: { ad: r(h.stats.ad), ap: r(h.stats.ap), armor: r(h.stats.armor), mr: r(h.stats.mr), as: +h.stats.as.toFixed(2), ms: r(h.stats.ms), crit: r(h.stats.crit * 100), ah: r(h.stats.ah) },
      buffs: h.buffs.filter((b) => b.red || b.blue).map((b) => (b.red ? 'red' : 'blue')),
    };
  }
}

module.exports = { Game, TICK, XP_NEED, dist };
