// ==========================================================================
// PULSE RICOCHET: Automated Game Engine & Logic Test Suite
// Run with: node test-game-logic.js
// ==========================================================================
const assert = require('assert');
const { CONSTANTS, CORE_TYPES, SKILL_POOL, P2PGameRoom } = require('./js/game-engine');
const { buildMatrix } = require('./js/qrcode');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('Running PULSE RICOCHET automated tests...\n');

test('1. Lobby: add players, bots, config & mode switch', () => {
  const room = new P2PGameRoom('TEST1', null);
  const p1 = room.addPlayer('h1', 'HostAlice', true);
  const p2 = room.addPlayer('g1', 'GuestBob', false);
  assert.strictEqual(room.players.length, 2);
  assert.strictEqual(p1.isHost, true);
  assert.strictEqual(p2.isHost, false);

  room.updatePlayerConfig('g1', { coreType: 'prism', name: 'PrismBob' });
  assert.strictEqual(p2.coreType, 'prism');
  assert.strictEqual(p2.name, 'PrismBob');

  room.fillBots(4);
  assert.strictEqual(room.players.length, 4);

  room.setGameMode('VS_DUO');
  assert.strictEqual(room.gameMode, 'VS_DUO');
  assert.strictEqual(p1.team, 'BLUE');
  assert.strictEqual(p2.team, 'RED');

  room.removeBots();
  assert.strictEqual(room.players.length, 2);
});

test('2. Physics: slingshot shoot & wall ricochet reflection', () => {
  const room = new P2PGameRoom('TEST2', null);
  const p1 = room.addPlayer('h1', 'Shooter', true);
  room.setGameMode('COOP');
  room.startGame();

  // Place near right wall and shoot toward it
  p1.x = CONSTANTS.ARENA_SIZE - 40;
  p1.y = 700;
  p1.vx = 0;
  p1.vy = 0;
  p1.cooldown = 0;

  room.handlePlayerInput('h1', { type: 'shoot', angle: 0, power: 1.0 });
  assert(p1.vx > 500, 'Player should accelerate right after shooting');

  for (let i = 0; i < 6; i++) {
    room.tick(1 / 30);
  }
  assert(p1.vx < 0, 'Player should bounce off right wall and reverse vx');
  assert(p1.bounces >= 1, 'Bounce count should increment');

  // Mid-motion re-shoot: even while moving fast (speed > 145), cooldown=0 allows immediate redirect!
  p1.cooldown = 0;
  assert(Math.hypot(p1.vx, p1.vy) > 200, 'Player should still be moving fast');
  room.handlePlayerInput('h1', { type: 'shoot', angle: Math.PI / 2, power: 1.0 });
  assert(p1.vy > 400 && Math.abs(p1.vx) < 1, 'Player should immediately redirect downward mid-flight');
});

test('3. CO-OP: cross-ricochet synergy & ally revive', () => {
  const room = new P2PGameRoom('TEST3', null);
  const p1 = room.addPlayer('h1', 'P1', true);
  const p2 = room.addPlayer('g1', 'P2', false);
  room.setGameMode('COOP');
  room.startGame();

  // Both humans complete initial 3-pick -> immediately resumes without waiting 20s
  room.handlePlayerInput('h1', { type: 'choose_initial_loadout', skillIds: ['clone', 'spark', 'bounce_nova'] });
  room.handlePlayerInput('g1', { type: 'choose_initial_loadout', skillIds: ['mega', 'quick', 'vampire'] });
  assert.strictEqual(room.paused, false);

  // Same team collision -> cross ricochet event
  p1.x = 700; p1.y = 700; p1.vx = 400; p1.vy = 0;
  p2.x = 735; p2.y = 700; p2.vx = -400; p2.vy = 0;
  room.tick(1 / 30);
  const payload = room.getBroadcastPayload();
  assert(
    payload.events.some(e => e.type === 'cross_ricochet'),
    'Same-team collision should trigger cross_ricochet event'
  );

  // Downed ally revive on touch
  p2.downed = true;
  p2.hp = 0;
  p1.x = 500; p1.y = 500;
  p2.x = 510; p2.y = 500;
  room.tick(1 / 30);
  assert.strictEqual(p2.downed, false, 'Touching downed ally should revive them');
  assert(p2.hp > 0, 'Revived ally should have positive HP');
});

test('4. CO-OP Solo: level-up pauses game & resumes after 3-choice pick', () => {
  const room = new P2PGameRoom('TEST4', null);
  const p1 = room.addPlayer('h1', 'Slayer', true);
  room.addBot(); // Bot present, but still 1 human -> Solo pause mode!
  room.setGameMode('COOP');
  room.startGame();

  // Grant enough EXP for level up
  room._grantExp(p1, 100);
  assert(p1.level >= 2, 'Player should level up');
  assert.strictEqual(room.paused, true, 'Game should pause during solo module selection');
  assert(Array.isArray(p1.pendingChoices) && p1.pendingChoices.length === 3, 'Should offer 3 skills');

  const timerSnapshot = room.matchTimer;
  room.tick(1 / 30);
  assert.strictEqual(room.matchTimer, timerSnapshot, 'Match timer must not advance while paused');

  const chosenId = p1.pendingChoices[0].id;
  room.handlePlayerInput('h1', { type: 'choose_skill', skillId: chosenId });
  assert.strictEqual(p1.pendingChoices, null, 'Pending choices cleared after pick');
  assert.strictEqual(room.paused, false, 'Game should resume after picking module');
  assert.strictEqual(p1.skills[chosenId], 1, 'Skill level should be 1');

  // Direct enemy strike
  room.enemies = [{
    id: 'e1', kind: 'triangle', x: 745, y: 700, vx: 0, vy: 0,
    r: 19, hp: 10, maxHp: 30, baseSpeed: 100, mass: 1, dmg: 10, exp: 20,
    color: '#fb7185', shootTimer: 1, hitFlash: 0
  }];
  p1.x = 700; p1.y = 700; p1.vx = 500; p1.vy = 0;
  room.tick(1 / 30);
  assert.strictEqual(room.enemies.length, 0, 'High-speed strike should destroy low-HP enemy');
  assert(p1.kills >= 1, 'Kill counter should increment');
});

test('7. CO-OP Online (2+ humans): 20s initial 3-pick, forced pick timeout & no-pause level-up', () => {
  const room = new P2PGameRoom('TEST7', null);
  const p1 = room.addPlayer('h1', 'Host', true);
  const p2 = room.addPlayer('g1', 'Guest', false);
  room.updatePlayerConfig('h1', { loadout: ['gravity', 'orbital', 'vampire'] });
  room.setGameMode('COOP');
  room.startGame();

  // Online CO-OP starts in 20s initial module selection pause
  assert.strictEqual(room.paused, true);
  assert.strictEqual(room.pauseTimer, 20);
  assert.strictEqual(p1.pendingInitialPick, true);
  assert.strictEqual(p2.pendingInitialPick, true);

  // p1 picks 3 modules; still paused waiting for p2
  room.handlePlayerInput('h1', { type: 'choose_initial_loadout', skillIds: ['gravity', 'orbital', 'vampire'] });
  assert.strictEqual(p1.pendingInitialPick, false);
  assert.strictEqual(p1.skills.gravity, 1);
  assert.strictEqual(p1.skills.orbital, 1);
  assert.strictEqual(p1.skills.vampire, 1);
  assert.strictEqual(room.paused, true, 'Still paused while guest has not picked');

  // Simulate 20 seconds passing -> forced pick resolves p2 and starts battle!
  for (let i = 0; i < 20 * 30 + 2; i++) {
    room.tick(1 / 30);
  }
  assert.strictEqual(room.paused, false, '20s timeout should force-pick and resume battle');
  assert.strictEqual(p2.pendingInitialPick, false);
  assert.strictEqual(Object.keys(p2.skills).length, 3, 'Forced pick should grant 3 modules to p2');

  // Mid-wave EXP level up should auto-upgrade without pausing
  room._grantExp(p1, 100);
  assert.strictEqual(room.paused, false, 'Online mid-wave level-up must NEVER pause');
  assert.strictEqual(p1.pendingChoices, null);
  const totalSkillLevels = Object.values(p1.skills).reduce((a, b) => a + b, 0);
  assert(totalSkillLevels >= 4, 'At least one skill should auto-upgrade on level up');
});

test('5. VS_SOLO: PvP collision damage & match finish ranking', () => {
  const room = new P2PGameRoom('TEST5', null);
  const p1 = room.addPlayer('h1', 'Winner', true);
  const p2 = room.addPlayer('g1', 'Loser', false);
  room.setGameMode('VS_SOLO');
  room.startGame();

  p1.invulnTimer = 0;
  p2.invulnTimer = 0;
  p2.hp = 10;
  p1.x = 700; p1.y = 700; p1.vx = 600; p1.vy = 0; p1.bounces = 2;
  p2.x = 735; p2.y = 700; p2.vx = 0; p2.vy = 0;

  room.tick(1 / 30);
  assert.strictEqual(p2.alive, false, 'Opponent should be eliminated');
  assert.strictEqual(room.state, 'RESULT', 'Match should transition to RESULT when 1 survivor remains');
  assert.strictEqual(room.rankings[0].id, 'h1', 'Winner should rank #1');
});

test('6. QR Code matrix generator: valid size & finder patterns', () => {
  const mat = buildMatrix('https://example.github.io/pulse-ricochet/?room=AB12C');
  assert(Array.isArray(mat) && mat.length >= 25, 'QR matrix should be at least 25x25');
  assert.strictEqual(mat.length, mat[0].length, 'QR matrix must be square');
  // Top-left finder pattern corner (0,0) = black, (1,1) = white
  assert.strictEqual(mat[0][0], true);
  assert.strictEqual(mat[1][1], false);
  assert.strictEqual(mat[3][3], true);
});

test('8. Balance: slower core cooldowns & enemy scales with player level', () => {
  // All cores should have deliberate reload times (>= 0.5s)
  for (const core of Object.values(CORE_TYPES)) {
    assert(core.cooldown >= 0.5, `${core.name} cooldown (${core.cooldown}) should be >= 0.5s`);
  }

  const room = new P2PGameRoom('TEST8', null);
  const p1 = room.addPlayer('h1', 'Hero', true);
  room.setGameMode('COOP');
  room.startGame();
  room.enemies = [];

  p1.level = 1;
  room._spawnEnemy('triangle', 1);
  const lv1Enemy = room.enemies[0];

  room.enemies = [];
  p1.level = 6;
  room._spawnEnemy('triangle', 1);
  const lv6Enemy = room.enemies[0];

  assert(lv6Enemy.maxHp > lv1Enemy.maxHp, 'Enemy HP should scale up with player level');
  assert(lv6Enemy.dmg > lv1Enemy.dmg, 'Enemy damage should scale up with player level');
});

console.log(`\nAll ${passed} tests passed!`);
