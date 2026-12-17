// 간단한 봇 AI: 라인 따라가기, 막타, 영웅 교전, 스킬 사용, 귀환, 아이템 구매
const D = require('./data');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const BUILD = {
  phys: ['sword', 'boots', 'bloodblade', 'swiftboots', 'stormblade', 'galebow', 'reaper', 'frostshield'],
  magic: ['tome', 'boots', 'manacrystal', 'swiftboots', 'archstaff', 'sage', 'hourglass', 'spiritcloak'],
  tank: ['ruby', 'boots', 'cloth', 'swiftboots', 'titanheart', 'frostshield', 'spiritcloak', 'reaper'],
};
const HERO_BUILD = { varkan: 'tank', igna: 'magic', silva: 'phys', nox: 'phys', lumia: 'magic', gortan: 'tank' };
const SKILL_ORDER = [0, 1, 2, 0, 0, 3, 0, 1, 0, 1, 3, 1, 1, 2, 2, 3, 2, 2];

function botThink(g, h) {
  const b = h.bot;
  if (g.time < b.next) return;
  const diff = g.settings.botDifficulty;
  b.next = g.time + (diff === 'easy' ? 0.5 : diff === 'hard' ? 0.15 : 0.3);

  // 스킬 레벨업
  while (h.skillPts > 0) {
    const before = h.skillPts;
    for (const s of SKILL_ORDER) { g.levelSkill(h, s); if (h.skillPts < before) break; }
    if (h.skillPts === before) { for (const s of [3, 0, 1, 2]) g.levelSkill(h, s); break; }
  }
  // 상점
  if (g.canShop(h)) {
    const build = BUILD[HERO_BUILD[h.heroKey]];
    for (const k of build) {
      if (h.items.includes(k)) continue;
      if (D.ITEMS[k].boots && h.items.some((x) => D.ITEMS[x].boots && D.ITEMS[x].cost >= D.ITEMS[k].cost)) continue;
      if (h.items.length >= 6 && !D.ITEMS[k].boots) break;
      if (!g.buy(h, k)) break;
    }
    if (h.potions < 2 && h.level < 9) g.buy(h, 'potion');
  }
  if (!h.alive) return;
  const st = h.stats, hpPct = h.hp / st.maxHp;
  const fountain = D.FOUNTAIN[h.team];

  if (g.inFountain(h) && hpPct < 0.9) { h.cmd = null; return; }
  if (h.recall) return;
  if (hpPct < 0.5 && h.potions > 0 && h.potionUntil < g.time) g.usePotion(h);

  const enemyHero = g.nearestEnemy(h, h, 750, (e) => e.kind === 'hero');
  const enemyTower = g.nearestEnemy(h, h, 900, (e) => e.kind === 'tower');
  // 후퇴
  if (hpPct < 0.3) {
    if (h.spellCd[1] <= g.time && enemyHero) g.castSpell(h, 1, {});
    if (!enemyHero || dist(enemyHero, h) > 900) { h.cmd = null; g.command(h, { type: 'recall' }); return; }
    if (h.spellCd[0] <= g.time && enemyHero && dist(enemyHero, h) < 300) g.castSpell(h, 0, fountain);
    h.cmd = { type: 'move', x: fountain.x, y: fountain.y };
    return;
  }
  // 포탑 사거리 안 안전 여부
  const towerSafe = (p) => {
    if (!enemyTower || dist(enemyTower, p) > 800) return true;
    let allies = 0;
    for (const e of g.ents.values()) if (e.alive && e.kind === 'minion' && e.team === h.team && dist(e, enemyTower) < 750) allies++;
    return allies >= 2 && g.ents.get(enemyTower.target)?.kind !== 'hero';
  };
  if (enemyTower && dist(enemyTower, h) < 780 && !towerSafe(h)) {
    const away = Math.atan2(h.y - enemyTower.y, h.x - enemyTower.x);
    h.cmd = { type: 'move', x: h.x + Math.cos(away) * 300, y: h.y + Math.sin(away) * 300 };
    return;
  }
  // 교전
  const skillChance = diff === 'easy' ? 0.25 : diff === 'hard' ? 0.9 : 0.6;
  if (enemyHero) {
    const ehp = enemyHero.hp / enemyHero.stats.maxHp;
    const fight = (hpPct > ehp - 0.1 || ehp < 0.3) && towerSafe(enemyHero);
    useSkills(g, h, enemyHero, skillChance, fight);
    if (fight) { h.cmd = { type: 'attack', id: enemyHero.id }; return; }
  }
  // 아군 치유/버프용 스킬
  useSupport(g, h, skillChance);
  // 막타 우선, 그 외 가까운 적
  let best = null, bscore = Infinity;
  for (const e of g.ents.values()) {
    if (!e.alive || e.team === h.team || e.team === 2 || e.kind === 'hero' || !g.isTargetable(e)) continue;
    const d = dist(e, h);
    if (d > 800 || !towerSafe(e)) continue;
    let s = d;
    if (e.kind === 'minion' && e.hp < st.ad * 1.1) s -= 600;
    if (e.kind !== 'minion') s -= 100;
    if (s < bscore) { bscore = s; best = e; }
  }
  if (best) {
    if (best.kind === 'minion' && best.hp > st.ad * 2.5 && Math.random() < 0.3 && h.skillLv[0] && D.HEROES[h.heroKey].skills[0].dmg && h.mp > st.maxMp * 0.6) g.castSkill(h, 0, { x: best.x, y: best.y, targetId: best.id });
    h.cmd = { type: 'attack', id: best.id };
    return;
  }
  // 라인 전진: 가장 앞선 아군 미니언 뒤로
  const path = h.team === 0 ? D.LANES[b.lane] : [...D.LANES[b.lane]].reverse();
  let front = null, fbest = -Infinity;
  const goal = path[path.length - 1];
  for (const e of g.ents.values()) {
    if (e.kind !== 'minion' || !e.alive || e.team !== h.team || e.lane !== b.lane) continue;
    const s = -dist(e, goal);
    if (s > fbest) { fbest = s; front = e; }
  }
  if (front) {
    const a = Math.atan2(fountain.y - front.y, fountain.x - front.x);
    h.cmd = { type: 'move', x: front.x + Math.cos(a) * 150, y: front.y + Math.sin(a) * 150 };
  } else {
    // 첫 아군 포탑 근처에서 대기
    const myTowers = [...g.ents.values()].filter((e) => e.kind === 'tower' && e.alive && e.team === h.team && e.lane === b.lane);
    const t = myTowers.sort((x, y) => dist(y, fountain) - dist(x, fountain))[0] || g.ents.get(g.nexusId[h.team]);
    h.cmd = { type: 'move', x: t.x + (Math.random() - 0.5) * 200, y: t.y + (Math.random() - 0.5) * 200 };
  }
}

function useSkills(g, h, t, chance, fight) {
  const skills = D.HEROES[h.heroKey].skills;
  const d = dist(h, t);
  for (let i = 3; i >= 0; i--) {
    if (!h.skillLv[i] || h.cd[i] > g.time || Math.random() > chance) continue;
    const sk = skills[i];
    const p = { x: t.x, y: t.y, targetId: t.id };
    if (['skillshot', 'aoe', 'target'].includes(sk.type) && d < (sk.range || 0) * 0.9) {
      if (i === 3 && t.hp / t.stats.maxHp > 0.7 && sk.type !== 'aoe') continue;
      g.castSkill(h, i, p);
    } else if (sk.type === 'selfaoe' && d < sk.radius) g.castSkill(h, i, p);
    else if (sk.type === 'buff' && fight && d < 600) g.castSkill(h, i, p);
    else if (sk.type === 'dash' && sk.dmg && fight && d < sk.range) g.castSkill(h, i, p);
  }
}

function useSupport(g, h, chance) {
  const skills = D.HEROES[h.heroKey].skills;
  for (let i = 0; i < 4; i++) {
    const sk = skills[i];
    if (!h.skillLv[i] || h.cd[i] > g.time || Math.random() > chance) continue;
    if (sk.type === 'heal' || sk.type === 'teamheal') {
      const low = g.heroesNear(h, sk.range || sk.radius, h.team).find((a) => a.hp / a.stats.maxHp < 0.5);
      if (low) g.castSkill(h, i, { x: low.x, y: low.y });
    }
  }
}

module.exports = { botThink };
