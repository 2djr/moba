// 브라우저 클라이언트
const socket = io();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TEAM_COLOR = ['#4aa3ff', '#ff5b5b', '#c9a46a'];
const TEAM_NAME = ['파랑팀', '빨강팀'];
const STATUS = [[1, '기절'], [2, '속박'], [4, '둔화'], [8, '투명'], [16, '귀환']];

let META = null, MAP = null;
let room = null, myId = null, adminMode = false, spectating = false;
let state = null, me = null;
const disp = new Map(); // 보간용 표시 위치
let cam = { x: 3000, y: 3000 }, camLock = true;
let mouse = { x: 0, y: 0, wx: 0, wy: 0, down: false };
const keys = {};

function show(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id); }

// ---------- 처음 화면 ----------
$('nick').value = localStorage.getItem('nick') || '';
function hello() {
  const n = $('nick').value.trim();
  if (!n) { $('homeErr').textContent = '닉네임을 먼저 입력하세요.'; return false; }
  localStorage.setItem('nick', n);
  socket.emit('hello', { name: n });
  return true;
}
$('btnCreate').onclick = () => { if (hello()) socket.emit('room:create'); };
$('btnJoin').onclick = () => { if (hello()) socket.emit('room:join', { code: $('codeInput').value.trim() }); };
$('codeInput').onkeydown = (e) => { if (e.key === 'Enter') $('btnJoin').click(); };
const params = new URLSearchParams(location.search);
if (params.get('code')) $('codeInput').value = params.get('code');

socket.on('connect', () => { myId = socket.id; });
socket.on('meta', (m) => { META = m; buildHeroGrid(); });
socket.on('err', (m) => { $('homeErr').textContent = m; alertLobby(m); });
socket.on('kicked', () => { room = null; show('home'); $('homeErr').textContent = '방에서 나가게 되었어요.'; });
socket.on('joined', () => { $('homeErr').textContent = ''; $('lobbyChatLog').innerHTML = ''; $('chatLog').innerHTML = ''; });

// ---------- 로비 ----------
function alertLobby(m) { const b = $('lobbyBanner'); b.textContent = m; b.classList.remove('hidden'); }
function buildHeroGrid() {
  const g = $('heroGrid'); g.innerHTML = '';
  for (const [k, h] of Object.entries(META.heroes)) {
    const d = document.createElement('div');
    d.className = 'heroCard'; d.dataset.hero = k;
    d.innerHTML = `<div class="ic">${h.icon}</div><div class="nm">${esc(h.name)}</div><div class="muted">${esc(h.title)} · ${esc(h.role)}</div><div class="sk">${h.skills.map((s) => `${s.key} ${esc(s.name)}`).join('<br>')}</div>`;
    d.onclick = () => socket.emit('pick', { hero: k });
    g.appendChild(d);
  }
}
for (const b of document.querySelectorAll('.joinTeam')) b.onclick = () => socket.emit('pick', { team: b.dataset.team === 'null' ? null : +b.dataset.team });
$('btnLeave').onclick = () => { socket.emit('room:leave'); room = null; show('home'); };
$('btnStart').onclick = () => socket.emit('room:start');
$('optBots').onchange = () => socket.emit('room:settings', { fillBots: $('optBots').checked });
$('optDiff').onchange = () => socket.emit('room:settings', { botDifficulty: $('optDiff').value });

socket.on('lobby', (r) => {
  room = r;
  if (spectating && !r.players.some((p) => p.id === myId)) return;
  const mine = r.players.find((p) => p.id === myId);
  if (!mine) return;
  $('roomCode').textContent = r.code;
  const isHost = r.host === myId;
  for (const t of ['0', '1', 'N']) $('team' + t).innerHTML = '';
  for (const p of r.players) {
    const li = document.createElement('li');
    if (p.id === myId) li.className = 'me';
    const hero = p.hero ? META.heroes[p.hero] : null;
    li.innerHTML = `<span>${p.id === r.host ? '👑 ' : ''}${esc(p.name)}${p.isBot ? ' 🤖' : ''}</span><span>${hero ? hero.icon + ' ' + esc(hero.name) : '-'}</span>`;
    $('team' + (p.team === null ? 'N' : p.team)).appendChild(li);
  }
  for (const c of document.querySelectorAll('.heroCard')) c.classList.toggle('sel', c.dataset.hero === mine.hero);
  $('hostBox').classList.toggle('hidden', !isHost || r.state !== 'lobby');
  $('optBots').checked = r.settings.fillBots;
  $('optDiff').value = r.settings.botDifficulty;
  const host = r.players.find((p) => p.id === r.host);
  $('hostNote').textContent = r.state === 'lobby' ? (isHost ? '방장입니다. 팀을 다 짜면 게임 시작을 누르세요.' : `방장(${host ? host.name : ''})이 게임을 시작할 때까지 기다려 주세요.`) : '';
  const banner = $('lobbyBanner');
  if (r.state === 'playing') { banner.textContent = '게임이 진행 중이에요. 팀을 고르면 바로 참가합니다 (봇 자리를 넘겨받아요).'; banner.classList.remove('hidden'); }
  else banner.classList.add('hidden');
  const inGame = r.state !== 'lobby' && mine.team !== null;
  if (inGame) { if ($('game').classList.contains('hidden')) enterGame(); }
  else if (!spectating && $('admin').classList.contains('hidden')) show('lobby');
  if (r.state === 'lobby') $('endScreen').classList.add('hidden');
});
socket.on('start', (d) => { MAP = d.map; if (d.spectate) { spectating = true; enterGame(); } });
socket.on('reset', () => { state = null; disp.clear(); $('endScreen').classList.add('hidden'); });

function enterGame() {
  show('game'); resize();
  $('specBar').classList.toggle('hidden', !spectating);
  $('hud').classList.toggle('hidden', spectating);
  buildSkills();
}

// ---------- 채팅 ----------
function addChat(el, m) {
  const d = document.createElement('div');
  const cls = m.team === 0 ? 'b' : m.team === 1 ? 'r' : 's';
  d.innerHTML = `<span class="${cls}">${esc(m.name)}</span>: ${esc(m.text)}`;
  el.appendChild(d); el.scrollTop = el.scrollHeight;
  while (el.children.length > 50) el.firstChild.remove();
}
socket.on('chat', (m) => { addChat($('lobbyChatLog'), m); addChat($('chatLog'), m); });
$('lobbyChatInput').onkeydown = (e) => { if (e.key === 'Enter' && e.target.value.trim()) { socket.emit('chat', e.target.value); e.target.value = ''; } };
$('chatInput').onkeydown = (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { if (e.target.value.trim()) socket.emit('chat', e.target.value); e.target.value = ''; e.target.classList.add('hidden'); e.target.blur(); }
  if (e.key === 'Escape') { e.target.classList.add('hidden'); e.target.blur(); }
};

// ---------- 게임 상태 수신 ----------
const killfeed = [];
socket.on('state', (s) => {
  if (s.hidden) return;
  state = s; me = s.me || null;
  for (const ev of s.events || []) {
    if (ev.type === 'kill') killfeed.push({ html: `<span style="color:${TEAM_COLOR[ev.killerTeam]}">${esc(ev.killer)}</span> ⚔️ <span style="color:${TEAM_COLOR[ev.victimTeam]}">${esc(ev.victim)}</span>`, t: performance.now() });
    if (ev.type === 'obj') killfeed.push({ html: `<span style="color:${TEAM_COLOR[ev.team]}">🏆 ${esc(ev.text)}</span>`, t: performance.now() });
  }
  if (s.over) showEnd(s.winner);
  updateHud();
});

function myHero() { return me && state ? state.heroes.find((h) => h.id === me.id) : null; }

// ---------- 화면 ----------
const cv = $('view'), ctx = cv.getContext('2d');
const fog = document.createElement('canvas'), fctx = fog.getContext('2d');
let zoom = 1;
function resize() {
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  fog.width = cv.width / 4; fog.height = cv.height / 4;
  zoom = Math.max(cv.width / 2000, cv.height / 1300);
}
addEventListener('resize', resize);

function toWorld(sx, sy) { return { x: (sx * devicePixelRatio - cv.width / 2) / zoom + cam.x, y: (sy * devicePixelRatio - cv.height / 2) / zoom + cam.y }; }

function lerpPos(id, x, y, dt) {
  let p = disp.get(id);
  if (!p || Math.hypot(p.x - x, p.y - y) > 500) { p = { x, y }; disp.set(id, p); }
  const k = 1 - Math.exp(-dt * 14);
  p.x += (x - p.x) * k; p.y += (y - p.y) * k;
  return p;
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if ($('game').classList.contains('hidden') || !state || !MAP) return;
  const mh = myHero();
  if (mh && mh.x !== undefined && camLock && !spectating) { const p = disp.get(mh.id) || mh; cam.x = p.x; cam.y = p.y; }
  else {
    const pan = 1400 * dt, ex = mouse.x / innerWidth, ey = mouse.y / innerHeight;
    if (keys.ArrowLeft || ex < 0.01) cam.x -= pan; if (keys.ArrowRight || ex > 0.99) cam.x += pan;
    if (keys.ArrowUp || ey < 0.01) cam.y -= pan; if (keys.ArrowDown || ey > 0.99) cam.y += pan;
  }
  cam.x = Math.max(0, Math.min(MAP.S, cam.x)); cam.y = Math.max(0, Math.min(MAP.S, cam.y));
  const w = toWorld(mouse.x, mouse.y); mouse.wx = w.x; mouse.wy = w.y;
  draw(dt, now);
  drawMinimap();
}
requestAnimationFrame(frame);

function drawMapBase(c) {
  const S = MAP.S;
  c.fillStyle = '#2d5a33'; c.fillRect(0, 0, S, S);
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = '#3a6f9a'; c.lineWidth = 340; c.beginPath(); c.moveTo(600, 600); c.lineTo(S - 600, S - 600); c.stroke();
  c.strokeStyle = '#8b7a55'; c.lineWidth = 260;
  for (const lane of Object.values(MAP.lanes)) { c.beginPath(); lane.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke(); }
  for (let t = 0; t < 2; t++) {
    const f = MAP.fountain[t];
    c.fillStyle = t ? '#5a2f33' : '#2f3f5a'; c.beginPath(); c.arc(f.x, f.y, 950, 0, 7); c.fill();
    c.fillStyle = t ? '#a04040aa' : '#4070c0aa'; c.beginPath(); c.arc(f.x, f.y, 600, 0, 7); c.fill();
  }
}

function hpBar(x, y, w, hp, max, color, shield = 0) {
  const total = Math.max(max, hp + shield);
  ctx.fillStyle = '#000c'; ctx.fillRect(x - w / 2 - 2, y - 2, w + 4, 11);
  ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, w * Math.max(0, hp) / total, 7);
  if (shield > 0) { ctx.fillStyle = '#eee'; ctx.fillRect(x - w / 2 + w * hp / total, y, w * shield / total, 7); }
}

function draw(dt, now) {
  const S = MAP.S;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b1a10'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(zoom, 0, 0, zoom, cv.width / 2 - cam.x * zoom, cv.height / 2 - cam.y * zoom);
  drawMapBase(ctx);
  const myTeam = mh() ? mh().t : -1;
  const relColor = (team, isMe) => (isMe ? '#3fbf5a' : team === 2 ? '#c9a46a' : myTeam < 0 ? TEAM_COLOR[team] : team === myTeam ? '#4aa3ff' : '#ff5b5b');

  // 건물
  for (const [id, kind, team, x, y, hp, max, alive, targetable, target] of state.structs) {
    ctx.globalAlpha = alive ? 1 : 0.35;
    ctx.fillStyle = TEAM_COLOR[team];
    ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
    if (kind === 'tower') {
      ctx.fillRect(x - 40, y - 40, 80, 80); ctx.strokeRect(x - 40, y - 40, 80, 80);
      ctx.fillStyle = '#ddd'; ctx.fillRect(x - 15, y - 70, 30, 40);
      if (alive && target) {
        const tp = disp.get(target);
        if (tp) { ctx.strokeStyle = '#ff4040aa'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x, y - 50); ctx.lineTo(tp.x, tp.y); ctx.stroke(); }
      }
      if (alive && mh() && team !== myTeam) { ctx.strokeStyle = '#ff404033'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, 750, 0, 7); ctx.stroke(); }
    } else if (kind === 'inhib') {
      ctx.beginPath(); ctx.moveTo(x, y - 55); ctx.lineTo(x + 55, y); ctx.lineTo(x, y + 55); ctx.lineTo(x - 55, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.lineTo(x + Math.cos(a) * 85, y + Math.sin(a) * 85); } ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.font = '60px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('💠', x, y + 20);
    }
    if (alive) {
      hpBar(x, y - (kind === 'tower' ? 95 : 80), 110, hp, max, relColor(team));
      if (!targetable) { ctx.font = '30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🔒', x + 70, y - 70); }
    }
    ctx.globalAlpha = 1;
  }
  // 범위 경고 이펙트
  for (const f of state.fx) {
    const col = f.team === myTeam || myTeam < 0 ? TEAM_COLOR[f.team] : '#ff3030';
    ctx.lineWidth = 6;
    if (f.type === 'warn') { ctx.fillStyle = col + '33'; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill(); ctx.stroke(); }
    else if (f.type === 'blast') { ctx.fillStyle = '#ffb04066'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill(); }
    else if (f.type === 'heal') { ctx.strokeStyle = '#60ff90'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r + 10, 0, 7); ctx.stroke(); }
    else if (f.type === 'buff') { ctx.strokeStyle = '#fff6a0'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.stroke(); }
    else if (f.type === 'levelup') { ctx.fillStyle = '#ffd166'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('LEVEL UP!', f.x, f.y - 70); }
    else { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.stroke(); }
  }
  // 미니언·몬스터
  ctx.textAlign = 'center';
  const seen = new Set();
  for (const [id, type, team, x, y, hp, max] of state.units) {
    seen.add(id);
    const p = lerpPos(id, x, y, dt);
    const r = type === 'cannon' ? 26 : type === 'super' ? 30 : type === 'melee' ? 20 : type === 'caster' ? 17 : type === 'm_baron' ? 70 : type === 'm_dragon' ? 55 : 34;
    ctx.fillStyle = team === 2 ? '#8a6a3a' : TEAM_COLOR[team];
    ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke();
    if (team === 2) { ctx.font = `${r}px sans-serif`; ctx.fillText(type === 'm_dragon' ? '🐉' : type === 'm_baron' ? '👹' : type === 'm_red' || type === 'm_blue' ? '🗿' : type === 'm_wolf' ? '🐺' : '🐦', p.x, p.y + r / 3); }
    if (hp < max || team === 2) hpBar(p.x, p.y - r - 14, Math.max(40, r * 2), hp, max, relColor(team));
  }
  // 영웅
  for (const h of state.heroes) {
    if (h.x === undefined) continue;
    seen.add(h.id);
    const p = lerpPos(h.id, h.x, h.y, dt);
    const def = META.heroes[h.h];
    const isMe = me && h.id === me.id;
    ctx.globalAlpha = h.st & 8 ? 0.45 : 1;
    ctx.fillStyle = def.color; ctx.strokeStyle = relColor(h.t); ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(p.x, p.y, 32, 0, 7); ctx.fill(); ctx.stroke();
    ctx.font = '34px sans-serif'; ctx.fillText(def.icon, p.x, p.y + 12);
    hpBar(p.x, p.y - 62, 90, h.hp, h.mhp, relColor(h.t, isMe), h.sh);
    if (h.mmp) { ctx.fillStyle = '#3f7fe0'; ctx.fillRect(p.x - 45, p.y - 53, 90 * h.mp / h.mmp, 3); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`${h.lv} ${h.n}`, p.x, p.y - 70);
    const st = STATUS.filter(([b]) => h.st & b).map(([, n]) => n).join(' ');
    if (st) { ctx.fillStyle = '#ffd166'; ctx.font = '18px sans-serif'; ctx.fillText(st, p.x, p.y + 56); }
    ctx.globalAlpha = 1;
  }
  for (const id of disp.keys()) if (!seen.has(id)) disp.delete(id);
  // 투사체
  for (const [x, y, team, kind] of state.projs) {
    const big = kind !== 'auto' && kind !== 'mauto' && kind !== 'tower';
    ctx.fillStyle = kind === 'tower' ? '#ff8040' : big ? '#fff2a0' : TEAM_COLOR[team];
    ctx.beginPath(); ctx.arc(x, y, big ? 22 : kind === 'tower' ? 14 : 8, 0, 7); ctx.fill();
  }
  // 클릭 표시
  if (clickMark && now - clickMark.t < 400) { ctx.strokeStyle = clickMark.atk ? '#ff4040' : '#60ff90'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(clickMark.x, clickMark.y, 30 * (1 - (now - clickMark.t) / 400) + 5, 0, 7); ctx.stroke(); }
  // 사거리 표시 (스킬 키 누르는 동안)
  const h0 = mh();
  if (h0 && h0.x !== undefined && hoverSkill !== null) {
    const sk = META.heroes[h0.h].skills[hoverSkill];
    const range = sk.range || sk.radius;
    if (range) { const p = disp.get(h0.id); ctx.strokeStyle = '#ffffff66'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(p.x, p.y, range, 0, 7); ctx.stroke(); }
  }
  // 전장의 안개
  if (state.vision) {
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, fog.width, fog.height);
    fctx.fillStyle = 'rgba(0,0,0,0.55)'; fctx.fillRect(0, 0, fog.width, fog.height);
    fctx.globalCompositeOperation = 'destination-out';
    const z = zoom / 4;
    fctx.setTransform(z, 0, 0, z, fog.width / 2 - cam.x * z, fog.height / 2 - cam.y * z);
    fctx.fillStyle = '#000';
    for (const [x, y, r] of state.vision) { fctx.beginPath(); fctx.arc(x, y, r, 0, 7); fctx.fill(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(fog, 0, 0, cv.width, cv.height);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 킬피드
  const kf = $('killfeed'); const nowp = performance.now();
  while (killfeed.length && nowp - killfeed[0].t > 8000) killfeed.shift();
  const html = killfeed.slice(-6).map((k) => `<div>${k.html}</div>`).join('');
  if (kf._h !== html) { kf.innerHTML = html; kf._h = html; }
}
const mh = myHero;

// ---------- 미니맵 ----------
const mm = $('minimap'), mctx = mm.getContext('2d');
function drawMinimap() {
  const k = mm.width / MAP.S;
  mctx.setTransform(k, 0, 0, k, 0, 0);
  drawMapBase(mctx);
  const myTeam = mh() ? mh().t : -1;
  for (const [, kind, team, x, y, , , alive] of state.structs) {
    if (!alive) continue;
    mctx.fillStyle = TEAM_COLOR[team];
    const s = kind === 'nexus' ? 260 : kind === 'inhib' ? 160 : 140;
    mctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  for (const [, type, team, x, y] of state.units) { mctx.fillStyle = team === 2 ? '#e0c080' : TEAM_COLOR[team]; mctx.beginPath(); mctx.arc(x, y, type.startsWith('m_') ? 90 : 50, 0, 7); mctx.fill(); }
  for (const h of state.heroes) {
    if (h.x === undefined) continue;
    mctx.fillStyle = me && h.id === me.id ? '#ffd166' : TEAM_COLOR[h.t];
    mctx.strokeStyle = '#000'; mctx.lineWidth = 40;
    mctx.beginPath(); mctx.arc(h.x, h.y, 130, 0, 7); mctx.fill(); mctx.stroke();
  }
  if (state.vision) {
    mctx.save(); mctx.fillStyle = 'rgba(0,0,0,0.45)';
    mctx.beginPath(); mctx.rect(0, 0, MAP.S, MAP.S);
    for (const [x, y, r] of state.vision) { mctx.moveTo(x + r, y); mctx.arc(x, y, r, 0, Math.PI * 2, true); }
    mctx.fill('evenodd'); mctx.restore();
  }
  const vw = cv.width / zoom, vh = cv.height / zoom;
  mctx.strokeStyle = '#fff'; mctx.lineWidth = 40; mctx.strokeRect(cam.x - vw / 2, cam.y - vh / 2, vw, vh);
}
function minimapWorld(e) { const r = mm.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * MAP.S, y: (e.clientY - r.top) / r.height * MAP.S }; }
mm.addEventListener('contextmenu', (e) => e.preventDefault());
mm.addEventListener('mousedown', (e) => {
  e.stopPropagation();
  const p = minimapWorld(e);
  if (e.button === 2) socket.emit('cmd', { type: 'move', x: p.x, y: p.y });
  else { camLock = false; cam.x = p.x; cam.y = p.y; }
});

// ---------- 입력 ----------
let clickMark = null, hoverSkill = null, moveTimer = 0;
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
function enemyUnderMouse() {
  if (!state) return null;
  const myTeam = mh() ? mh().t : -1;
  let best = null, bd = 1e9;
  const test = (id, team, x, y, r) => {
    if (team === myTeam) return;
    const p = disp.get(id) || { x, y };
    const d = Math.hypot(p.x - mouse.wx, p.y - mouse.wy);
    if (d < r + 25 && d < bd) { bd = d; best = id; }
  };
  for (const h of state.heroes) if (h.x !== undefined) test(h.id, h.t, h.x, h.y, 34);
  for (const [id, type, team, x, y] of state.units) test(id, team, x, y, type.startsWith('m_') ? 60 : 24);
  for (const [id, kind, team, x, y, , , alive] of state.structs) if (alive) test(id, team, x, y, kind === 'nexus' ? 85 : 50);
  return best;
}
function clickCommand() {
  if (spectating) return;
  const t = enemyUnderMouse();
  if (t) { socket.emit('cmd', { type: 'attack', id: t }); clickMark = { x: mouse.wx, y: mouse.wy, t: performance.now(), atk: true }; }
  else { socket.emit('cmd', { type: 'move', x: mouse.wx, y: mouse.wy }); clickMark = { x: mouse.wx, y: mouse.wy, t: performance.now() }; }
}
cv.addEventListener('mousedown', (e) => { mouse.down = true; const w = toWorld(e.clientX, e.clientY); mouse.wx = w.x; mouse.wy = w.y; clickCommand(); moveTimer = performance.now(); });
addEventListener('mouseup', () => { mouse.down = false; });
setInterval(() => { if (mouse.down && !spectating && !enemyUnderMouse()) socket.emit('cmd', { type: 'move', x: mouse.wx, y: mouse.wy }); }, 150);

const SKILL_KEYS = { q: 0, w: 1, e: 2, r: 3 };
addEventListener('keydown', (e) => {
  if ($('game').classList.contains('hidden')) return;
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  keys[e.key] = true;
  if (k === 'tab') { e.preventDefault(); showBoard(true); return; }
  if (k === 'enter') { const ci = $('chatInput'); ci.classList.remove('hidden'); ci.focus(); e.preventDefault(); return; }
  if (k === ' ') { camLock = true; e.preventDefault(); return; }
  if (k === 'y') { camLock = !camLock; return; }
  if (k === 'escape') { $('shop').classList.add('hidden'); return; }
  if (spectating) return;
  if (k in SKILL_KEYS) {
    e.preventDefault();
    const slot = SKILL_KEYS[k];
    if (e.ctrlKey || e.metaKey) socket.emit('cmd', { type: 'level', slot });
    else { socket.emit('cmd', { type: 'cast', slot, x: mouse.wx, y: mouse.wy, targetId: enemyUnderMouse() }); hoverSkill = slot; }
    return;
  }
  if (k === 'd') socket.emit('cmd', { type: 'spell', slot: 0, x: mouse.wx, y: mouse.wy });
  if (k === 'f') socket.emit('cmd', { type: 'spell', slot: 1 });
  if (k === 'b') socket.emit('cmd', { type: 'recall' });
  if (k === 's') socket.emit('cmd', { type: 'stop' });
  if (k === '1') socket.emit('cmd', { type: 'potion' });
  if (k === 'p') toggleShop();
});
addEventListener('keyup', (e) => {
  keys[e.key] = false;
  if (e.key === 'Tab') showBoard(false);
  if (e.key.toLowerCase() in SKILL_KEYS) hoverSkill = null;
});

// ---------- HUD ----------
function buildSkills() {
  const box = $('skills'); box.innerHTML = '';
  if (!me && !state) { /* 첫 상태 수신 전 */ }
  for (let i = 0; i < 4; i++) {
    const d = document.createElement('div');
    d.className = 'skill'; d.id = 'sk' + i;
    d.innerHTML = `<span class="k">${'QWER'[i]}</span><span class="nm"></span><div class="pips"></div><div class="cd hidden"></div><button class="up hidden">+</button>`;
    d.querySelector('.up').onclick = (e) => { e.stopPropagation(); socket.emit('cmd', { type: 'level', slot: i }); };
    d.onmouseenter = () => showTip(d, i); d.onmouseleave = hideTip;
    box.appendChild(d);
  }
  for (let i = 0; i < 2; i++) {
    const d = document.createElement('div');
    d.className = 'skill spell'; d.id = 'sp' + i;
    d.innerHTML = `<span class="k">${'DF'[i]}</span><span class="nm">${esc(META.summoners[i].name)}</span><div class="cd hidden"></div>`;
    box.appendChild(d);
  }
  const pot = document.createElement('div');
  pot.className = 'skill spell'; pot.id = 'potSlot';
  pot.innerHTML = '<span class="k">1</span><span class="nm">🧪</span><span id="potN"></span>';
  pot.onclick = () => socket.emit('cmd', { type: 'potion' });
  box.appendChild(pot);
}
function showTip(el, i) {
  const h = mh(); if (!h) return;
  const sk = META.heroes[h.h].skills[i];
  const t = $('tooltip');
  const lv = me ? me.skillLv[i] : 0;
  const pick = (a) => (Array.isArray(a) ? a[Math.max(0, Math.min(a.length - 1, lv - 1))] : a);
  t.innerHTML = `<b>${esc(sk.name)}</b> (${sk.key})<br>${esc(sk.desc)}<br><span class="muted">재사용 ${pick(sk.cd)}초 · 마나 ${sk.mana}${sk.dmg ? ' · 피해 ' + pick(sk.dmg) : ''}${sk.range ? ' · 사거리 ' + sk.range : ''}</span>`;
  const r = el.getBoundingClientRect();
  t.style.left = r.left + 'px'; t.style.top = r.top - 110 + 'px';
  t.classList.remove('hidden');
}
function hideTip() { $('tooltip').classList.add('hidden'); }

let lastHud = 0;
function updateHud() {
  if (!state) return;
  $('scoreB').textContent = state.score[0]; $('scoreR').textContent = state.score[1];
  $('clock').textContent = `${Math.floor(state.time / 60)}:${String(state.time % 60).padStart(2, '0')}`;
  const camp = Object.fromEntries(state.camps);
  const tb = state.tb;
  const ob = [`🐉 ${camp.dragon ? fmt(camp.dragon) : '등장'}`, `👹 ${camp.baron ? fmt(camp.baron) : '등장'}`];
  for (let t = 0; t < 2; t++) { if (tb[t].d) ob.push(`<span style="color:${TEAM_COLOR[t]}">🐉x${tb[t].d}</span>`); if (tb[t].b) ob.push(`<span style="color:${TEAM_COLOR[t]}">👹${fmt(tb[t].b)}</span>`); }
  $('objInfo').innerHTML = ob.join(' · ');
  if (!$('board').classList.contains('hidden')) showBoard(true);
  const h = mh();
  if (!me || !h) return;
  const def = META.heroes[h.h];
  $('pIcon').textContent = def.icon; $('pLevel').textContent = h.lv;
  if (h.hp !== undefined) {
    $('hpFill').style.width = (100 * h.hp / h.mhp) + '%'; $('hpText').textContent = `${h.hp} / ${h.mhp}${h.sh ? ' (+' + h.sh + ')' : ''}`;
    $('mpFill').style.width = (h.mmp ? 100 * h.mp / h.mmp : 0) + '%'; $('mpText').textContent = h.mmp ? `${h.mp} / ${h.mmp}` : '마나 없음';
  }
  $('xpFill').style.width = (h.lv >= 18 ? 100 : 100 * me.xp / me.xpNeed) + '%';
  for (let i = 0; i < 4; i++) {
    const el = $('sk' + i); if (!el) continue;
    const sk = def.skills[i];
    el.querySelector('.nm').textContent = sk.name;
    const max = i === 3 ? 3 : 5;
    el.querySelector('.pips').innerHTML = Array.from({ length: max }, (_, j) => `<i class="${j < me.skillLv[i] ? 'on' : ''}"></i>`).join('');
    const cd = el.querySelector('.cd');
    cd.classList.toggle('hidden', !me.cd[i]); cd.textContent = me.cd[i] >= 10 ? Math.ceil(me.cd[i]) : me.cd[i].toFixed(1);
    el.classList.toggle('locked', !me.skillLv[i]);
    el.classList.toggle('nomana', h.mp !== undefined && h.mp < sk.mana);
    const canUp = me.skillPts > 0 && me.skillLv[i] < max && (i === 3 ? me.skillLv[3] < [6, 11, 16].filter((l) => h.lv >= l).length : me.skillLv[i] < Math.ceil(h.lv / 2));
    el.querySelector('.up').classList.toggle('hidden', !canUp);
  }
  for (let i = 0; i < 2; i++) { const cd = $('sp' + i).querySelector('.cd'); cd.classList.toggle('hidden', !me.spellCd[i]); cd.textContent = me.spellCd[i]; }
  $('potN').textContent = me.potions;
  const it = $('items');
  const itemsKey = h.items.join(',');
  if (it._k !== itemsKey) {
    it._k = itemsKey; it.innerHTML = '';
    for (let i = 0; i < 6; i++) {
      const k = h.items[i]; const d = document.createElement('div');
      d.className = 'itemSlot'; d.textContent = k ? META.items[k].icon : ''; d.title = k ? META.items[k].name + ' (우클릭: 판매)' : '';
      d.oncontextmenu = (e) => { e.preventDefault(); if (k) socket.emit('cmd', { type: 'sell', idx: i }); };
      it.appendChild(d);
    }
  }
  $('gold').textContent = me.gold;
  const s = me.stats;
  $('stats').innerHTML = `공격력 ${s.ad} · 주문력 ${s.ap} · 방어 ${s.armor} · 마저 ${s.mr}<br>공속 ${s.as} · 이속 ${s.ms} · 치명 ${s.crit}% · 가속 ${s.ah}${me.buffs.length ? '<br>' + me.buffs.map((b) => (b === 'red' ? '🔴 붉은 분노' : '🔵 푸른 지혜')).join(' ') : ''}`;
  $('recallBar').classList.toggle('hidden', !me.recall); $('recallT').textContent = me.recall;
  const dead = $('deadOverlay');
  dead.classList.toggle('hidden', !h.dead); if (h.dead) dead.innerHTML = `사망! ${h.rs}초 후 부활<br><span style="font-size:14px">지금 상점(P)에서 아이템을 살 수 있어요</span>`;
  if (!$('shop').classList.contains('hidden')) renderShop();
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// ---------- 상점 ----------
$('btnShop').onclick = () => toggleShop();
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => $(b.dataset.close).classList.add('hidden');
function toggleShop() { $('shop').classList.toggle('hidden'); renderShop(); }
const STAT_NAMES = { ad: '공격력', ap: '주문력', hp: '체력', mp: '마나', armor: '방어력', mr: '마법 저항', as: '공격 속도', ms: '이동 속도', crit: '치명타', ls: '생명력 흡수', ah: '스킬 가속', hpRegen: '체력 재생' };
function renderShop() {
  if (!me) return;
  $('shopNote').textContent = me.canShop ? `💰 ${me.gold}` : '우물(기지)에 있거나 죽었을 때만 살 수 있어요';
  const g = $('shopGrid');
  const key = me.gold + ':' + me.canShop;
  if (g._k === key) return; g._k = key;
  g.innerHTML = '';
  const items = Object.entries(META.items).sort((a, b) => a[1].cost - b[1].cost);
  for (const [k, it] of items) {
    const d = document.createElement('div');
    d.className = 'shopItem' + (me.gold < it.cost || !me.canShop ? ' poor' : '');
    const stats = Object.entries(STAT_NAMES).filter(([s]) => it[s]).map(([s, n]) => `${n} +${s === 'as' || s === 'crit' || s === 'ls' ? Math.round(it[s] * 100) + '%' : it[s]}`);
    if (k === 'potion') stats.push('10초 동안 체력 150 회복 (최대 5개)');
    if (it.boots) stats.push('장화는 하나만 (상위 장화 구매 시 교체)');
    d.innerHTML = `<div class="top"><span>${it.icon} ${esc(it.name)}</span><span style="color:#ffd166">${it.cost}</span></div><div class="muted">${stats.join('<br>')}</div>`;
    d.onclick = () => socket.emit('cmd', { type: 'buy', item: k });
    g.appendChild(d);
  }
}

// ---------- 점수판 / 종료 ----------
function showBoard(on) {
  const b = $('board');
  b.classList.toggle('hidden', !on);
  if (!on || !state) return;
  const rows = [...state.heroes].sort((a, b) => a.t - b.t).map((h) => `<tr class="t${h.t}"><td>${META.heroes[h.h].icon} ${esc(h.n)}${h.bot ? ' 🤖' : ''}</td><td>${h.lv}</td><td>${h.k}/${h.d}/${h.a}</td><td>${h.cs}</td><td>${h.items.map((k) => META.items[k].icon).join('')}</td><td>${h.dead ? '💀 ' + h.rs + 's' : ''}</td></tr>`).join('');
  b.innerHTML = `<div class="modalHead"><b>점수판</b> <span style="color:${TEAM_COLOR[0]}">파랑 ${state.score[0]}</span> : <span style="color:${TEAM_COLOR[1]}">${state.score[1]} 빨강</span></div><table><tr><th>영웅</th><th>Lv</th><th>K/D/A</th><th>CS</th><th>아이템</th><th></th></tr>${rows}</table>`;
}
function showEnd(winner) {
  const e = $('endScreen');
  if (!e.classList.contains('hidden')) return;
  const h = mh();
  const mine = h ? h.t : -1;
  const title = mine < 0 ? `${TEAM_NAME[winner]} 승리` : mine === winner ? '🏆 승리!' : '패배...';
  const isHost = room && room.host === myId;
  e.innerHTML = `<h1>${title}</h1><p>${TEAM_NAME[winner]}이 상대 넥서스를 파괴했습니다.</p>${isHost ? '<button id="btnBackLobby" class="primary">로비로 돌아가기</button>' : '<p class="muted">방장이 로비로 돌아가기를 누르면 다시 팀을 짤 수 있어요.</p>'}<button id="btnShowBoard">점수판 보기</button>`;
  e.classList.remove('hidden');
  if (isHost) $('btnBackLobby').onclick = () => socket.emit('room:reset');
  $('btnShowBoard').onclick = () => showBoard($('board').classList.contains('hidden'));
}

// ---------- 관리자 ----------
$('btnAdmin').onclick = () => { show('admin'); };
$('btnAdminBack').onclick = () => show(room ? 'lobby' : 'home');
$('btnAdminLogin').onclick = () => socket.emit('admin:login', $('adminPw').value);
$('adminPw').onkeydown = (e) => { if (e.key === 'Enter') $('btnAdminLogin').click(); };
socket.on('admin:fail', () => { $('adminErr').textContent = '비밀번호가 틀렸어요.'; });
socket.on('admin:ok', () => { adminMode = true; $('adminLogin').classList.add('hidden'); $('adminPanel').classList.remove('hidden'); });
$('admLock').onchange = () => socket.emit('admin', { action: 'lock', value: $('admLock').checked });
const SETTING_FIELDS = [
  ['fillBots', '빈 자리 봇', 'bool'], ['allowChat', '채팅 허용', 'bool'], ['botDifficulty', '봇 난이도', 'diff'],
  ['goldMult', '골드 배율', 'num'], ['xpMult', '경험치 배율', 'num'], ['respawnMult', '부활 시간 배율', 'num'], ['minionInterval', '미니언 간격(초)', 'num'], ['startGold', '시작 골드', 'num'],
];
function settingsForm(s, prefix) {
  return SETTING_FIELDS.map(([k, n, t]) => {
    if (t === 'bool') return `<label><input type="checkbox" data-s="${k}" ${s[k] ? 'checked' : ''}> ${n}</label>`;
    if (t === 'diff') return `<label>${n} <select data-s="${k}">${['easy', 'normal', 'hard'].map((v) => `<option value="${v}" ${s[k] === v ? 'selected' : ''}>${{ easy: '쉬움', normal: '보통', hard: '어려움' }[v]}</option>`).join('')}</select></label>`;
    return `<label>${n} <input type="number" step="any" data-s="${k}" value="${s[k]}"></label>`;
  }).join('');
}
function readForm(el) {
  const o = {};
  for (const i of el.querySelectorAll('[data-s]')) o[i.dataset.s] = i.type === 'checkbox' ? i.checked : i.tagName === 'SELECT' ? i.value : Number(i.value);
  return o;
}
$('btnSaveDefaults').onclick = () => socket.emit('admin', { action: 'defaults', settings: readForm($('admDefaults')) });
let adminFocus = false;
socket.on('admin:rooms', (d) => {
  $('admLock').checked = d.locked;
  // 입력 중에는 폼을 다시 그리지 않음
  if (document.activeElement && $('admin').contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return;
  $('admDefaults').innerHTML = settingsForm(d.defaults);
  const box = $('adminRooms');
  if (!d.rooms.length) { box.innerHTML = '<div class="adminRoom muted">아직 만들어진 방이 없어요.</div>'; return; }
  box.innerHTML = d.rooms.map((r) => {
    const st = { lobby: '대기 중', playing: `진행 중 ${fmt(r.time)} (${r.score[0]}:${r.score[1]})`, ended: `종료 (${r.winner === 0 ? '파랑' : '빨강'} 승)` }[r.state];
    const rows = r.players.map((p) => `<tr><td>${p.id === r.host ? '👑 ' : ''}${esc(p.name)}${p.isBot ? ' 🤖' : ''}</td><td style="color:${p.team === null ? '#aaa' : TEAM_COLOR[p.team]}">${p.team === null ? '대기' : TEAM_NAME[p.team]}</td><td>${p.hero ? META.heroes[p.hero].icon + ' ' + esc(META.heroes[p.hero].name) : '-'}</td>
      <td class="btns"><button class="small" data-a="move" data-c="${r.code}" data-p="${p.id}" data-t="0">파랑으로</button><button class="small" data-a="move" data-c="${r.code}" data-p="${p.id}" data-t="1">빨강으로</button><button class="small" data-a="move" data-c="${r.code}" data-p="${p.id}" data-t="null">대기로</button>${p.isBot ? '' : `<button class="small" data-a="host" data-c="${r.code}" data-p="${p.id}">방장 지정</button>`}<button class="small" data-a="kick" data-c="${r.code}" data-p="${p.id}">강퇴</button></td></tr>`).join('');
    return `<div class="adminRoom"><h3>방 ${r.code} · ${st}</h3><table>${rows}</table>
      <div class="btns"><button data-a="start" data-c="${r.code}" class="primary">시작</button><button data-a="reset" data-c="${r.code}">로비로 초기화</button><button data-a="end" data-c="${r.code}" data-w="0">파랑 승리로 종료</button><button data-a="end" data-c="${r.code}" data-w="1">빨강 승리로 종료</button><button data-a="watch" data-c="${r.code}">관전 (전체 시야)</button><button data-a="close" data-c="${r.code}">방 닫기</button></div>
      <details><summary>이 방 설정</summary><div class="settingsForm" id="rs${r.code}">${settingsForm(r.settings)}</div><button data-a="settings" data-c="${r.code}">설정 저장</button></details></div>`;
  }).join('');
});
$('adminRooms').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const d = { action: b.dataset.a, code: b.dataset.c };
  if (b.dataset.p) d.player = b.dataset.p;
  if (b.dataset.t) d.team = b.dataset.t === 'null' ? null : +b.dataset.t;
  if (b.dataset.w) d.winner = +b.dataset.w;
  if (d.action === 'settings') d.settings = readForm($('rs' + d.code));
  if (d.action === 'watch') { spectating = true; watchCode = d.code; }
  socket.emit('admin', d);
});
let watchCode = null;
$('btnUnwatch').onclick = () => { socket.emit('admin', { action: 'unwatch', code: watchCode }); spectating = false; state = null; disp.clear(); show('admin'); };
