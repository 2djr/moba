// 게임 데이터: 맵, 영웅, 아이템, 몬스터. 모두 오리지널 이름입니다.
const S = 6000; // 맵 크기
const NEXUS = [{ x: 720, y: 5280 }, { x: 5280, y: 720 }];
const FOUNTAIN = [{ x: 300, y: 5700 }, { x: 5700, y: 300 }];
const LANES = {
  top: [NEXUS[0], { x: 660, y: 660 }, NEXUS[1]],
  mid: [NEXUS[0], NEXUS[1]],
  bot: [NEXUS[0], { x: 5340, y: 5340 }, NEXUS[1]],
};

// 스킬 타입: skillshot, aoe, selfaoe, dash, blink, buff, target, heal, teamheal, allybuff
const HEROES = {
  varkan: {
    name: '바르칸', title: '강철 수호자', role: '탱커', icon: '🛡️', color: '#8fa3b8',
    base: { hp: 680, hpG: 105, mp: 320, mpG: 40, ad: 62, adG: 3.5, as: 0.65, asG: 0.025, armor: 36, armorG: 4.2, mr: 32, mrG: 1.8, ms: 175, range: 130, hpRegen: 9, mpRegen: 7 },
    skills: [
      { key: 'Q', name: '방패 돌진', type: 'dash', range: 450, speed: 1100, dmg: [60, 95, 130, 165, 200], adR: 0.6, dtype: 'phys', stun: 0.6, cd: [12, 11, 10, 9, 8], mana: 50, desc: '앞으로 돌진해 부딪힌 적에게 피해를 주고 기절시킵니다.' },
      { key: 'W', name: '강철 의지', type: 'buff', shield: [80, 120, 160, 200, 240], hpR: 0.08, dur: 3, cd: [16, 15, 14, 13, 12], mana: 60, desc: '보호막을 얻습니다.' },
      { key: 'E', name: '대지 강타', type: 'selfaoe', radius: 300, dmg: [50, 80, 110, 140, 170], adR: 0.4, dtype: 'magic', slow: 0.35, slowDur: 1.5, cd: [9, 8.5, 8, 7.5, 7], mana: 40, desc: '주변 적에게 피해를 주고 둔화시킵니다.' },
      { key: 'R', name: '불굴의 진격', type: 'aoe', range: 650, radius: 350, delay: 0.3, dmg: [150, 250, 350], apR: 0.8, adR: 0.3, dtype: 'magic', stun: 1.25, cd: [100, 85, 70], mana: 100, desc: '지정한 곳의 적을 내려찍어 기절시킵니다.' },
    ],
  },
  igna: {
    name: '이그나', title: '화염술사', role: '마법사', icon: '🔥', color: '#ff7a3d',
    base: { hp: 560, hpG: 90, mp: 420, mpG: 50, ad: 52, adG: 3, as: 0.63, asG: 0.02, armor: 22, armorG: 4, mr: 30, mrG: 1.3, ms: 170, range: 525, projSpeed: 1300, hpRegen: 6, mpRegen: 9 },
    skills: [
      { key: 'Q', name: '화염구', type: 'skillshot', range: 1000, width: 60, speed: 1300, dmg: [80, 120, 160, 200, 240], apR: 0.75, dtype: 'magic', cd: [6, 5.5, 5, 4.5, 4], mana: 50, desc: '첫 번째로 맞은 적에게 마법 피해를 줍니다.' },
      { key: 'W', name: '불기둥', type: 'aoe', range: 850, radius: 220, delay: 0.8, dmg: [70, 115, 160, 205, 250], apR: 0.8, dtype: 'magic', stun: 1.0, cd: [12, 11.5, 11, 10.5, 10], mana: 70, desc: '잠시 후 불기둥이 솟아 적을 기절시킵니다.' },
      { key: 'E', name: '점멸 불꽃', type: 'blink', range: 400, cd: [20, 18, 16, 14, 12], mana: 60, desc: '짧은 거리를 순간이동합니다.' },
      { key: 'R', name: '운석 낙하', type: 'aoe', range: 1200, radius: 380, delay: 1.0, dmg: [250, 375, 500], apR: 1.0, dtype: 'magic', slow: 0.5, slowDur: 2, cd: [90, 75, 60], mana: 100, desc: '넓은 지역에 운석을 떨어뜨립니다.' },
    ],
  },
  silva: {
    name: '실바', title: '바람 궁수', role: '원거리 딜러', icon: '🏹', color: '#5fd38d',
    base: { hp: 580, hpG: 92, mp: 300, mpG: 35, ad: 60, adG: 3.2, as: 0.68, asG: 0.03, armor: 25, armorG: 4.2, mr: 30, mrG: 1.3, ms: 172, range: 550, projSpeed: 1800, hpRegen: 6, mpRegen: 7 },
    skills: [
      { key: 'Q', name: '관통 화살', type: 'skillshot', range: 1100, width: 50, speed: 1900, pierce: true, dmg: [40, 70, 100, 130, 160], adR: 1.1, dtype: 'phys', cd: [7, 6.5, 6, 5.5, 5], mana: 50, desc: '일직선의 모든 적을 관통하는 화살을 쏩니다.' },
      { key: 'W', name: '질풍', type: 'buff', as: [0.3, 0.4, 0.5, 0.6, 0.7], msPct: 0.15, dur: 4, cd: [14, 13, 12, 11, 10], mana: 40, desc: '공격 속도와 이동 속도가 증가합니다.' },
      { key: 'E', name: '구르기', type: 'dash', range: 320, speed: 1400, cd: [14, 12.5, 11, 9.5, 8], mana: 30, desc: '빠르게 굴러 이동합니다.' },
      { key: 'R', name: '폭풍의 화살', type: 'skillshot', range: 3000, width: 110, speed: 1600, heroOnly: true, dmg: [200, 325, 450], adR: 1.0, dtype: 'phys', stun: 1.0, cd: [90, 80, 70], mana: 100, desc: '맵을 가로지르는 화살로 처음 맞은 영웅을 기절시킵니다.' },
    ],
  },
  nox: {
    name: '녹스', title: '그림자 단검', role: '암살자', icon: '🗡️', color: '#a66bff',
    base: { hp: 590, hpG: 95, mp: 280, mpG: 35, ad: 66, adG: 3.6, as: 0.67, asG: 0.025, armor: 28, armorG: 4.2, mr: 32, mrG: 1.5, ms: 180, range: 130, hpRegen: 7, mpRegen: 7 },
    skills: [
      { key: 'Q', name: '그림자 도약', type: 'target', range: 600, jump: true, dmg: [70, 105, 140, 175, 210], adR: 0.8, dtype: 'phys', cd: [10, 9, 8, 7, 6], mana: 40, desc: '적에게 순간 도약해 피해를 줍니다.' },
      { key: 'W', name: '연막', type: 'buff', stealth: true, msPct: 0.3, dur: 2.5, cd: [18, 17, 16, 15, 14], mana: 60, desc: '잠시 투명해지고 빨라집니다.' },
      { key: 'E', name: '회전 베기', type: 'selfaoe', radius: 250, dmg: [60, 95, 130, 165, 200], adR: 0.7, dtype: 'phys', cd: [6, 5.5, 5, 4.5, 4], mana: 30, desc: '주변 적을 벱니다.' },
      { key: 'R', name: '처형', type: 'target', range: 400, dmg: [150, 250, 350], adR: 1.0, dtype: 'phys', execute: true, cd: [80, 65, 50], mana: 100, desc: '적의 잃은 체력에 비례해 큰 피해를 줍니다.' },
    ],
  },
  lumia: {
    name: '루미아', title: '빛의 사제', role: '서포터', icon: '✨', color: '#ffe066',
    base: { hp: 550, hpG: 88, mp: 450, mpG: 55, ad: 50, adG: 3, as: 0.62, asG: 0.02, armor: 24, armorG: 4, mr: 30, mrG: 1.3, ms: 172, range: 550, projSpeed: 1200, hpRegen: 6, mpRegen: 10 },
    skills: [
      { key: 'Q', name: '치유의 빛', type: 'heal', range: 700, heal: [70, 100, 130, 160, 190], apR: 0.5, cd: [9, 8.5, 8, 7.5, 7], mana: 60, desc: '커서 근처에서 체력이 가장 낮은 아군(자신 포함)을 치유합니다.' },
      { key: 'W', name: '속박의 구체', type: 'skillshot', range: 1000, width: 70, speed: 1100, dmg: [60, 100, 140, 180, 220], apR: 0.6, dtype: 'magic', root: 1.5, cd: [13, 12, 11, 10, 9], mana: 70, desc: '맞은 적을 속박합니다.' },
      { key: 'E', name: '축복', type: 'allybuff', radius: 600, shield: [50, 80, 110, 140, 170], apR: 0.4, msPct: 0.3, dur: 2.5, cd: [16, 15, 14, 13, 12], mana: 60, desc: '주변 아군에게 보호막과 이동 속도를 줍니다.' },
      { key: 'R', name: '성역', type: 'teamheal', radius: 1400, heal: [150, 250, 350], apR: 0.6, cd: [110, 95, 80], mana: 100, desc: '주변 모든 아군 영웅을 크게 치유합니다.' },
    ],
  },
  gortan: {
    name: '고르탄', title: '대지 전사', role: '전사', icon: '🪓', color: '#d9534f',
    base: { hp: 650, hpG: 100, mp: 0, mpG: 0, ad: 66, adG: 3.8, as: 0.64, asG: 0.025, armor: 32, armorG: 4.2, mr: 32, mrG: 1.8, ms: 178, range: 140, hpRegen: 9, mpRegen: 0 },
    skills: [
      { key: 'Q', name: '도끼 휘두르기', type: 'selfaoe', radius: 300, dmg: [60, 100, 140, 180, 220], adR: 1.0, dtype: 'phys', healR: 0.3, cd: [8, 7.5, 7, 6.5, 6], mana: 0, desc: '주변 적을 베고 준 피해의 일부를 회복합니다.' },
      { key: 'W', name: '분노', type: 'buff', ad: [15, 25, 35, 45, 55], as: [0.2, 0.2, 0.2, 0.2, 0.2], dur: 5, cd: [16, 15, 14, 13, 12], mana: 0, desc: '공격력과 공격 속도가 증가합니다.' },
      { key: 'E', name: '사슬 투척', type: 'skillshot', range: 800, width: 70, speed: 1400, dmg: [50, 80, 110, 140, 170], adR: 0.5, dtype: 'phys', slow: 0.6, slowDur: 2, cd: [12, 11, 10, 9, 8], mana: 0, desc: '사슬을 던져 맞은 적을 크게 둔화시킵니다.' },
      { key: 'R', name: '대지 분쇄', type: 'selfaoe', radius: 450, dmg: [200, 300, 400], adR: 1.2, dtype: 'phys', stun: 1.0, cd: [100, 85, 70], mana: 0, desc: '땅을 내리쳐 주변 적을 띄워 올립니다.' },
    ],
  },
};

const SUMMONERS = [
  { key: 'D', name: '점멸', cd: 120, desc: '짧은 거리를 순간이동합니다.' },
  { key: 'F', name: '회복', cd: 120, desc: '체력을 회복하고 잠시 빨라집니다.' },
];

const ITEMS = {
  boots: { name: '여행자 장화', cost: 300, ms: 25, icon: '👢', boots: true },
  potion: { name: '체력 물약', cost: 50, icon: '🧪', consumable: true },
  sword: { name: '장검', cost: 350, ad: 10, icon: '🗡️' },
  tome: { name: '마법 증폭서', cost: 435, ap: 20, icon: '📘' },
  ruby: { name: '루비 수정', cost: 400, hp: 150, icon: '❤️' },
  cloth: { name: '천 갑옷', cost: 300, armor: 15, icon: '🦺' },
  cloak: { name: '마법 망토', cost: 450, mr: 20, icon: '🧣' },
  dagger: { name: '단검', cost: 300, as: 0.12, icon: '🔪' },
  swiftboots: { name: '신속의 장화', cost: 1000, ms: 60, icon: '🥾', boots: true },
  bloodblade: { name: '흡혈의 검', cost: 1300, ad: 20, ls: 0.1, icon: '🩸' },
  stormblade: { name: '폭풍의 대검', cost: 3000, ad: 60, crit: 0.2, icon: '⚔️' },
  archstaff: { name: '대마법사의 지팡이', cost: 3000, ap: 110, icon: '🪄' },
  titanheart: { name: '거인의 심장', cost: 2800, hp: 500, armor: 20, hpRegen: 5, icon: '💗' },
  frostshield: { name: '서리 방패', cost: 2600, hp: 250, armor: 60, icon: '🛡️' },
  manacrystal: { name: '마력의 결정', cost: 2400, ap: 70, mp: 400, ah: 15, icon: '💎' },
  galebow: { name: '질풍의 활', cost: 2600, as: 0.4, crit: 0.25, ms: 10, icon: '🏹' },
  reaper: { name: '흡혈 낫', cost: 3200, ad: 55, ls: 0.15, icon: '🌙' },
  spiritcloak: { name: '정령의 망토', cost: 2700, mr: 60, hp: 300, icon: '🌀' },
  hourglass: { name: '시간의 모래시계', cost: 2900, ap: 80, armor: 45, icon: '⏳' },
  sage: { name: '현자의 관', cost: 2500, ap: 60, ah: 20, mp: 300, icon: '👑' },
};

const MINIONS = {
  melee: { hp: 480, ad: 14, range: 110, as: 1.25, armor: 0, mr: 0, ms: 165, r: 20, gold: 21, xp: 60 },
  caster: { hp: 300, ad: 23, range: 480, as: 0.67, armor: 0, mr: 0, ms: 165, r: 17, gold: 14, xp: 30, proj: 900 },
  cannon: { hp: 900, ad: 40, range: 300, as: 0.7, armor: 20, mr: 20, ms: 165, r: 26, gold: 60, xp: 90, proj: 900 },
  super: { hp: 1500, ad: 90, range: 170, as: 0.85, armor: 30, mr: -30, ms: 175, r: 30, gold: 60, xp: 97 },
};

// 정글 캠프 (파랑팀 쪽). 빨강팀 쪽은 점대칭으로 생성.
const CAMPS = [
  { key: 'blue', name: '푸른 수호석', x: 1625, y: 3125, hp: 1800, ad: 45, armor: 15, gold: 100, xp: 150, buff: 'blue', r: 38 },
  { key: 'wolf', name: '가시늑대', x: 1375, y: 3800, hp: 1000, ad: 28, armor: 8, gold: 70, xp: 90, r: 30 },
  { key: 'red', name: '붉은 수호석', x: 3125, y: 4500, hp: 1800, ad: 50, armor: 15, gold: 100, xp: 150, buff: 'red', r: 38 },
  { key: 'bird', name: '쪼아새 무리', x: 3800, y: 4650, hp: 900, ad: 30, armor: 5, gold: 65, xp: 80, r: 28 },
];
const EPIC = [
  { key: 'dragon', name: '원소 정령', x: 4000, y: 4000, hp: 4200, ad: 90, armor: 30, gold: 200, xp: 300, r: 55, firstAt: 120, respawn: 240 },
  { key: 'baron', name: '고대 거신', x: 2000, y: 2000, hp: 8500, ad: 160, armor: 60, gold: 300, xp: 600, r: 70, firstAt: 480, respawn: 300 },
];

module.exports = { S, NEXUS, FOUNTAIN, LANES, HEROES, SUMMONERS, ITEMS, MINIONS, CAMPS, EPIC };
