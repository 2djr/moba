// 서버: 정적 파일 + Socket.IO + 방(코드) 관리 + 관리자 모드
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const D = require('./game/data');
const { Game, TICK } = require('./game/game');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '6878';
const DEFAULT_SETTINGS = { fillBots: true, botDifficulty: 'normal', goldMult: 1, xpMult: 1, respawnMult: 1, minionInterval: 30, startGold: 500, allowChat: true };
const HERO_KEYS = Object.keys(D.HEROES);
const LANES = ['top', 'mid', 'bot', 'bot', 'mid'];

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (_, res) => res.send('ok'));
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map(); // code -> room
let roomsLocked = false; // 관리자가 새 방 만들기를 막을 수 있음

const clean = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
function newCode() {
  for (;;) { const c = String(Math.floor(1000 + Math.random() * 9000)); if (!rooms.has(c)) return c; }
}

function roomView(r) {
  return {
    code: r.code, host: r.host, state: r.state, settings: r.settings,
    players: [...r.players.values()].map((p) => ({ id: p.id, name: p.name, team: p.team, hero: p.hero, isBot: p.isBot })),
    winner: r.game ? r.game.winner : null,
  };
}
function sendLobby(r) { io.to('room:' + r.code).emit('lobby', roomView(r)); sendAdmin(); }
function sendAdmin() {
  io.to('admins').emit('admin:rooms', { locked: roomsLocked, defaults: DEFAULT_SETTINGS, rooms: [...rooms.values()].map((r) => ({ ...roomView(r), time: r.game ? Math.floor(r.game.time) : 0, score: r.game ? r.game.score : [0, 0] })) });
}
const humans = (r) => [...r.players.values()].filter((p) => !p.isBot);
const teamCount = (r, t) => [...r.players.values()].filter((p) => p.team === t).length;

function leaveRoom(socket) {
  const code = socket.data.room;
  if (!code) return;
  const r = rooms.get(code);
  socket.leave('room:' + code);
  socket.data.room = null;
  if (!r) return;
  const p = r.players.get(socket.id);
  r.players.delete(socket.id);
  if (p && r.game) {
    // 게임 중에 나가면 봇이 대신 조종
    const h = [...r.game.ents.values()].find((e) => e.kind === 'hero' && e.playerId === p.id);
    if (h) {
      const bot = { id: 'bot' + Math.random().toString(36).slice(2, 8), name: p.name + '(봇)', team: p.team, hero: p.hero, isBot: true };
      r.players.set(bot.id, bot);
      h.playerId = bot.id; h.isBot = true; h.name = bot.name; h.bot = { lane: LANES[teamCount(r, p.team) % 5], next: 0 };
    }
  }
  if (!humans(r).length) { rooms.delete(code); sendAdmin(); return; }
  if (r.host === socket.id) r.host = humans(r)[0].id;
  sendLobby(r);
}

function joinRoom(socket, r) {
  leaveRoom(socket);
  socket.join('room:' + r.code);
  socket.data.room = r.code;
  r.players.set(socket.id, { id: socket.id, name: socket.data.name, team: null, hero: null, isBot: false });
  if (!r.host || !r.players.has(r.host)) r.host = socket.id;
  socket.emit('joined', { code: r.code });
  sendLobby(r);
}

function pick(r, p, team, hero) {
  if (team !== 0 && team !== 1 && team !== null) return;
  if (hero && !HERO_KEYS.includes(hero)) return;
  if (team !== null && p.team !== team && teamCount(r, team) >= 5) {
    // 게임 중이면 봇 자리를 넘겨받을 수 있음
    const bot = [...r.players.values()].find((x) => x.isBot && x.team === team);
    if (!bot) return;
    r.players.delete(bot.id);
    if (r.game) {
      const h = [...r.game.ents.values()].find((e) => e.kind === 'hero' && e.playerId === bot.id);
      if (h) { h.playerId = p.id; h.isBot = false; h.bot = null; h.name = p.name; p.team = team; p.hero = h.heroKey; return; }
    }
  }
  const was = p.team;
  p.team = team;
  if (hero) p.hero = hero;
  if (r.game && team !== null && was === null) {
    p.hero = p.hero || HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)];
    r.game.spawnHero(p);
  } else if (r.game && was !== team) {
    // 게임 중 팀 이동: 영웅을 새로 만듦
    const old = [...r.game.ents.values()].find((e) => e.kind === 'hero' && e.playerId === p.id);
    if (old) r.game.ents.delete(old.id);
    if (team !== null) r.game.spawnHero(p);
  }
}

function startGame(r) {
  if (r.state === 'playing') return;
  // 결과 화면에서 다시 시작할 때 이전 봇 제거
  for (const p of [...r.players.values()]) if (p.isBot) r.players.delete(p.id);
  for (const p of r.players.values()) if (p.team !== null && !p.hero) p.hero = HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)];
  if (r.settings.fillBots) {
    for (const team of [0, 1]) {
      while (teamCount(r, team) < 5) {
        const used = [...r.players.values()].filter((p) => p.team === team).map((p) => p.hero);
        const free = HERO_KEYS.filter((k) => !used.includes(k));
        const hero = (free.length ? free : HERO_KEYS)[Math.floor(Math.random() * (free.length || HERO_KEYS.length))];
        const id = 'bot' + Math.random().toString(36).slice(2, 8);
        r.players.set(id, { id, name: `${D.HEROES[hero].name}봇`, team, hero, isBot: true });
      }
    }
  }
  r.game = new Game(r.settings);
  const perTeam = [0, 0];
  for (const p of r.players.values()) {
    if (p.team === null) continue;
    p.lane = LANES[perTeam[p.team]++ % 5];
    r.game.spawnHero(p);
  }
  r.state = 'playing';
  io.to('room:' + r.code).emit('start', { map: mapInfo() });
  sendLobby(r);
}

function resetRoom(r) {
  r.game = null; r.state = 'lobby';
  for (const p of [...r.players.values()]) if (p.isBot) r.players.delete(p.id);
  io.to('room:' + r.code).emit('reset');
  sendLobby(r);
}

function mapInfo() {
  return { S: D.S, lanes: D.LANES, fountain: D.FOUNTAIN, nexus: D.NEXUS, heroes: D.HEROES, items: D.ITEMS, summoners: D.SUMMONERS };
}

io.on('connection', (socket) => {
  socket.data.name = '플레이어';
  socket.emit('meta', { heroes: D.HEROES, items: D.ITEMS, summoners: D.SUMMONERS });

  socket.on('hello', (d) => { socket.data.name = clean(d && d.name, 12) || '플레이어'; });

  socket.on('room:create', () => {
    if (roomsLocked && !socket.data.admin) return socket.emit('err', '지금은 선생님이 새 방 만들기를 막아두었어요.');
    const r = { code: newCode(), host: socket.id, state: 'lobby', players: new Map(), settings: { ...DEFAULT_SETTINGS }, game: null };
    rooms.set(r.code, r);
    joinRoom(socket, r);
  });
  socket.on('room:join', (d) => {
    const r = rooms.get(clean(d && d.code, 8));
    if (!r) return socket.emit('err', '그 코드의 방이 없어요. 코드를 다시 확인해 주세요.');
    if (humans(r).length >= 10) return socket.emit('err', '방이 가득 찼어요 (10명).');
    joinRoom(socket, r);
    if (r.state === 'playing') socket.emit('start', { map: mapInfo() });
  });
  socket.on('room:leave', () => leaveRoom(socket));

  const myRoom = () => rooms.get(socket.data.room);
  socket.on('pick', (d) => {
    const r = myRoom(); if (!r || !d) return;
    const p = r.players.get(socket.id); if (!p) return;
    pick(r, p, d.team === undefined ? p.team : d.team, d.hero);
    sendLobby(r);
  });
  socket.on('room:start', () => { const r = myRoom(); if (r && r.host === socket.id && humans(r).some((p) => p.team !== null)) startGame(r); });
  socket.on('room:reset', () => { const r = myRoom(); if (r && r.host === socket.id && r.state !== 'lobby') resetRoom(r); });
  socket.on('room:settings', (d) => {
    const r = myRoom(); if (!r || r.host !== socket.id || !d) return;
    if (typeof d.fillBots === 'boolean') r.settings.fillBots = d.fillBots;
    if (['easy', 'normal', 'hard'].includes(d.botDifficulty)) r.settings.botDifficulty = d.botDifficulty;
    sendLobby(r);
  });
  socket.on('cmd', (c) => {
    const r = myRoom(); if (!r || !r.game || !c) return;
    const h = [...r.game.ents.values()].find((e) => e.kind === 'hero' && e.playerId === socket.id);
    if (h) r.game.command(h, c);
  });
  let lastChat = 0;
  socket.on('chat', (text) => {
    const r = myRoom(); if (!r || !r.settings.allowChat || Date.now() - lastChat < 800) return;
    lastChat = Date.now();
    const msg = clean(text, 100); if (!msg) return;
    const p = r.players.get(socket.id);
    io.to('room:' + r.code).emit('chat', { name: socket.data.name, team: p ? p.team : null, text: msg });
  });

  // ----- 관리자 -----
  socket.on('admin:login', (pw) => {
    if (String(pw) !== ADMIN_PASSWORD) return socket.emit('admin:fail');
    socket.data.admin = true;
    socket.join('admins');
    socket.emit('admin:ok');
    sendAdmin();
  });
  socket.on('admin', (d) => {
    if (!socket.data.admin || !d) return;
    if (d.action === 'lock') { roomsLocked = !!d.value; return sendAdmin(); }
    if (d.action === 'defaults') { applySettings(DEFAULT_SETTINGS, d.settings || {}); return sendAdmin(); }
    const r = rooms.get(String(d.code)); if (!r) return;
    switch (d.action) {
      case 'start': startGame(r); break;
      case 'reset': resetRoom(r); break;
      case 'end': if (r.game && !r.game.over) { r.game.over = true; r.game.winner = d.winner === 1 ? 1 : 0; r.game.log('end', { winner: r.game.winner }); r.state = 'ended'; } break;
      case 'kick': {
        const s = io.sockets.sockets.get(d.player);
        if (s) { s.emit('kicked'); leaveRoom(s); }
        else if (r.players.get(d.player)?.isBot) r.players.delete(d.player);
        break;
      }
      case 'move': { const p = r.players.get(d.player); if (p) pick(r, p, d.team === null ? null : d.team === 1 ? 1 : 0); break; }
      case 'host': if (r.players.has(d.player) && !r.players.get(d.player).isBot) r.host = d.player; break;
      case 'settings': applySettings(r.settings, d.settings || {}); break;
      case 'close': for (const p of humans(r)) { const s = io.sockets.sockets.get(p.id); if (s) { s.emit('kicked'); leaveRoom(s); } } rooms.delete(r.code); break;
      case 'watch': socket.join('room:' + r.code); socket.data.watch = r.code; socket.emit('start', { map: mapInfo(), spectate: true }); break;
      case 'unwatch': socket.leave('room:' + r.code); socket.data.watch = null; break;
    }
    if (rooms.has(r.code)) sendLobby(r); else sendAdmin();
  });

  socket.on('disconnect', () => leaveRoom(socket));
});

function applySettings(s, d) {
  if (typeof d.fillBots === 'boolean') s.fillBots = d.fillBots;
  if (typeof d.allowChat === 'boolean') s.allowChat = d.allowChat;
  if (['easy', 'normal', 'hard'].includes(d.botDifficulty)) s.botDifficulty = d.botDifficulty;
  const num = (k, lo, hi) => { const v = Number(d[k]); if (isFinite(v) && d[k] !== '' && d[k] !== undefined) s[k] = Math.max(lo, Math.min(hi, v)); };
  num('goldMult', 0.5, 5); num('xpMult', 0.5, 5); num('respawnMult', 0.1, 3); num('minionInterval', 10, 90); num('startGold', 0, 20000);
}

// ----- 게임 루프 -----
let tickNo = 0;
setInterval(() => {
  tickNo++;
  for (const r of rooms.values()) {
    if (!r.game) continue;
    const g = r.game;
    g.tick();
    if (g.over && r.state === 'playing') { r.state = 'ended'; sendLobby(r); }
    if (tickNo % 2) continue; // 15Hz로 전송
    const snaps = {};
    const snap = (t) => snaps[t] || (snaps[t] = g.snapshot(t));
    const events = g.events; g.events = [];
    const heroes = new Map();
    for (const e of g.ents.values()) if (e.kind === 'hero') heroes.set(e.playerId, e);
    for (const sid of io.sockets.adapter.rooms.get('room:' + r.code) || []) {
      const s = io.sockets.sockets.get(sid); if (!s) continue;
      const h = heroes.get(sid);
      if (h) s.emit('state', { ...snap(h.team), me: g.privateState(h), events });
      else if (s.data.admin) s.emit('state', { ...snap(-1), events, spectate: true });
      else s.emit('state', { hidden: true, time: Math.floor(g.time), score: g.score, over: g.over, winner: g.winner });
    }
  }
}, TICK * 1000);

server.listen(PORT, () => console.log(`MOBA 서버 실행 중: http://localhost:${PORT}  (관리자 비밀번호는 ADMIN_PASSWORD 환경변수)`));
