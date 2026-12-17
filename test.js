// 셀프 체크: 봇 10명으로 게임을 빠르게 돌려 오류 없이 진행되는지 확인
const assert = require('assert');
const { Game } = require('./game/game');
const D = require('./game/data');
const keys = Object.keys(D.HEROES);
const g = new Game({ fillBots: true, botDifficulty: 'hard', goldMult: 1, xpMult: 1, respawnMult: 1, minionInterval: 30, startGold: 500, allowChat: true });
const lanes = ['top', 'mid', 'bot', 'bot', 'mid'];
for (let t = 0; t < 2; t++) for (let i = 0; i < 5; i++) g.spawnHero({ id: `b${t}${i}`, name: `bot${t}${i}`, team: t, hero: keys[(i + t) % keys.length], isBot: true, lane: lanes[i] });
const maxTicks = 30 * 60 * 40;
let i = 0;
for (; i < maxTicks && !g.over; i++) {
  g.tick();
  if (i % 300 === 0) { const s0 = g.snapshot(0); JSON.stringify(s0); }
}
const heroes = [...g.ents.values()].filter((e) => e.kind === 'hero');
const towersDead = [...g.ents.values()].filter((e) => e.kind === 'tower' && !e.alive).length;
console.log('minutes', (g.time / 60).toFixed(1), 'over', g.over, 'winner', g.winner, 'score', g.score, 'towersDead', towersDead);
console.log(heroes.map((h) => `${h.name} L${h.level} ${h.kills}/${h.deaths}/${h.assists} cs${h.cs} g${Math.floor(h.gold)} items${h.items.length}`).join('\n'));
assert(heroes.every((h) => h.level > 5), 'heroes should level');
assert(towersDead > 0, 'some towers should fall');
// 상점: 우물 밖에선 구매 불가
const h = heroes[0]; h.alive = true; h.x = 3000; h.y = 3000; h.gold = 5000;
assert.strictEqual(g.buy(h, 'sword'), false);
console.log('self-check ok');
