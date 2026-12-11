// ==========================================================================
// PULSE RICOCHET: Shared Authoritative Game Engine
// Runs both inside Host's Browser (WebRTC P2P) and Node.js Server (WebSocket)
// ==========================================================================
(function(global) {
  'use strict';

  const CONSTANTS = {
    ARENA_SIZE: 1400,
    MAX_PLAYERS: 10,
    TICK_RATE: 30,
    SUB_STEPS: 3,
    MATCH_TIME_VS: 180, // 3 minutes for VS
    ONLINE_PICK_TIME: 20, // 20 seconds forced-choice timer in online multiplayer
    PLAYER_RADIUS: 22,
    MIN_SHOOT_SPEED: 145,
    FRICTION_BASE: 0.985,
    WALL_RESTITUTION: 0.92,
    BUMPER_RESTITUTION: 1.15,
    PLAYER_RESTITUTION: 1.05
  };

  const CORE_TYPES = {
    pulse: {
      id: 'pulse',
      name: 'PULSE',
      label: '1. PULSE (万能型)',
      desc: '扱いやすい標準バランスコア',
      color: '#00f0ff',
      special: '⚡ 跳弾ごとの威力上昇と安定した操作性',
      hp: 120,
      speed: 960,
      mass: 1.0,
      friction: 0.985,
      cooldown: 0.95,
      ricochetBonus: 0.28,
      baseDamage: 24,
      radius: 22,
      stats: { speed: 65, hp: 60, power: 65, ricochet: 65, cooldown: 65 }
    },
    spark: {
      id: 'spark',
      name: 'SPARK',
      label: '2. SPARK (超速連射)',
      desc: '超軽量・短リロードの手数特化型',
      color: '#fde047',
      special: '⚡ 最もリロードが速く、移動中も素早く軌道変更できる',
      hp: 95,
      speed: 1220,
      mass: 0.78,
      friction: 0.981,
      cooldown: 0.52,
      ricochetBonus: 0.22,
      baseDamage: 18,
      radius: 19,
      stats: { speed: 95, hp: 40, power: 50, ricochet: 60, cooldown: 100 }
    },
    titan: {
      id: 'titan',
      name: 'TITAN',
      label: '3. TITAN (重装甲)',
      desc: '高耐久＆ヘビー級ノックバック',
      color: '#3b82f6',
      special: '⚡ 圧倒的質量で相手を大きく弾き飛ばす重戦車コア',
      hp: 195,
      speed: 840,
      mass: 1.85,
      friction: 0.987,
      cooldown: 1.35,
      ricochetBonus: 0.24,
      baseDamage: 32,
      radius: 26,
      stats: { speed: 45, hp: 100, power: 88, ricochet: 55, cooldown: 40 }
    },
    prism: {
      id: 'prism',
      name: 'PRISM',
      label: '4. PRISM (跳弾特化)',
      desc: '減速しにくく跳ねるほど超火力',
      color: '#c084fc',
      special: '⚡ 摩擦極小＆壁バウンド毎に威力+48%のピンボール特化',
      hp: 105,
      speed: 1050,
      mass: 0.95,
      friction: 0.992,
      cooldown: 1.10,
      ricochetBonus: 0.48,
      baseDamage: 21,
      radius: 21,
      stats: { speed: 78, hp: 48, power: 60, ricochet: 100, cooldown: 55 }
    },
    nova: {
      id: 'nova',
      name: 'NOVA',
      label: '5. NOVA (衝撃波)',
      desc: '衝突時にプラズマ衝撃波を発生',
      color: '#fb7185',
      special: '⚡ 敵や壁に強打すると周囲へ範囲ダメージ衝撃波を放つ',
      hp: 140,
      speed: 930,
      mass: 1.2,
      friction: 0.982,
      cooldown: 1.15,
      ricochetBonus: 0.25,
      baseDamage: 26,
      radius: 23,
      stats: { speed: 60, hp: 75, power: 80, ricochet: 65, cooldown: 52 }
    },
    eclipse: {
      id: 'eclipse',
      name: 'ECLIPSE',
      label: '★ ECLIPSE (SECRET)',
      desc: '禁忌の重力・跳弾プロトコル',
      color: '#f59e0b',
      secret: true,
      special: '⚡ 発射時に自動で小追尾スパーク発生＆高機動・高跳弾',
      hp: 135,
      speed: 1140,
      mass: 1.1,
      friction: 0.990,
      cooldown: 0.78,
      ricochetBonus: 0.40,
      baseDamage: 27,
      radius: 22,
      stats: { speed: 88, hp: 70, power: 82, ricochet: 92, cooldown: 82 }
    }
  };

  const SKILL_POOL = [
    { id: 'clone', name: 'シャドウ・クローン', icon: '♊', desc: '発射時にエネルギー分身球を+1発同時発射', maxLv: 4 },
    { id: 'trail', name: 'プラズマ・トレイル', icon: '⚡', desc: '移動軌跡にダメージを与える電撃ラインを残す', maxLv: 4 },
    { id: 'bounce_nova', name: 'バウンス・ノヴァ', icon: '💥', desc: '壁/バンパー反射時に周囲へ爆発衝撃波を放つ', maxLv: 4 },
    { id: 'spark', name: '追尾スパーク', icon: '✨', desc: 'ヒット時に近くの敵へ誘導プラズマ弾を発射', maxLv: 4 },
    { id: 'vampire', name: 'ライフ・ドレイン', icon: '🩸', desc: '敵撃破時にHPを回復 (Lv毎に回復量UP)', maxLv: 4 },
    { id: 'mega', name: 'メガ・コア', icon: '🪨', desc: 'サイズ・質量・基礎ダメージ +22%', maxLv: 4 },
    { id: 'quick', name: 'クイック・チャージ', icon: '⏩', desc: 'リロード時間短縮＆最高初速 +14%', maxLv: 4 },
    { id: 'gravity', name: 'ブラックホール', icon: '🌀', desc: '停止地点に敵を引き寄せる重力井戸を生成', maxLv: 3 },
    { id: 'ricochet_master', name: '無限リコシェ', icon: '🎱', desc: '跳弾威力ボーナス+25%＆減速しにくくなる', maxLv: 4 },
    { id: 'orbital', name: 'オービタル・ブレード', icon: '🛰️', desc: '周囲を高速回転して敵を斬る衛星オーブ +1', maxLv: 4 }
  ];

  const TEAM_COLORS = [
    '#00f0ff', '#fb7185', '#fde047', '#4ade80', '#c084fc',
    '#f97316', '#38bdf8', '#f472b6', '#a3e635', '#e879f9'
  ];

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function distSq(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return dx * dx + dy * dy;
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  class P2PGameRoom {
    constructor(roomCode, onBroadcast) {
      this.roomCode = roomCode || 'PULSE';
      this.onBroadcast = onBroadcast;
      this.state = 'LOBBY'; // 'LOBBY' | 'PLAYING' | 'RESULT'
      this.gameMode = 'COOP'; // 'COOP' | 'VS_SOLO' | 'VS_DUO'
      this.players = [];
      this.bots = [];
      this.bumpers = [];
      this.blocks = [];
      this.boostPads = [];
      this.enemies = [];
      this.projectiles = [];
      this.gems = [];
      this.orbs = [];
      this.hazards = []; // trails & gravity wells
      this.events = [];
      this.rankings = [];

      this.wave = 1;
      this.waveTimer = 0;
      this.enemiesRemainingToSpawn = 0;
      this.spawnCooldown = 0;
      this.matchTimer = 0;
      this.zoneRadius = CONSTANTS.ARENA_SIZE * 0.72;
      this.orbSpawnTimer = 4;
      this.tickCounter = 0;
      this.paused = false;
      this.pauseTimer = 0;
      this.pauseReason = '';
      this.loopHandle = null;
      this.lastTickTime = Date.now();
      this.nextEntityId = 1;

      this._generateArena();
    }

    _uid(prefix) {
      return `${prefix}_${this.nextEntityId++}`;
    }

    // --- Arena Generation ---
    _generateArena() {
      const S = CONSTANTS.ARENA_SIZE;
      const C = S / 2;
      this.bumpers = [];
      this.blocks = [];
      this.boostPads = [];

      // Symmetric & organic bumper placement for awesome ricochet angles
      const ringRadius = 310;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        this.bumpers.push({
          id: this._uid('bmp'),
          x: Math.round(C + Math.cos(a) * ringRadius),
          y: Math.round(C + Math.sin(a) * ringRadius),
          r: 34,
          pulse: 0
        });
      }
      // Outer corner bumpers
      const outerOffset = 470;
      const corners = [
        [C - outerOffset, C - outerOffset],
        [C + outerOffset, C - outerOffset],
        [C - outerOffset, C + outerOffset],
        [C + outerOffset, C + outerOffset]
      ];
      for (const [bx, by] of corners) {
        this.bumpers.push({
          id: this._uid('bmp'),
          x: bx,
          y: by,
          r: 42,
          pulse: 0
        });
      }

      // Boost Pads (4 cardinal points)
      const padDist = 420;
      const padDirs = [
        [C, C - padDist, 0, 1],
        [C, C + padDist, 0, -1],
        [C - padDist, C, 1, 0],
        [C + padDist, C, -1, 0]
      ];
      for (const [px, py, dx, dy] of padDirs) {
        this.boostPads.push({
          id: this._uid('pad'),
          x: px,
          y: py,
          r: 34,
          dx,
          dy
        });
      }

      // Breakable Neon Blocks
      const blockRing = 185;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.blocks.push({
          id: this._uid('blk'),
          x: Math.round(C + Math.cos(a) * blockRing),
          y: Math.round(C + Math.sin(a) * blockRing),
          r: 22,
          hp: 50,
          maxHp: 50
        });
      }
    }

    // --- Lobby & Player Management ---
    addPlayer(id, name, isHost = false, isBot = false) {
      if (this.players.length >= CONSTANTS.MAX_PLAYERS) return null;

      // Find free slot
      const usedSlots = new Set(this.players.map(p => p.slot));
      let slot = 0;
      while (usedSlots.has(slot) && slot < CONSTANTS.MAX_PLAYERS) slot++;

      const core = CORE_TYPES.pulse;
      const player = {
        id,
        name: (name || `Player ${slot + 1}`).substring(0, 16),
        slot,
        isHost,
        isBot,
        isSpectator: false,
        coreType: isBot ? this._randomCoreType() : 'pulse',
        team: this.gameMode === 'COOP' ? 'COOP' : (this.gameMode === 'VS_DUO' ? (slot % 2 === 0 ? 'BLUE' : 'RED') : `SOLO_${slot}`),
        color: TEAM_COLORS[slot % TEAM_COLORS.length],

        // Runtime physics & combat
        x: CONSTANTS.ARENA_SIZE / 2,
        y: CONSTANTS.ARENA_SIZE / 2,
        vx: 0,
        vy: 0,
        radius: core.radius,
        mass: core.mass,
        hp: core.hp,
        maxHp: core.hp,
        alive: true,
        downed: false, // CO-OP downed state (revivable!)
        cooldown: 0,
        maxCooldown: core.cooldown,
        combo: 0,
        bounces: 0,
        kills: 0,
        damageDealt: 0,
        deaths: 0,
        survivalTime: 0,
        invulnTimer: 0,

        // Roguelite / Powerup state
        level: 1,
        exp: 0,
        nextExp: 50,
        loadout: ['clone', 'spark', 'bounce_nova'],
        skills: {},
        pendingInitialPick: false,
        pendingChoices: null, // [skill1, skill2, skill3]
        choiceTimer: 0,
        orbitalAngle: 0,
        trailTimer: 0,
        buffTriple: 0,
        buffGiant: 0,
        buffShock: 0,
        botThinkTimer: 0.4
      };

      this.players.push(player);
      this._emitLobbySync();
      return player;
    }

    _randomCoreType() {
      const pool = ['pulse', 'spark', 'titan', 'prism', 'nova'];
      return pool[Math.floor(Math.random() * pool.length)];
    }

    removePlayer(id) {
      const idx = this.players.findIndex(p => p.id === id);
      if (idx !== -1) {
        this.players.splice(idx, 1);
        this._emitLobbySync();
      }
    }

    kickPlayer(id) {
      const p = this.players.find(x => x.id === id);
      if (p && !p.isHost) {
        this.removePlayer(id);
      }
    }

    updatePlayerConfig(id, data = {}) {
      const p = this.players.find(x => x.id === id);
      if (!p) return;
      if (typeof data.name === 'string' && data.name.trim()) {
        p.name = data.name.trim().substring(0, 16);
      }
      if (data.coreType && CORE_TYPES[data.coreType]) {
        p.coreType = data.coreType;
      }
      if (typeof data.isSpectator === 'boolean') {
        p.isSpectator = data.isSpectator;
      }
      if (Array.isArray(data.loadout)) {
        const validIds = new Set(SKILL_POOL.map(s => s.id));
        const filtered = [...new Set(data.loadout)].filter(sid => validIds.has(sid)).slice(0, 3);
        p.loadout = filtered;
      }
      this._emitLobbySync();
    }

    _isOnlineMultiplayer() {
      return this.players.filter(p => !p.isBot && !p.isSpectator).length >= 2;
    }

    setGameMode(mode) {
      if (!['COOP', 'VS_SOLO', 'VS_DUO'].includes(mode)) return;
      this.gameMode = mode;
      this.players.forEach((p, idx) => {
        if (mode === 'COOP') p.team = 'COOP';
        else if (mode === 'VS_DUO') p.team = idx % 2 === 0 ? 'BLUE' : 'RED';
        else p.team = `SOLO_${p.slot}`;
      });
      this._emitLobbySync();
    }

    setPlayerTeam(id, team) {
      const p = this.players.find(x => x.id === id);
      if (p && team) {
        p.team = team;
        this._emitLobbySync();
      }
    }

    addBot(coreType = null) {
      if (this.players.length >= CONSTANTS.MAX_PLAYERS) return null;
      const botNames = ['ALPHA', 'VECTOR', 'CYPHER', 'NEON', 'ORBIT', 'FLUX', 'APEX', 'ECHO', 'VOLT', 'ZENITH'];
      const used = new Set(this.players.map(p => p.name));
      const name = botNames.find(n => !used.has(`[BOT] ${n}`)) || `BOT-${this.players.length + 1}`;
      const bot = this.addPlayer(this._uid('bot'), `[BOT] ${name}`, false, true);
      if (bot && coreType && CORE_TYPES[coreType]) {
        bot.coreType = coreType;
      }
      return bot;
    }

    removeOneBot() {
      for (let i = this.players.length - 1; i >= 0; i--) {
        if (this.players[i].isBot) {
          this.players.splice(i, 1);
          this._emitLobbySync();
          return;
        }
      }
    }

    removeBots() {
      this.players = this.players.filter(p => !p.isBot);
      this._emitLobbySync();
    }

    fillBots(targetCount = 6) {
      while (this.players.length < Math.min(targetCount, CONSTANTS.MAX_PLAYERS)) {
        if (!this.addBot()) break;
      }
    }

    // --- Game Lifecycle ---
    startGame() {
      this.state = 'PLAYING';
      this.paused = false;
      this.pauseTimer = 0;
      this.pauseReason = '';
      this.wave = 1;
      this.waveTimer = 0;
      this.matchTimer = this.gameMode === 'COOP' ? 0 : CONSTANTS.MATCH_TIME_VS;
      this.zoneRadius = CONSTANTS.ARENA_SIZE * 0.75;
      this.enemies = [];
      this.projectiles = [];
      this.gems = [];
      this.orbs = [];
      this.hazards = [];
      this.events = [];
      this.rankings = [];
      this.orbSpawnTimer = 3.5;

      this._generateArena();

      const activePlayers = this.players.filter(p => !p.isSpectator);
      const count = Math.max(1, activePlayers.length);
      const S = CONSTANTS.ARENA_SIZE;
      const C = S / 2;

      let spawnIdx = 0;
      for (const p of this.players) {
        const spec = CORE_TYPES[p.coreType] || CORE_TYPES.pulse;
        p.radius = spec.radius;
        p.mass = spec.mass;
        p.maxHp = spec.hp;
        p.hp = spec.hp;
        p.vx = 0;
        p.vy = 0;
        p.cooldown = 0;
        p.maxCooldown = spec.cooldown;
        p.combo = 0;
        p.bounces = 0;
        p.kills = 0;
        p.damageDealt = 0;
        p.deaths = 0;
        p.survivalTime = 0;
        p.invulnTimer = 1.5;
        p.level = 1;
        p.exp = 0;
        p.nextExp = 45;
        p.skills = {};
        p.pendingInitialPick = false;
        p.pendingChoices = null;
        p.choiceTimer = 0;
        p.buffTriple = 0;
        p.buffGiant = 0;
        p.buffShock = 0;

        if (p.isSpectator) {
          p.alive = false;
          p.downed = false;
          continue;
        }

        p.alive = true;
        p.downed = false;

        // Online multiplayer (2+ humans): open 20s initial 3-module pick phase (Bots auto-equip)
        if (this.gameMode === 'COOP' && this._isOnlineMultiplayer()) {
          if (p.isBot) {
            const initialModules = (p.loadout && p.loadout.length > 0)
              ? p.loadout.slice(0, 3)
              : ['clone', 'spark', 'bounce_nova'];
            for (const sid of initialModules) {
              this._applySkillChoice(p, sid, true);
            }
          } else {
            p.pendingInitialPick = true;
          }
        }

        if (this.gameMode === 'COOP') {
          const angle = (spawnIdx / count) * Math.PI * 2;
          const dist = count === 1 ? 0 : 95;
          p.x = C + Math.cos(angle) * dist;
          p.y = C + Math.sin(angle) * dist;
        } else {
          const angle = (spawnIdx / count) * Math.PI * 2 + 0.3;
          const dist = 480;
          p.x = C + Math.cos(angle) * dist;
          p.y = C + Math.sin(angle) * dist;
        }
        spawnIdx++;
      }

      if (this.gameMode === 'COOP') {
        this._startCoopWave(1);
        if (this._isOnlineMultiplayer()) {
          const anyInitial = this.players.some(pl => !pl.isBot && !pl.isSpectator && pl.pendingInitialPick);
          if (anyInitial) {
            this.paused = true;
            this.pauseTimer = CONSTANTS.ONLINE_PICK_TIME;
            this.pauseReason = 'INITIAL';
          }
        }
      } else {
        // Spawn initial power orbs in VS mode
        this._spawnOrb();
        this._spawnOrb();
      }

      this._pushEvent('match_start', { mode: this.gameMode });
      this._broadcastState();
    }

    returnToLobby() {
      this.state = 'LOBBY';
      this.paused = false;
      this.pauseTimer = 0;
      this.pauseReason = '';
      this.enemies = [];
      this.projectiles = [];
      this.gems = [];
      this.orbs = [];
      this.hazards = [];
      this.events = [];
      this._emitLobbySync();
    }

    forceEndGame() {
      if (this.state === 'PLAYING') {
        this._finishMatch('ホストにより試合が終了されました');
      }
    }

    // --- Player Input Handling ---
    handlePlayerInput(playerId, data = {}) {
      if (this.state !== 'PLAYING') return;
      const p = this.players.find(x => x.id === playerId);
      if (!p || !p.alive || p.downed || p.isSpectator) return;

      if (data.type === 'shoot') {
        if (this.paused) return;
        this._executeShoot(p, data.angle, data.power);
      } else if (data.type === 'choose_skill') {
        this._applySkillChoice(p, data.skillId);
      } else if (data.type === 'choose_initial_loadout') {
        this._applyInitialLoadout(p, data.skillIds);
      }
    }

    _executeShoot(p, angle, power) {
      if (!Number.isFinite(angle) || !Number.isFinite(power)) return;
      if (p.cooldown > 0) return;

      const clampedPower = clamp(power, 0.15, 1.0);
      const spec = CORE_TYPES[p.coreType] || CORE_TYPES.pulse;
      const quickLv = p.skills.quick || 0;
      const launchSpeed = spec.speed * (1 + quickLv * 0.14) * (0.38 + clampedPower * 0.62);

      p.vx = Math.cos(angle) * launchSpeed;
      p.vy = Math.sin(angle) * launchSpeed;
      p.cooldown = Math.max(0.28, spec.cooldown * Math.pow(0.88, quickLv));
      p.maxCooldown = p.cooldown;
      p.combo = 0;
      p.bounces = 0;

      // Shadow Clone or Triple Orb -> spawn phantom energy ball(s)
      const cloneCount = (p.skills.clone || 0) + (p.buffTriple > 0 ? 2 : 0);
      for (let i = 0; i < cloneCount; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        const spread = (Math.floor(i / 2) + 1) * 0.16 * sign;
        const cAngle = angle + spread;
        this.projectiles.push({
          id: this._uid('prj'),
          ownerId: p.id,
          team: p.team,
          kind: 'clone_ball',
          color: p.color,
          x: p.x + Math.cos(cAngle) * (p.radius + 8),
          y: p.y + Math.sin(cAngle) * (p.radius + 8),
          vx: Math.cos(cAngle) * launchSpeed * 0.96,
          vy: Math.sin(cAngle) * launchSpeed * 0.96,
          r: 11,
          damage: Math.round(spec.baseDamage * 0.68),
          bouncesLeft: 4,
          life: 2.2
        });
      }

      // ECLIPSE core passive: homing spark on shoot
      if (p.coreType === 'eclipse') {
        this._spawnHomingSpark(p, p.x, p.y, 18);
      }

      this._pushEvent('shoot', { id: p.id, x: p.x, y: p.y, color: p.color, power: clampedPower });
    }

    // --- Roguelite Skill System (CO-OP) ---
    _offerSkills(p, source = 'levelup') {
      if (p.pendingChoices || p.pendingInitialPick || p.isSpectator) return;
      const available = SKILL_POOL.filter(s => (p.skills[s.id] || 0) < s.maxLv);
      if (available.length === 0) {
        // Maxed out -> heal bonus
        p.hp = Math.min(p.maxHp, p.hp + 35);
        return;
      }

      if (p.isBot) {
        const loadoutCandidates = (p.loadout || []).filter(sid => {
          const def = SKILL_POOL.find(s => s.id === sid);
          return def && (p.skills[sid] || 0) < def.maxLv;
        });
        const nextSkillId = loadoutCandidates.length > 0
          ? loadoutCandidates[Math.floor(Math.random() * loadoutCandidates.length)]
          : available[Math.floor(Math.random() * available.length)].id;
        this._applySkillChoice(p, nextSkillId, true);
        return;
      }

      const isOnline = this._isOnlineMultiplayer();

      // Online mid-wave EXP level-up: auto-upgrade seamlessly without pausing combat
      if (isOnline && source === 'levelup') {
        const loadoutCandidates = (p.loadout || []).filter(sid => {
          const def = SKILL_POOL.find(s => s.id === sid);
          return def && (p.skills[sid] || 0) < def.maxLv;
        });
        const nextSkillId = loadoutCandidates.length > 0
          ? loadoutCandidates[Math.floor(Math.random() * loadoutCandidates.length)]
          : available[Math.floor(Math.random() * available.length)].id;
        this._applySkillChoice(p, nextSkillId, true);
        this._pushEvent('auto_skill_up', {
          id: p.id,
          skillId: nextSkillId,
          lv: p.skills[nextSkillId],
          x: p.x,
          y: p.y
        });
        return;
      }

      // Solo (any source) OR Online Wave Clear -> 3-choice modal with pause!
      const shuffled = [...available].sort(() => Math.random() - 0.5);
      const choices = shuffled.slice(0, Math.min(3, shuffled.length)).map(s => ({
        id: s.id,
        name: s.name,
        icon: s.icon,
        desc: s.desc,
        nextLv: (p.skills[s.id] || 0) + 1
      }));

      p.pendingChoices = choices;
      p.choiceTimer = 0;
      p.invulnTimer = Math.max(p.invulnTimer, 2.0);
      this.paused = true;
      if (isOnline) {
        if (this.pauseTimer <= 0) this.pauseTimer = CONSTANTS.ONLINE_PICK_TIME;
        this.pauseReason = 'WAVE';
      } else {
        this.pauseTimer = 0;
        this.pauseReason = 'SOLO';
      }
      this._pushEvent('level_up', { id: p.id, level: p.level, x: p.x, y: p.y });
    }

    _applyInitialLoadout(p, skillIds = []) {
      if (!p.pendingInitialPick) return;
      const validIds = new Set(SKILL_POOL.map(s => s.id));
      const picked = [];
      if (Array.isArray(skillIds)) {
        for (const sid of skillIds) {
          if (validIds.has(sid) && !picked.includes(sid) && picked.length < 3) {
            picked.push(sid);
          }
        }
      }
      // Fill remaining slots from player's lobby loadout or random pool (forced choice)
      for (const sid of (p.loadout || [])) {
        if (validIds.has(sid) && !picked.includes(sid) && picked.length < 3) {
          picked.push(sid);
        }
      }
      const remainingPool = SKILL_POOL.map(s => s.id).filter(id => !picked.includes(id));
      while (picked.length < 3 && remainingPool.length > 0) {
        const idx = Math.floor(Math.random() * remainingPool.length);
        picked.push(remainingPool.splice(idx, 1)[0]);
      }

      p.loadout = picked;
      p.pendingInitialPick = false;
      for (const sid of picked) {
        this._applySkillChoice(p, sid, true);
      }
      this._checkResumeFromPause();
      if (this.state === 'PLAYING') {
        this._broadcastState();
      }
    }

    _checkResumeFromPause() {
      const anyPending = this.players.some(
        pl => !pl.isBot && !pl.isSpectator && (pl.pendingInitialPick || pl.pendingChoices)
      );
      if (!anyPending) {
        this.paused = false;
        this.pauseTimer = 0;
        this.pauseReason = '';
      }
    }

    _forceResolveAllChoices() {
      for (const p of this.players) {
        if (p.isBot || p.isSpectator) continue;
        if (p.pendingInitialPick) {
          this._applyInitialLoadout(p, p.loadout || []);
        }
        if (p.pendingChoices && p.pendingChoices.length > 0) {
          this._applySkillChoice(p, p.pendingChoices[0].id, true);
        }
      }
      this.paused = false;
      this.pauseTimer = 0;
      this.pauseReason = '';
      this._pushEvent('forced_pick_complete', {});
    }

    _applySkillChoice(p, skillId, forceAuto = false) {
      if (!forceAuto && !p.pendingChoices && !p.isBot) return;
      const valid = forceAuto || !p.pendingChoices || p.pendingChoices.some(c => c.id === skillId);
      if (!valid) return;

      p.skills[skillId] = (p.skills[skillId] || 0) + 1;
      p.pendingChoices = null;
      p.choiceTimer = 0;

      if (!forceAuto) {
        this._checkResumeFromPause();
      }

      // Immediate stat updates
      const spec = CORE_TYPES[p.coreType] || CORE_TYPES.pulse;
      const megaLv = p.skills.mega || 0;
      p.radius = Math.round(spec.radius * (1 + megaLv * 0.12));
      p.mass = spec.mass * (1 + megaLv * 0.25);
      const oldMax = p.maxHp;
      p.maxHp = Math.round(spec.hp * (1 + megaLv * 0.15));
      p.hp = Math.min(p.maxHp, p.hp + Math.max(15, p.maxHp - oldMax));

      this._pushEvent('skill_picked', { id: p.id, skillId, lv: p.skills[skillId] });
      if (!forceAuto && this.state === 'PLAYING') {
        this._broadcastState();
      }
    }

    // --- CO-OP Wave Management ---
    _startCoopWave(waveNum) {
      this.wave = waveNum;
      const playerFactor = Math.max(1, this.players.filter(p => !p.isSpectator).length);
      this.enemiesRemainingToSpawn = 5 + waveNum * 3 + (playerFactor - 1) * 3;
      this.spawnCooldown = 0.6;
      this._pushEvent('wave_start', { wave: waveNum, isBoss: waveNum % 5 === 0 });

      if (waveNum % 5 === 0) {
        this._spawnEnemy('boss', waveNum);
      }
    }

    _spawnEnemy(kind, waveNum) {
      const S = CONSTANTS.ARENA_SIZE;
      const margin = 70;
      let x, y;
      const edge = Math.floor(Math.random() * 4);
      if (edge === 0) { x = randRange(margin, S - margin); y = margin; }
      else if (edge === 1) { x = S - margin; y = randRange(margin, S - margin); }
      else if (edge === 2) { x = randRange(margin, S - margin); y = S - margin; }
      else { x = margin; y = randRange(margin, S - margin); }

      const participants = this.players.filter(p => !p.isSpectator);
      const avgLevel = participants.length > 0
        ? participants.reduce((sum, p) => sum + (p.level || 1), 0) / participants.length
        : 1;
      const levelBonus = Math.max(0, avgLevel - 1);
      const scaleHp = 1 + (waveNum - 1) * 0.22 + levelBonus * 0.12;
      const scaleDmg = 1 + (waveNum - 1) * 0.08 + levelBonus * 0.06;
      const specs = {
        triangle: { r: 19, hp: 32, speed: 155, mass: 0.9, dmg: 14, exp: 18, color: '#fb7185' },
        splitter: { r: 24, hp: 55, speed: 120, mass: 1.2, dmg: 16, exp: 26, color: '#f97316' },
        mini:     { r: 13, hp: 18, speed: 205, mass: 0.5, dmg: 10, exp: 10, color: '#fdba74' },
        shooter:  { r: 21, hp: 44, speed: 95,  mass: 1.1, dmg: 12, exp: 28, color: '#a855f7' },
        shield:   { r: 28, hp: 105, speed: 85, mass: 2.2, dmg: 22, exp: 38, color: '#38bdf8' },
        boss:     { r: 52, hp: 480, speed: 105, mass: 4.5, dmg: 30, exp: 160, color: '#ef4444' }
      };
      const s = specs[kind] || specs.triangle;

      this.enemies.push({
        id: this._uid('enm'),
        kind,
        x,
        y,
        vx: 0,
        vy: 0,
        r: s.r,
        hp: Math.round(s.hp * scaleHp),
        maxHp: Math.round(s.hp * scaleHp),
        baseSpeed: s.speed + Math.min(80, waveNum * 4),
        mass: s.mass,
        dmg: Math.round(s.dmg * scaleDmg),
        exp: s.exp,
        color: s.color,
        shootTimer: randRange(1.2, 2.5),
        hitFlash: 0
      });
    }

    _spawnOrb() {
      const S = CONSTANTS.ARENA_SIZE;
      const kinds = ['heal', 'triple', 'giant', 'shock'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      this.orbs.push({
        id: this._uid('orb'),
        kind,
        x: randRange(180, S - 180),
        y: randRange(180, S - 180),
        r: 18,
        life: 18
      });
    }

    // --- Main Simulation Tick ---
    startLoop() {
      this.stopLoop();
      this.lastTickTime = Date.now();
      this.loopHandle = setInterval(() => {
        const now = Date.now();
        const dt = Math.min(0.05, (now - this.lastTickTime) / 1000);
        this.lastTickTime = now;
        this.tick(dt);
      }, 1000 / CONSTANTS.TICK_RATE);
    }

    stopLoop() {
      if (this.loopHandle) {
        clearInterval(this.loopHandle);
        this.loopHandle = null;
      }
    }

    tick(dt) {
      if (this.state !== 'PLAYING') return;
      if (this.paused) {
        if (this.pauseTimer > 0) {
          this.pauseTimer = Math.max(0, this.pauseTimer - dt);
          if (this.pauseTimer <= 0) {
            this._forceResolveAllChoices();
          }
          this._broadcastState();
        }
        return;
      }
      this.tickCounter++;

      // Timers & Zone
      if (this.gameMode === 'COOP') {
        this.matchTimer += dt;
        this._updateCoopSpawner(dt);
      } else {
        this.matchTimer = Math.max(0, this.matchTimer - dt);
        const progress = 1 - (this.matchTimer / CONSTANTS.MATCH_TIME_VS);
        this.zoneRadius = Math.max(210, CONSTANTS.ARENA_SIZE * (0.75 - progress * 0.52));
        this.orbSpawnTimer -= dt;
        if (this.orbSpawnTimer <= 0 && this.orbs.length < 4) {
          this._spawnOrb();
          this.orbSpawnTimer = 5.5;
        }
      }

      // Decay bumper pulses
      for (const b of this.bumpers) {
        if (b.pulse > 0) b.pulse = Math.max(0, b.pulse - dt * 4);
      }

      // Player timers, trails, orbitals & Bot AI
      for (const p of this.players) {
        if (p.isSpectator) continue;
        if (p.alive && !p.downed) {
          p.survivalTime += dt;
          if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
          if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
          if (p.buffTriple > 0) p.buffTriple = Math.max(0, p.buffTriple - dt);
          if (p.buffGiant > 0) p.buffGiant = Math.max(0, p.buffGiant - dt);
          if (p.buffShock > 0) p.buffShock = Math.max(0, p.buffShock - dt);

          // Solo pause handles skill choice without auto-timeout; clear guard if any
          if (p.pendingChoices && p.choiceTimer > 0) {
            p.choiceTimer -= dt;
            if (p.choiceTimer <= 0) {
              this._applySkillChoice(p, p.pendingChoices[0].id);
            }
          }

          // Plasma Trail hazard
          if ((p.skills.trail || 0) > 0 && Math.hypot(p.vx, p.vy) > 220) {
            p.trailTimer -= dt;
            if (p.trailTimer <= 0) {
              p.trailTimer = 0.08;
              this.hazards.push({
                id: this._uid('trl'),
                kind: 'trail',
                ownerId: p.id,
                team: p.team,
                color: p.color,
                x: p.x,
                y: p.y,
                r: 18 + p.skills.trail * 3,
                dmg: 8 + p.skills.trail * 5,
                life: 1.4,
                tickTimer: 0
              });
            }
          }

          // Orbital Blades
          if ((p.skills.orbital || 0) > 0) {
            p.orbitalAngle += dt * 4.2;
          }

          // Shock buff pulse
          if (p.buffShock > 0 && this.tickCounter % 10 === 0) {
            this._triggerShockwave(p, p.x, p.y, 125, 16, false);
          }

          // VS Zone damage
          if (this.gameMode !== 'COOP') {
            const C = CONSTANTS.ARENA_SIZE / 2;
            const dCenter = Math.hypot(p.x - C, p.y - C);
            if (dCenter > this.zoneRadius) {
              this._damagePlayer(p, 16 * dt, null, 'zone');
            }
          }

          if (p.isBot) {
            this._runBotAI(p, dt);
          }
        }
      }

      // Physics substeps
      const subDt = dt / CONSTANTS.SUB_STEPS;
      for (let s = 0; s < CONSTANTS.SUB_STEPS; s++) {
        this._stepPhysics(subDt);
      }

      // Update enemies, projectiles, hazards, gems, orbs
      this._updateEnemies(dt);
      this._updateProjectiles(dt);
      this._updateHazards(dt);
      this._updatePickups(dt);

      // Check match end conditions
      this._checkWinLoss();

      // Broadcast state
      this._broadcastState();
    }

    _updateCoopSpawner(dt) {
      if (this.enemiesRemainingToSpawn > 0) {
        this.spawnCooldown -= dt;
        if (this.spawnCooldown <= 0 && this.enemies.length < 32) {
          this.enemiesRemainingToSpawn--;
          const r = Math.random();
          let kind = 'triangle';
          if (this.wave >= 2 && r > 0.72) kind = 'splitter';
          if (this.wave >= 3 && r > 0.84) kind = 'shooter';
          if (this.wave >= 4 && r > 0.90) kind = 'shield';
          this._spawnEnemy(kind, this.wave);
          this.spawnCooldown = Math.max(0.32, 1.15 - this.wave * 0.06);
        }
      } else if (this.enemies.length === 0) {
        // Wave cleared!
        this.waveTimer += dt;
        if (this.waveTimer === dt) {
          // Revive downed allies & heal slightly
          for (const p of this.players) {
            if (!p.isSpectator && p.downed) {
              p.downed = false;
              p.alive = true;
              p.hp = Math.round(p.maxHp * 0.5);
            } else if (p.alive) {
              p.hp = Math.min(p.maxHp, p.hp + 20);
            }
            if (p.alive && !p.pendingChoices) {
              this._offerSkills(p, 'wave');
            }
          }
          // Respawn some blocks
          if (this.blocks.length < 6) {
            const C = CONSTANTS.ARENA_SIZE / 2;
            const a = Math.random() * Math.PI * 2;
            this.blocks.push({
              id: this._uid('blk'),
              x: Math.round(C + Math.cos(a) * 200),
              y: Math.round(C + Math.sin(a) * 200),
              r: 22, hp: 50, maxHp: 50
            });
          }
        }
        if (this.waveTimer >= 2.2) {
          this.waveTimer = 0;
          this._startCoopWave(this.wave + 1);
        }
      }
    }

    _stepPhysics(dt) {
      const S = CONSTANTS.ARENA_SIZE;
      const alivePlayers = this.players.filter(p => p.alive && !p.downed && !p.isSpectator);

      for (const p of alivePlayers) {
        const spec = CORE_TYPES[p.coreType] || CORE_TYPES.pulse;
        const r = p.buffGiant > 0 ? p.radius * 1.45 : p.radius;

        const prevSpeed = Math.hypot(p.vx, p.vy);
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const ricMaster = p.skills.ricochet_master || 0;
        const friction = Math.min(0.996, spec.friction + ricMaster * 0.0015);
        const damp = Math.pow(friction, dt * 60);
        p.vx *= damp;
        p.vy *= damp;

        const newSpeed = Math.hypot(p.vx, p.vy);
        // Stopped check -> trigger Gravity Well if skill learned
        if (prevSpeed >= 120 && newSpeed < 120 && (p.skills.gravity || 0) > 0) {
          this.hazards.push({
            id: this._uid('grv'),
            kind: 'gravity',
            ownerId: p.id,
            team: p.team,
            color: p.color,
            x: p.x,
            y: p.y,
            r: 145 + p.skills.gravity * 35,
            dmg: 12 + p.skills.gravity * 8,
            life: 2.2,
            tickTimer: 0
          });
        }
        if (newSpeed < 15) {
          p.vx = 0;
          p.vy = 0;
        }

        // Wall collisions
        let bounced = false;
        if (p.x - r < 0) { p.x = r; p.vx = Math.abs(p.vx) * CONSTANTS.WALL_RESTITUTION; bounced = true; }
        else if (p.x + r > S) { p.x = S - r; p.vx = -Math.abs(p.vx) * CONSTANTS.WALL_RESTITUTION; bounced = true; }
        if (p.y - r < 0) { p.y = r; p.vy = Math.abs(p.vy) * CONSTANTS.WALL_RESTITUTION; bounced = true; }
        else if (p.y + r > S) { p.y = S - r; p.vy = -Math.abs(p.vy) * CONSTANTS.WALL_RESTITUTION; bounced = true; }

        if (bounced) {
          this._onPlayerBounce(p, p.x, p.y);
        }

        // Boost Pads
        for (const pad of this.boostPads) {
          if (distSq(p.x, p.y, pad.x, pad.y) < (r + pad.r) * (r + pad.r)) {
            const boostSpd = 1150;
            const cur = Math.hypot(p.vx, p.vy);
            if (cur < boostSpd) {
              const dirX = Math.abs(p.vx) + Math.abs(p.vy) > 50 ? p.vx / cur : pad.dx;
              const dirY = Math.abs(p.vx) + Math.abs(p.vy) > 50 ? p.vy / cur : pad.dy;
              p.vx = dirX * boostSpd;
              p.vy = dirY * boostSpd;
              this._pushEvent('boost', { x: pad.x, y: pad.y, color: p.color });
            }
          }
        }

        // Bumper collisions
        for (const b of this.bumpers) {
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          const dist = Math.hypot(dx, dy);
          const minD = r + b.r;
          if (dist < minD && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            p.x = b.x + nx * minD;
            p.y = b.y + ny * minD;
            const vn = p.vx * nx + p.vy * ny;
            if (vn < 0) {
              p.vx -= (1 + CONSTANTS.BUMPER_RESTITUTION) * vn * nx;
              p.vy -= (1 + CONSTANTS.BUMPER_RESTITUTION) * vn * ny;
              b.pulse = 1.0;
              this._onPlayerBounce(p, p.x - nx * r, p.y - ny * r);
            }
          }
        }

        // Block collisions
        for (let bi = this.blocks.length - 1; bi >= 0; bi--) {
          const blk = this.blocks[bi];
          const dx = p.x - blk.x;
          const dy = p.y - blk.y;
          const dist = Math.hypot(dx, dy);
          const minD = r + blk.r;
          if (dist < minD && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            p.x = blk.x + nx * minD;
            p.y = blk.y + ny * minD;
            const vn = p.vx * nx + p.vy * ny;
            if (vn < 0) {
              p.vx -= (1 + 0.88) * vn * nx;
              p.vy -= (1 + 0.88) * vn * ny;
              const dmg = Math.max(18, Math.round(Math.hypot(p.vx, p.vy) * 0.045));
              blk.hp -= dmg;
              this._onPlayerBounce(p, blk.x, blk.y);
              if (blk.hp <= 0) {
                this._destroyBlock(bi);
              }
            }
          }
        }
      }

      // Player vs Player collisions
      for (let i = 0; i < alivePlayers.length; i++) {
        for (let j = i + 1; j < alivePlayers.length; j++) {
          const a = alivePlayers[i];
          const b = alivePlayers[j];
          const ra = a.buffGiant > 0 ? a.radius * 1.45 : a.radius;
          const rb = b.buffGiant > 0 ? b.radius * 1.45 : b.radius;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minD = ra + rb;

          if (dist < minD && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minD - dist;
            const totalMass = a.mass + b.mass;
            a.x -= nx * overlap * (b.mass / totalMass);
            a.y -= ny * overlap * (b.mass / totalMass);
            b.x += nx * overlap * (a.mass / totalMass);
            b.y += ny * overlap * (a.mass / totalMass);

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;
            if (velAlongNormal < 0) {
              const preSpeedA = Math.hypot(a.vx, a.vy);
              const preSpeedB = Math.hypot(b.vx, b.vy);
              const jImpulse = -(1 + CONSTANTS.PLAYER_RESTITUTION) * velAlongNormal / (1 / a.mass + 1 / b.mass);
              a.vx -= (jImpulse / a.mass) * nx;
              a.vy -= (jImpulse / a.mass) * ny;
              b.vx += (jImpulse / b.mass) * nx;
              b.vy += (jImpulse / b.mass) * ny;

              const sameTeam = (a.team === b.team);
              if (sameTeam) {
                // Cross-Ricochet Ally Synergy!
                a.vx *= 1.15; a.vy *= 1.15;
                b.vx *= 1.15; b.vy *= 1.15;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                this._triggerShockwave(a, mx, my, 150, 26, false);
                this._pushEvent('cross_ricochet', { x: mx, y: my });
              } else {
                // PvP Damage based on pre-impact speed & ricochet multiplier!
                if (preSpeedA > 180) this._hitEnemyPlayer(a, b, preSpeedA);
                if (preSpeedB > 180) this._hitEnemyPlayer(b, a, preSpeedB);
              }
            }
          }
        }
      }

      // CO-OP Ally Revive check (including downed players)
      if (this.gameMode === 'COOP') {
        const downedPlayers = this.players.filter(p => p.downed && !p.isSpectator);
        for (const d of downedPlayers) {
          for (const a of alivePlayers) {
            if (distSq(a.x, a.y, d.x, d.y) < (a.radius + d.radius + 10) ** 2) {
              d.downed = false;
              d.alive = true;
              d.hp = Math.round(d.maxHp * 0.55);
              d.invulnTimer = 2.0;
              this._pushEvent('revive', { id: d.id, by: a.id, x: d.x, y: d.y });
              break;
            }
          }
        }
      }
    }

    _onPlayerBounce(p, x, y) {
      p.bounces++;
      p.combo++;
      this._pushEvent('bounce', { id: p.id, x, y, bounces: p.bounces, color: p.color });

      if ((p.skills.bounce_nova || 0) > 0 || p.coreType === 'nova') {
        const novaLv = p.skills.bounce_nova || 0;
        const radius = 95 + novaLv * 25;
        const dmg = 14 + novaLv * 12;
        if (novaLv > 0 || p.bounces % 2 === 1) {
          this._triggerShockwave(p, x, y, radius, dmg, false);
        }
      }
      if ((p.skills.spark || 0) > 0) {
        this._spawnHomingSpark(p, x, y, 14 + p.skills.spark * 8);
      }
    }

    _computePlayerStrikeDamage(attacker, overrideSpeed = null) {
      const spec = CORE_TYPES[attacker.coreType] || CORE_TYPES.pulse;
      const megaLv = attacker.skills.mega || 0;
      const ricMaster = attacker.skills.ricochet_master || 0;
      const bounceMult = 1 + attacker.bounces * (spec.ricochetBonus + ricMaster * 0.25);
      const spd = overrideSpeed !== null ? overrideSpeed : Math.hypot(attacker.vx, attacker.vy);
      const speedFactor = clamp(spd / 550, 0.7, 1.85);
      const giantBonus = attacker.buffGiant > 0 ? 1.5 : 1.0;
      return Math.round(spec.baseDamage * (1 + megaLv * 0.22) * bounceMult * speedFactor * giantBonus);
    }

    _hitEnemyPlayer(attacker, victim, overrideSpeed = null) {
      if (victim.invulnTimer > 0) return;
      const dmg = this._computePlayerStrikeDamage(attacker, overrideSpeed);
      attacker.combo++;
      this._damagePlayer(victim, dmg, attacker, 'ricochet');
      victim.invulnTimer = 0.22;
    }

    _damagePlayer(victim, dmg, attacker, reason) {
      if (!victim.alive || victim.downed || victim.invulnTimer > 0) return;
      victim.hp = Math.max(0, victim.hp - dmg);
      if (attacker) attacker.damageDealt += dmg;

      this._pushEvent('hit', {
        x: victim.x, y: victim.y, dmg: Math.round(dmg),
        color: attacker ? attacker.color : '#ef4444',
        combo: attacker ? attacker.combo : 0
      });

      if (victim.hp <= 0) {
        victim.deaths++;
        if (attacker && attacker.id !== victim.id) {
          attacker.kills++;
          if ((attacker.skills.vampire || 0) > 0) {
            attacker.hp = Math.min(attacker.maxHp, attacker.hp + 12 * attacker.skills.vampire);
          }
        }
        if (this.gameMode === 'COOP') {
          victim.downed = true;
          victim.vx = 0;
          victim.vy = 0;
          this._pushEvent('player_down', { id: victim.id, name: victim.name, x: victim.x, y: victim.y });
        } else {
          victim.alive = false;
          this._pushEvent('player_kill', {
            victimId: victim.id, victimName: victim.name,
            killerId: attacker ? attacker.id : null,
            killerName: attacker ? attacker.name : 'PLASMA ZONE',
            reason, x: victim.x, y: victim.y, color: victim.color
          });
        }
      }
    }

    _destroyBlock(index) {
      const blk = this.blocks[index];
      this.blocks.splice(index, 1);
      this._pushEvent('block_break', { x: blk.x, y: blk.y });
      if (this.gameMode === 'COOP') {
        this.gems.push({ id: this._uid('gem'), x: blk.x, y: blk.y, value: 25, life: 25 });
      } else {
        this.orbs.push({ id: this._uid('orb'), kind: 'heal', x: blk.x, y: blk.y, r: 16, life: 16 });
      }
    }

    _triggerShockwave(owner, x, y, radius, dmg, hitAllies = false) {
      this._pushEvent('shockwave', { x, y, radius, color: owner.color });
      const rSq = radius * radius;

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (distSq(x, y, e.x, e.y) <= (radius + e.r) ** 2) {
          const ang = Math.atan2(e.y - y, e.x - x);
          e.vx += Math.cos(ang) * 320;
          e.vy += Math.sin(ang) * 320;
          this._damageEnemy(i, dmg, owner);
        }
      }

      if (this.gameMode !== 'COOP') {
        for (const p of this.players) {
          if (!p.alive || p.isSpectator || p.id === owner.id) continue;
          if (!hitAllies && p.team === owner.team) continue;
          if (distSq(x, y, p.x, p.y) <= rSq) {
            const ang = Math.atan2(p.y - y, p.x - x);
            p.vx += Math.cos(ang) * 380;
            p.vy += Math.sin(ang) * 380;
            this._damagePlayer(p, dmg, owner, 'shockwave');
          }
        }
      }
    }

    _spawnHomingSpark(owner, x, y, dmg) {
      let target = null;
      let bestDist = 460 * 460;
      if (this.gameMode === 'COOP') {
        for (const e of this.enemies) {
          const d = distSq(x, y, e.x, e.y);
          if (d < bestDist) { bestDist = d; target = e; }
        }
      } else {
        for (const p of this.players) {
          if (!p.alive || p.isSpectator || p.team === owner.team) continue;
          const d = distSq(x, y, p.x, p.y);
          if (d < bestDist) { bestDist = d; target = p; }
        }
      }
      const ang = target ? Math.atan2(target.y - y, target.x - x) : Math.random() * Math.PI * 2;
      this.projectiles.push({
        id: this._uid('spk'),
        ownerId: owner.id,
        team: owner.team,
        kind: 'spark',
        color: owner.color,
        x, y,
        vx: Math.cos(ang) * 650,
        vy: Math.sin(ang) * 650,
        r: 7,
        damage: dmg,
        bouncesLeft: 1,
        life: 1.4
      });
    }

    // --- Enemy Simulation (CO-OP) ---
    _updateEnemies(dt) {
      if (this.gameMode !== 'COOP') return;
      const alivePlayers = this.players.filter(p => p.alive && !p.downed && !p.isSpectator);
      const S = CONSTANTS.ARENA_SIZE;

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 5);

        // Seek nearest player
        let target = null;
        let minD = Infinity;
        for (const p of alivePlayers) {
          const d = distSq(e.x, e.y, p.x, p.y);
          if (d < minD) { minD = d; target = p; }
        }

        if (target) {
          const ang = Math.atan2(target.y - e.y, target.x - e.x);
          const accel = e.baseSpeed * 3.2;
          e.vx += Math.cos(ang) * accel * dt;
          e.vy += Math.sin(ang) * accel * dt;
          const spd = Math.hypot(e.vx, e.vy);
          if (spd > e.baseSpeed * 1.4) {
            e.vx *= Math.pow(0.92, dt * 60);
            e.vy *= Math.pow(0.92, dt * 60);
          }

          if (e.kind === 'shooter' || e.kind === 'boss') {
            e.shootTimer -= dt;
            if (e.shootTimer <= 0) {
              e.shootTimer = e.kind === 'boss' ? 1.5 : 2.3;
              const shots = e.kind === 'boss' ? 8 : 1;
              for (let k = 0; k < shots; k++) {
                const a = e.kind === 'boss' ? (ang + (k / shots) * Math.PI * 2) : ang;
                this.projectiles.push({
                  id: this._uid('ebul'),
                  ownerId: e.id,
                  team: 'ENEMY',
                  kind: 'enemy_bullet',
                  color: '#ff3b6b',
                  x: e.x + Math.cos(a) * (e.r + 6),
                  y: e.y + Math.sin(a) * (e.r + 6),
                  vx: Math.cos(a) * 340,
                  vy: Math.sin(a) * 340,
                  r: 8,
                  damage: e.dmg,
                  bouncesLeft: 0,
                  life: 3.5
                });
              }
            }
          }
        }

        e.x = clamp(e.x + e.vx * dt, e.r, S - e.r);
        e.y = clamp(e.y + e.vy * dt, e.r, S - e.r);

        // Collision with players
        for (const p of alivePlayers) {
          const pr = p.buffGiant > 0 ? p.radius * 1.45 : p.radius;
          const dx = e.x - p.x;
          const dy = e.y - p.y;
          const d = Math.hypot(dx, dy);
          if (d < pr + e.r && d > 0.001) {
            const nx = dx / d;
            const ny = dy / d;
            const pSpeed = Math.hypot(p.vx, p.vy);

            // Push apart
            const overlap = pr + e.r - d;
            e.x += nx * overlap * 0.7;
            e.y += ny * overlap * 0.7;
            p.x -= nx * overlap * 0.3;
            p.y -= ny * overlap * 0.3;

            if (pSpeed > 180 || p.buffGiant > 0) {
              // Player dashes into enemy -> player deals ricochet strike!
              const dmg = this._computePlayerStrikeDamage(p);
              p.combo++;
              e.vx = nx * Math.max(360, pSpeed * 0.85) / e.mass;
              e.vy = ny * Math.max(360, pSpeed * 0.85) / e.mass;
              p.vx -= nx * 90;
              p.vy -= ny * 90;

              if (p.coreType === 'nova') {
                this._triggerShockwave(p, e.x, e.y, 105, 18, false);
              }
              if ((p.skills.spark || 0) > 0) {
                this._spawnHomingSpark(p, e.x, e.y, 12 + p.skills.spark * 8);
              }

              this._damageEnemy(i, dmg, p);
              break;
            } else if (p.invulnTimer <= 0) {
              // Enemy bumps idle player
              p.vx = -nx * 240;
              p.vy = -ny * 240;
              e.vx = nx * 180;
              e.vy = ny * 180;
              this._damagePlayer(p, e.dmg, null, 'enemy');
              p.invulnTimer = 0.55;
            }
          }
        }

        // Orbital Blade damage
        if (!this.enemies[i]) continue;
        for (const p of alivePlayers) {
          const orbCount = p.skills.orbital || 0;
          if (orbCount <= 0) continue;
          const orbitR = p.radius + 36;
          for (let k = 0; k < orbCount; k++) {
            const oa = p.orbitalAngle + (k / orbCount) * Math.PI * 2;
            const ox = p.x + Math.cos(oa) * orbitR;
            const oy = p.y + Math.sin(oa) * orbitR;
            if (distSq(ox, oy, e.x, e.y) < (e.r + 12) ** 2 && this.tickCounter % 5 === 0) {
              this._damageEnemy(i, 16, p);
              break;
            }
          }
          if (!this.enemies[i]) break;
        }
      }
    }

    _damageEnemy(index, dmg, attacker) {
      const e = this.enemies[index];
      if (!e) return;
      e.hp -= dmg;
      e.hitFlash = 1.0;
      if (attacker) attacker.damageDealt += dmg;

      this._pushEvent('hit', {
        x: e.x, y: e.y, dmg: Math.round(dmg),
        color: attacker ? attacker.color : '#ffffff',
        combo: attacker ? attacker.combo : 0
      });

      if (e.hp <= 0) {
        this.enemies.splice(index, 1);
        if (attacker) {
          attacker.kills++;
          if ((attacker.skills.vampire || 0) > 0) {
            attacker.hp = Math.min(attacker.maxHp, attacker.hp + 5 * attacker.skills.vampire);
          }
        }
        this._pushEvent('enemy_kill', { x: e.x, y: e.y, color: e.color, kind: e.kind });

        // Drop EXP Gem
        this.gems.push({ id: this._uid('gem'), x: e.x, y: e.y, value: e.exp, life: 28 });

        // Splitter spawns 2 minis
        if (e.kind === 'splitter') {
          for (let k = 0; k < 2; k++) {
            const ang = Math.random() * Math.PI * 2;
            this._spawnEnemy('mini', this.wave);
            const mini = this.enemies[this.enemies.length - 1];
            mini.x = e.x + Math.cos(ang) * 20;
            mini.y = e.y + Math.sin(ang) * 20;
            mini.vx = Math.cos(ang) * 240;
            mini.vy = Math.sin(ang) * 240;
          }
        }
      }
    }

    // --- Projectiles ---
    _updateProjectiles(dt) {
      const S = CONSTANTS.ARENA_SIZE;
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const pr = this.projectiles[i];
        pr.life -= dt;
        if (pr.life <= 0) {
          this.projectiles.splice(i, 1);
          continue;
        }

        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;

        // Homing spark adjusts slightly toward nearest target
        if (pr.kind === 'spark') {
          let target = null;
          let best = 360 * 360;
          if (this.gameMode === 'COOP') {
            for (const e of this.enemies) {
              const d = distSq(pr.x, pr.y, e.x, e.y);
              if (d < best) { best = d; target = e; }
            }
          } else {
            for (const p of this.players) {
              if (!p.alive || p.isSpectator || p.team === pr.team) continue;
              const d = distSq(pr.x, pr.y, p.x, p.y);
              if (d < best) { best = d; target = p; }
            }
          }
          if (target) {
            const desired = Math.atan2(target.y - pr.y, target.x - pr.x);
            const cur = Math.atan2(pr.vy, pr.vx);
            let diff = desired - cur;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const nextAng = cur + clamp(diff, -dt * 6.5, dt * 6.5);
            const spd = Math.hypot(pr.vx, pr.vy);
            pr.vx = Math.cos(nextAng) * spd;
            pr.vy = Math.sin(nextAng) * spd;
          }
        }

        // Wall bounce or destroy
        let wallHit = false;
        if (pr.x - pr.r < 0) { pr.x = pr.r; pr.vx = Math.abs(pr.vx); wallHit = true; }
        else if (pr.x + pr.r > S) { pr.x = S - pr.r; pr.vx = -Math.abs(pr.vx); wallHit = true; }
        if (pr.y - pr.r < 0) { pr.y = pr.r; pr.vy = Math.abs(pr.vy); wallHit = true; }
        else if (pr.y + pr.r > S) { pr.y = S - pr.r; pr.vy = -Math.abs(pr.vy); wallHit = true; }

        if (wallHit) {
          if (pr.bouncesLeft > 0) pr.bouncesLeft--;
          else { this.projectiles.splice(i, 1); continue; }
        }

        // Hit targets
        let consumed = false;
        const owner = this.players.find(x => x.id === pr.ownerId) || null;
        if (pr.team === 'ENEMY') {
          for (const p of this.players) {
            if (!p.alive || p.downed || p.isSpectator) continue;
            if (distSq(pr.x, pr.y, p.x, p.y) < (pr.r + p.radius) ** 2) {
              this._damagePlayer(p, pr.damage, null, 'bullet');
              consumed = true;
              break;
            }
          }
        } else {
          // Player projectile hits enemies
          for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
            const e = this.enemies[ei];
            if (distSq(pr.x, pr.y, e.x, e.y) < (pr.r + e.r) ** 2) {
              this._damageEnemy(ei, pr.damage, owner);
              if (pr.bouncesLeft > 0 && pr.kind === 'clone_ball') {
                pr.bouncesLeft--;
                pr.vx = -pr.vx;
                pr.vy = -pr.vy;
              } else {
                consumed = true;
              }
              break;
            }
          }
          // Player projectile hits opponent players in VS mode
          if (!consumed && this.gameMode !== 'COOP') {
            for (const p of this.players) {
              if (!p.alive || p.isSpectator || p.team === pr.team) continue;
              if (distSq(pr.x, pr.y, p.x, p.y) < (pr.r + p.radius) ** 2) {
                this._damagePlayer(p, pr.damage, owner, 'clone');
                consumed = true;
                break;
              }
            }
          }
        }

        if (consumed) {
          this.projectiles.splice(i, 1);
        }
      }
    }

    // --- Hazards (Trails & Gravity Wells) ---
    _updateHazards(dt) {
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const h = this.hazards[i];
        h.life -= dt;
        if (h.life <= 0) {
          this.hazards.splice(i, 1);
          continue;
        }
        h.tickTimer -= dt;
        const doTick = h.tickTimer <= 0;
        if (doTick) h.tickTimer = 0.25;

        const owner = this.players.find(x => x.id === h.ownerId) || null;

        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const d = Math.hypot(e.x - h.x, e.y - h.y);
          if (d < h.r + e.r) {
            if (h.kind === 'gravity' && d > 8) {
              const ang = Math.atan2(h.y - e.y, h.x - e.x);
              e.vx += Math.cos(ang) * 480 * dt;
              e.vy += Math.sin(ang) * 480 * dt;
            }
            if (doTick) {
              this._damageEnemy(ei, h.dmg, owner);
            }
          }
        }
      }
    }

    // --- Pickups (Gems & Orbs) ---
    _updatePickups(dt) {
      const alivePlayers = this.players.filter(p => p.alive && !p.downed && !p.isSpectator);

      for (let i = this.gems.length - 1; i >= 0; i--) {
        const g = this.gems[i];
        g.life -= dt;
        if (g.life <= 0) { this.gems.splice(i, 1); continue; }

        // Magnet pull to nearest player
        let collector = null;
        let minD = 155 * 155;
        for (const p of alivePlayers) {
          const d = distSq(g.x, g.y, p.x, p.y);
          if (d < minD) { minD = d; collector = p; }
        }
        if (collector) {
          const ang = Math.atan2(collector.y - g.y, collector.x - g.x);
          g.x += Math.cos(ang) * 420 * dt;
          g.y += Math.sin(ang) * 420 * dt;
          if (minD < (collector.radius + 14) ** 2) {
            this._grantExp(collector, g.value);
            this.gems.splice(i, 1);
          }
        }
      }

      for (let i = this.orbs.length - 1; i >= 0; i--) {
        const o = this.orbs[i];
        o.life -= dt;
        if (o.life <= 0) { this.orbs.splice(i, 1); continue; }
        for (const p of alivePlayers) {
          if (distSq(o.x, o.y, p.x, p.y) < (p.radius + o.r) ** 2) {
            if (o.kind === 'heal') p.hp = Math.min(p.maxHp, p.hp + 45);
            else if (o.kind === 'triple') p.buffTriple = 9.0;
            else if (o.kind === 'giant') p.buffGiant = 8.0;
            else if (o.kind === 'shock') p.buffShock = 8.0;
            this._pushEvent('orb_pickup', { id: p.id, kind: o.kind, x: o.x, y: o.y });
            this.orbs.splice(i, 1);
            break;
          }
        }
      }
    }

    _grantExp(p, amount) {
      // Share 60% exp with allies so nobody falls behind in CO-OP!
      for (const ally of this.players) {
        if (!ally.alive || ally.isSpectator) continue;
        const gain = ally.id === p.id ? amount : Math.round(amount * 0.6);
        ally.exp += gain;
        while (ally.exp >= ally.nextExp) {
          ally.exp -= ally.nextExp;
          ally.level++;
          ally.nextExp = Math.round(ally.nextExp * 1.32 + 20);
          this._offerSkills(ally);
        }
      }
    }

    // --- Bot AI ---
    _runBotAI(bot, dt) {
      bot.botThinkTimer -= dt;
      if (bot.botThinkTimer > 0) return;
      bot.botThinkTimer = randRange(0.28, 0.55);

      if (bot.cooldown > 0) return;

      const S = CONSTANTS.ARENA_SIZE;
      const C = S / 2;
      let target = null;
      let bestDist = Infinity;

      if (this.gameMode === 'COOP') {
        // Priority: revive downed ally -> nearest enemy -> nearest gem
        const downed = this.players.find(p => p.downed && !p.isSpectator);
        if (downed) target = downed;
        if (!target) {
          for (const e of this.enemies) {
            const d = distSq(bot.x, bot.y, e.x, e.y);
            if (d < bestDist) { bestDist = d; target = e; }
          }
        }
      } else {
        // If outside safe zone, aim toward center
        if (Math.hypot(bot.x - C, bot.y - C) > this.zoneRadius * 0.85) {
          target = { x: C + randRange(-80, 80), y: C + randRange(-80, 80) };
        } else {
          for (const p of this.players) {
            if (!p.alive || p.isSpectator || p.team === bot.team) continue;
            const d = distSq(bot.x, bot.y, p.x, p.y);
            if (d < bestDist) { bestDist = d; target = p; }
          }
        }
      }

      const angle = target
        ? Math.atan2(target.y - bot.y, target.x - bot.x) + randRange(-0.14, 0.14)
        : Math.random() * Math.PI * 2;
      this._executeShoot(bot, angle, randRange(0.68, 1.0));
    }

    // --- Win / Loss Evaluation ---
    _checkWinLoss() {
      const participants = this.players.filter(p => !p.isSpectator);
      if (participants.length === 0) return;

      if (this.gameMode === 'COOP') {
        const anyUp = participants.some(p => p.alive && !p.downed);
        if (!anyUp) {
          this._finishMatch(`WAVE ${this.wave} で全滅...`);
        }
      } else {
        const aliveTeams = new Set(participants.filter(p => p.alive).map(p => p.team));
        if (participants.length > 1 && aliveTeams.size <= 1) {
          const winnerTeam = Array.from(aliveTeams)[0];
          const winner = participants.find(p => p.team === winnerTeam);
          const msg = this.gameMode === 'VS_DUO'
            ? `${winnerTeam} TEAM 勝利！`
            : `${winner ? winner.name : '勝者'} の優勝！`;
          this._finishMatch(msg);
        } else if (this.matchTimer <= 0) {
          this._finishMatch('タイムアップ！');
        }
      }
    }

    _finishMatch(summaryText) {
      this.state = 'RESULT';
      const participants = this.players.filter(p => !p.isSpectator);
      this.rankings = [...participants]
        .sort((a, b) => {
          if (this.gameMode !== 'COOP' && a.alive !== b.alive) return a.alive ? -1 : 1;
          if (b.kills !== a.kills) return b.kills - a.kills;
          return b.damageDealt - a.damageDealt;
        })
        .map((p, idx) => ({
          rank: idx + 1,
          id: p.id,
          name: p.name,
          coreType: p.coreType,
          team: p.team,
          color: p.color,
          kills: p.kills,
          damageDealt: Math.round(p.damageDealt),
          alive: p.alive,
          level: p.level
        }));

      this._pushEvent('match_end', { summaryText, wave: this.wave });
      this._broadcastState();
    }

    // --- Payloads & Serialization ---
    _pushEvent(type, payload) {
      if (this.events.length < 40) {
        this.events.push({ type, ...payload });
      }
    }

    getArenaPayload() {
      return {
        type: 'arena_data',
        arenaSize: CONSTANTS.ARENA_SIZE,
        gameMode: this.gameMode,
        coreTypes: CORE_TYPES,
        bumpers: this.bumpers,
        boostPads: this.boostPads
      };
    }

    _emitLobbySync() {
      this._broadcastState();
    }

    getBroadcastPayload() {
      const payload = {
        type: 'game_state',
        state: this.state,
        paused: this.paused,
        pauseTimer: Math.ceil(this.pauseTimer),
        pauseReason: this.pauseReason,
        onlineMulti: this._isOnlineMultiplayer(),
        roomCode: this.roomCode,
        gameMode: this.gameMode,
        wave: this.wave,
        matchTimer: Math.round(this.matchTimer * 10) / 10,
        zoneRadius: Math.round(this.zoneRadius),
        players: this.players.map(p => ({
          id: p.id,
          name: p.name,
          slot: p.slot,
          isHost: p.isHost,
          isBot: p.isBot,
          isSpectator: p.isSpectator,
          coreType: p.coreType,
          team: p.team,
          color: p.color,
          x: Math.round(p.x * 10) / 10,
          y: Math.round(p.y * 10) / 10,
          vx: Math.round(p.vx),
          vy: Math.round(p.vy),
          r: p.buffGiant > 0 ? Math.round(p.radius * 1.45) : p.radius,
          hp: Math.round(p.hp),
          maxHp: p.maxHp,
          alive: p.alive,
          downed: p.downed,
          cooldown: Math.round(p.cooldown * 100) / 100,
          maxCooldown: Math.round((p.maxCooldown || 0.95) * 100) / 100,
          combo: p.combo,
          bounces: p.bounces,
          kills: p.kills,
          damageDealt: Math.round(p.damageDealt),
          level: p.level,
          exp: p.exp,
          nextExp: p.nextExp,
          skills: p.skills,
          loadout: p.loadout,
          pendingInitialPick: p.pendingInitialPick,
          pendingChoices: p.pendingChoices,
          choiceTimer: Math.ceil(p.choiceTimer),
          orbitalAngle: Math.round(p.orbitalAngle * 100) / 100,
          buffTriple: p.buffTriple > 0,
          buffGiant: p.buffGiant > 0,
          buffShock: p.buffShock > 0,
          invuln: p.invulnTimer > 0
        })),
        bumpers: this.bumpers.map(b => ({ id: b.id, x: b.x, y: b.y, r: b.r, pulse: Math.round(b.pulse * 100) / 100 })),
        blocks: this.blocks.map(b => ({ id: b.id, x: b.x, y: b.y, r: b.r, hp: b.hp, maxHp: b.maxHp })),
        enemies: this.enemies.map(e => ({
          id: e.id, kind: e.kind, x: Math.round(e.x), y: Math.round(e.y),
          r: e.r, hp: Math.round(e.hp), maxHp: e.maxHp, color: e.color, hitFlash: e.hitFlash > 0
        })),
        projectiles: this.projectiles.map(pr => ({
          id: pr.id, kind: pr.kind, x: Math.round(pr.x), y: Math.round(pr.y),
          r: pr.r, color: pr.color
        })),
        gems: this.gems.map(g => ({ x: Math.round(g.x), y: Math.round(g.y) })),
        orbs: this.orbs.map(o => ({ kind: o.kind, x: Math.round(o.x), y: Math.round(o.y), r: o.r })),
        hazards: this.hazards.map(h => ({
          kind: h.kind, x: Math.round(h.x), y: Math.round(h.y),
          r: h.r, color: h.color, alpha: Math.min(1, h.life)
        })),
        rankings: this.rankings,
        events: this.events
      };
      this.events = [];
      return payload;
    }

    _broadcastState() {
      if (this.onBroadcast) {
        this.onBroadcast(this.getBroadcastPayload());
      }
    }
  }

  global.CONSTANTS = CONSTANTS;
  global.CORE_TYPES = CORE_TYPES;
  global.SKILL_POOL = SKILL_POOL;
  global.P2PGameRoom = P2PGameRoom;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CONSTANTS, CORE_TYPES, SKILL_POOL, P2PGameRoom };
  }
})(typeof window !== 'undefined' ? window : globalThis);
