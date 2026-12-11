// ==========================================================================
// PULSE RICOCHET: Main Client Renderer, Slingshot Input & Lobby Controller
// ==========================================================================
(function() {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const minimapCtx = minimapCanvas.getContext('2d');

  // Network & Room state
  let networkMode = 'p2p';
  let ws = null;
  let myPlayerId = null;
  let mySlot = 0;
  let isHost = false;
  let currentRoomCode = '';
  let arenaData = {
    arenaSize: 1400,
    gameMode: 'COOP',
    bumpers: [],
    boostPads: []
  };
  let gameState = null;

  // Local player config
  const localConfig = {
    name: 'Player 1',
    coreType: 'pulse',
    isSpectator: false,
    loadout: ['clone', 'spark', 'bounce_nova']
  };

  // Camera
  const camera = {
    x: 700,
    y: 700,
    zoom: 1.0,
    overview: false
  };

  // Slingshot Drag Input
  const drag = {
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0
  };

  // Visual FX
  const particles = [];
  const shockwaves = [];
  const floatTexts = [];
  const trails = new Map(); // playerId -> [{x,y}]
  let screenShake = 0;
  let hitStopTimer = 0;
  let lastFrameTime = performance.now();
  let lastSkillSig = '';
  let logoClicks = 0;
  let initialModalPicked = [];

  const urlParams = new URLSearchParams(window.location.search);

  // --- Initialization ---
  function init() {
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    setupLobbyUI();
    setupHUDControls();
    setupSlingshotInput();
    setupNetworking();
    requestAnimationFrame(renderLoop);
  }

  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  // --- Networking (PeerJS P2P primary + WebSocket fallback) ---
  function sendPacket(type, data = {}) {
    if (networkMode === 'p2p' && window.p2pNetwork) {
      window.p2pNetwork.send(type, data);
    } else if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, data }));
    }
  }

  function setupNetworking() {
    if (typeof Peer !== 'undefined' && window.p2pNetwork) {
      networkMode = 'p2p';
      window.p2pNetwork.init(
        (msg) => handleServerMessage(msg),
        (status) => {
          const el = document.getElementById('room-status-text');
          if (el) el.textContent = status;
        }
      );

      const paramRoom = urlParams.get('room');
      if (paramRoom && paramRoom.trim().length >= 3) {
        currentRoomCode = paramRoom.trim().toUpperCase();
        window.p2pNetwork.joinRoom(currentRoomCode, localConfig.name);
      } else {
        window.p2pNetwork.createRoom(null, localConfig.name);
      }
    } else {
      networkMode = 'ws';
      connectWebSocket();
    }
  }

  function connectWebSocket() {
    const paramRoom = (urlParams.get('room') || 'PULSE').trim().toUpperCase();
    currentRoomCode = paramRoom;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/?room=${encodeURIComponent(currentRoomCode)}`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      const el = document.getElementById('room-status-text');
      if (el) el.textContent = `WebSocket接続完了 [部屋: ${currentRoomCode}]`;
    };
    ws.onmessage = (ev) => {
      try {
        handleServerMessage(JSON.parse(ev.data));
      } catch (e) {}
    };
    ws.onclose = () => {
      const el = document.getElementById('room-status-text');
      if (el) el.textContent = 'サーバーと切断されました。再接続中...';
      setTimeout(connectWebSocket, 1800);
    };
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'welcome':
        myPlayerId = msg.playerId;
        mySlot = msg.slot;
        isHost = !!msg.isHost;
        if (msg.roomCode) {
          currentRoomCode = msg.roomCode.toUpperCase();
          document.getElementById('display-room-code').textContent = currentRoomCode;
          document.getElementById('room-code-input').value = currentRoomCode;
          document.getElementById('hud-room-pill').textContent = `CODE: ${currentRoomCode}`;
          const newUrl = `${window.location.pathname}?room=${encodeURIComponent(currentRoomCode)}`;
          window.history.replaceState(null, '', newUrl);
        }
        const nameInput = document.getElementById('player-name-input');
        if (nameInput.value === 'Player 1') {
          nameInput.value = `Player ${mySlot + 1}`;
          localConfig.name = nameInput.value;
        }
        sendPacket('update_config', localConfig);
        updateHostVisibility();
        break;

      case 'arena_data':
        arenaData = msg;
        break;

      case 'game_state':
        gameState = msg;
        syncScreensAndUI(msg);
        processEvents(msg.events || []);
        break;

      case 'kicked':
        alert(msg.reason || '切断されました');
        window.location.href = window.location.pathname;
        break;
    }
  }

  function updateHostVisibility() {
    document.getElementById('host-tag').style.display = isHost ? 'inline-block' : 'none';
    document.getElementById('host-mode-box').style.display = isHost ? 'flex' : 'none';
    document.getElementById('btn-start-game').style.display = isHost ? 'block' : 'none';
    document.getElementById('guest-wait-msg').style.display = isHost ? 'none' : 'block';
    document.getElementById('btn-force-end').style.display = isHost ? 'inline-block' : 'none';
    document.getElementById('btn-return-lobby').style.display = isHost ? 'block' : 'none';
    document.getElementById('guest-result-wait').style.display = isHost ? 'none' : 'block';
  }

  // --- Lobby UI ---
  function setupLobbyUI() {
    // Secret core unlock (Click logo 7 times)
    document.getElementById('main-game-logo').addEventListener('click', () => {
      logoClicks++;
      if (logoClicks === 7) {
        document.getElementById('tab-eclipse').style.display = 'flex';
        window.soundManager.playLevelUp();
        addFeedItem('★ 隠しコア「ECLIPSE」が解放されました！');
      }
    });

    document.getElementById('player-name-input').addEventListener('input', (e) => {
      localConfig.name = e.target.value.trim() || `Player ${mySlot + 1}`;
      sendPacket('update_config', localConfig);
    });

    const coreTabs = document.querySelectorAll('.core-tab-btn');
    coreTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        window.soundManager.playClick();
        coreTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const type = tab.getAttribute('data-type');
        localConfig.coreType = type;
        updateCoreSpecPreview(type);
        sendPacket('update_config', localConfig);
      });
    });

    const btnPlayer = document.getElementById('btn-mode-player');
    const btnSpec = document.getElementById('btn-mode-spectator');
    btnPlayer.addEventListener('click', () => {
      window.soundManager.playClick();
      btnPlayer.classList.add('active');
      btnSpec.classList.remove('active');
      localConfig.isSpectator = false;
      sendPacket('update_config', localConfig);
    });
    btnSpec.addEventListener('click', () => {
      window.soundManager.playClick();
      btnSpec.classList.add('active');
      btnPlayer.classList.remove('active');
      localConfig.isSpectator = true;
      sendPacket('update_config', localConfig);
    });

    // Game mode selector (Host)
    document.querySelectorAll('.gm-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        window.soundManager.playClick();
        sendPacket('set_game_mode', { mode: btn.getAttribute('data-mode') });
      });
    });

    // Room matching controls
    document.getElementById('btn-create-p2p-room').addEventListener('click', () => {
      window.soundManager.playClick();
      if (networkMode === 'p2p') {
        window.p2pNetwork.createRoom(null, localConfig.name);
      } else {
        const code = window.p2pNetwork ? window.p2pNetwork.constructor.generateRoomCode() : 'PULSE';
        sendPacket('join_room', { roomCode: code });
      }
    });

    document.getElementById('btn-join-room-code').addEventListener('click', () => {
      const code = document.getElementById('room-code-input').value.trim().toUpperCase();
      if (!code) return;
      window.soundManager.playClick();
      if (networkMode === 'p2p') {
        window.p2pNetwork.joinRoom(code, localConfig.name);
      } else {
        sendPacket('join_room', { roomCode: code });
      }
    });

    document.getElementById('btn-copy-invite').addEventListener('click', () => {
      window.soundManager.playClick();
      copyInviteUrl();
    });

    document.getElementById('btn-open-connect-guide').addEventListener('click', () => {
      window.soundManager.playClick();
      openConnectModal();
    });
    document.getElementById('btn-close-connect').addEventListener('click', () => {
      document.getElementById('connect-modal').style.display = 'none';
    });
    document.getElementById('btn-modal-copy').addEventListener('click', () => {
      window.soundManager.playClick();
      copyInviteUrl();
    });

    // Bot & Match controls
    document.getElementById('btn-add-bot').addEventListener('click', () => sendPacket('add_bot'));
    document.getElementById('btn-remove-bot').addEventListener('click', () => sendPacket('remove_one_bot'));
    document.getElementById('btn-fill-bots').addEventListener('click', () => sendPacket('fill_bots', { count: 4 }));
    document.getElementById('btn-clear-bots').addEventListener('click', () => sendPacket('remove_bots'));
    document.getElementById('btn-start-game').addEventListener('click', () => {
      window.soundManager.playClick();
      sendPacket('start_game');
    });
    document.getElementById('btn-return-lobby').addEventListener('click', () => {
      window.soundManager.playClick();
      sendPacket('return_to_lobby');
    });

    // Sound toggle
    const toggleSound = () => {
      const next = !window.soundManager.muted;
      window.soundManager.setMuted(next);
      document.getElementById('btn-toggle-sound').textContent = next ? '🔇 サウンド: OFF' : '🔊 サウンド: ON';
      document.getElementById('btn-hud-sound').textContent = next ? '🔇' : '🔊';
    };
    document.getElementById('btn-toggle-sound').addEventListener('click', toggleSound);
    document.getElementById('btn-hud-sound').addEventListener('click', toggleSound);

    renderLoadoutSelector();
  }

  function renderLoadoutSelector() {
    const grid = document.getElementById('lobby-loadout-grid');
    const countEl = document.getElementById('loadout-count');
    if (!grid || !window.SKILL_POOL) return;

    grid.innerHTML = '';
    if (countEl) countEl.textContent = localConfig.loadout.length;

    for (const sk of window.SKILL_POOL) {
      const btn = document.createElement('button');
      const selected = localConfig.loadout.includes(sk.id);
      btn.className = `loadout-chip ${selected ? 'selected' : ''}`;
      btn.title = sk.desc;
      btn.innerHTML = `<span>${sk.icon}</span><span>${sk.name}</span>`;
      btn.addEventListener('click', () => {
        window.soundManager.playClick();
        const idx = localConfig.loadout.indexOf(sk.id);
        if (idx !== -1) {
          if (localConfig.loadout.length > 1) {
            localConfig.loadout.splice(idx, 1);
          }
        } else {
          if (localConfig.loadout.length >= 3) {
            localConfig.loadout.shift();
          }
          localConfig.loadout.push(sk.id);
        }
        renderLoadoutSelector();
        sendPacket('update_config', { loadout: localConfig.loadout });
      });
      grid.appendChild(btn);
    }
  }

  function updateCoreSpecPreview(type) {
    const spec = (window.CORE_TYPES && window.CORE_TYPES[type]) || null;
    if (!spec) return;
    const nameEl = document.getElementById('spec-name');
    nameEl.textContent = spec.label;
    nameEl.style.color = spec.color;
    document.getElementById('spec-desc').textContent = spec.desc;
    document.getElementById('spec-special').textContent = spec.special;
    document.getElementById('bar-speed').style.width = `${spec.stats.speed}%`;
    document.getElementById('bar-hp').style.width = `${spec.stats.hp}%`;
    document.getElementById('bar-power').style.width = `${spec.stats.power}%`;
    document.getElementById('bar-ricochet').style.width = `${spec.stats.ricochet}%`;
    document.getElementById('bar-cooldown').style.width = `${spec.stats.cooldown}%`;
  }

  function getInviteUrl() {
    const url = new URL(window.location.href);
    url.searchParams.set('room', currentRoomCode);
    return url.toString();
  }

  function copyInviteUrl() {
    const url = getInviteUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        const el = document.getElementById('room-status-text');
        if (el) el.textContent = `招待URLをコピーしました! (${currentRoomCode})`;
      }).catch(() => {});
    }
  }

  function openConnectModal() {
    const url = getInviteUrl();
    document.getElementById('invite-url-text').value = url;
    if (window.generateQRCodeCanvas) {
      window.generateQRCodeCanvas(url, document.getElementById('qr-canvas'), 180);
    }
    document.getElementById('connect-modal').style.display = 'flex';
  }

  function setupHUDControls() {
    document.getElementById('btn-cam-toggle').addEventListener('click', () => {
      camera.overview = !camera.overview;
      document.getElementById('btn-cam-toggle').textContent = camera.overview ? '🎯 追従' : '🗺️ 俯瞰';
    });
    document.getElementById('btn-force-end').addEventListener('click', () => {
      sendPacket('force_end_game');
    });
  }

  // --- Slingshot Drag Input ---
  function setupSlingshotInput() {
    canvas.addEventListener('pointerdown', (e) => {
      if (!gameState || gameState.state !== 'PLAYING') return;
      if (e.button === 2) {
        drag.active = false;
        return;
      }
      const me = getMyPlayer();
      if (!me || !me.alive || me.downed || me.isSpectator || me.pendingChoices || me.pendingInitialPick || gameState.paused) return;

      drag.active = true;
      drag.pointerId = e.pointerId;
      drag.startX = e.clientX;
      drag.startY = e.clientY;
      drag.curX = e.clientX;
      drag.curY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      drag.curX = e.clientX;
      drag.curY = e.clientY;
    });

    const releaseDrag = (e) => {
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      drag.active = false;

      const dx = drag.startX - drag.curX;
      const dy = drag.startY - drag.curY;
      const dist = Math.hypot(dx, dy);
      const power = Math.min(1, dist / 135);
      if (power >= 0.12) {
        const angle = Math.atan2(dy, dx);
        sendPacket('input', { type: 'shoot', angle, power });
      }
    };

    canvas.addEventListener('pointerup', releaseDrag);
    canvas.addEventListener('pointercancel', () => { drag.active = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function getMyPlayer() {
    if (!gameState || !gameState.players) return null;
    return gameState.players.find(p => p.id === myPlayerId) || null;
  }

  // --- Sync DOM Screens & HUD ---
  function syncScreensAndUI(state) {
    const lobby = document.getElementById('lobby-screen');
    const hud = document.getElementById('game-hud');
    const result = document.getElementById('result-screen');

    lobby.classList.toggle('active', state.state === 'LOBBY');
    hud.classList.toggle('active', state.state === 'PLAYING');
    result.classList.toggle('active', state.state === 'RESULT');

    if (state.state === 'LOBBY') {
      renderLobbyPlayers(state);
      document.querySelectorAll('.gm-btn').forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-mode') === state.gameMode);
      });
    } else if (state.state === 'PLAYING') {
      updateHUD(state);
    } else if (state.state === 'RESULT') {
      renderResultScreen(state);
    }
  }

  function renderLobbyPlayers(state) {
    const list = document.getElementById('lobby-player-list');
    document.getElementById('player-count').textContent = state.players.length;
    list.innerHTML = '';

    for (const p of state.players) {
      const row = document.createElement('div');
      row.className = 'player-row';

      const left = document.createElement('div');
      left.className = 'player-row-left';

      const dot = document.createElement('span');
      dot.className = 'p-color-dot';
      dot.style.background = p.color;

      const name = document.createElement('span');
      name.textContent = p.name + (p.id === myPlayerId ? ' (あなた)' : '');

      const coreBadge = document.createElement('span');
      coreBadge.className = 'p-tag';
      coreBadge.textContent = (p.coreType || 'pulse').toUpperCase();

      left.append(dot, name, coreBadge);
      if (p.isHost) {
        const hb = document.createElement('span');
        hb.className = 'p-tag host';
        hb.textContent = 'HOST';
        left.appendChild(hb);
      }
      if (p.isSpectator) {
        const sb = document.createElement('span');
        sb.className = 'p-tag';
        sb.textContent = '観戦';
        left.appendChild(sb);
      }

      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.gap = '6px';
      if (state.gameMode === 'VS_DUO') {
        const tb = document.createElement('span');
        tb.className = `p-tag ${p.team === 'BLUE' ? 'team-blue' : 'team-red'}`;
        tb.textContent = p.team;
        if (isHost || p.id === myPlayerId) {
          tb.onclick = () => sendPacket('set_player_team', { id: p.id, team: p.team === 'BLUE' ? 'RED' : 'BLUE' });
        }
        right.appendChild(tb);
      }
      if (isHost && !p.isHost) {
        const kickBtn = document.createElement('button');
        kickBtn.className = 'mini-ctrl-btn danger';
        kickBtn.textContent = '✕';
        kickBtn.onclick = () => sendPacket('kick_player', { id: p.id });
        right.appendChild(kickBtn);
      }

      row.append(left, right);
      list.appendChild(row);
    }
  }

  function updateHUD(state) {
    const modeNames = { COOP: 'CO-OP 協力', VS_SOLO: 'VS 個人戦', VS_DUO: 'VS チーム戦' };
    document.getElementById('hud-mode-label').textContent = modeNames[state.gameMode] || state.gameMode;

    if (state.gameMode === 'COOP') {
      document.getElementById('hud-wave-timer').textContent = `WAVE ${state.wave} | 敵 ${state.enemies.length}`;
      document.getElementById('hud-exp-wrap').style.display = 'block';
    } else {
      const m = Math.floor(state.matchTimer / 60);
      const s = Math.floor(state.matchTimer % 60).toString().padStart(2, '0');
      document.getElementById('hud-wave-timer').textContent = `⏱️ ${m}:${s}`;
      document.getElementById('hud-exp-wrap').style.display = 'none';
    }

    const me = getMyPlayer();
    if (!me) return;

    document.getElementById('hud-hp-val').textContent = me.downed ? 'DOWNED!' : `${me.hp} / ${me.maxHp}`;
    document.getElementById('hud-hp-fill').style.width = `${Math.max(0, (me.hp / me.maxHp) * 100)}%`;
    document.getElementById('hud-level').textContent = me.level;
    document.getElementById('hud-exp-fill').style.width = `${Math.min(100, (me.exp / me.nextExp) * 100)}%`;

    // Combo
    const comboBox = document.getElementById('combo-display');
    if (me.combo >= 2) {
      comboBox.style.display = 'block';
      document.getElementById('combo-num').textContent = me.combo;
    } else {
      comboBox.style.display = 'none';
    }

    // Active skills strip
    const strip = document.getElementById('hud-skills-strip');
    const skillSig = JSON.stringify(me.skills) + me.buffTriple + me.buffGiant + me.buffShock;
    if (skillSig !== lastSkillSig) {
      lastSkillSig = skillSig;
      strip.innerHTML = '';
      if (window.SKILL_POOL) {
        for (const [sid, lv] of Object.entries(me.skills || {})) {
          const def = window.SKILL_POOL.find(s => s.id === sid);
          if (def) {
            const chip = document.createElement('div');
            chip.className = 'skill-chip';
            chip.textContent = `${def.icon} ${def.name} Lv.${lv}`;
            strip.appendChild(chip);
          }
        }
      }
    }

    // Online Initial 3-Pick Modal (20s countdown + forced pick)
    const initModal = document.getElementById('initial-loadout-modal');
    if (me.pendingInitialPick) {
      document.getElementById('initial-timer-val').textContent = state.pauseTimer || 20;
      if (initModal.style.display !== 'flex') {
        initialModalPicked = [...(localConfig.loadout || [])].slice(0, 3);
        renderInitialPickGrid();
        initModal.style.display = 'flex';
      }
    } else {
      initModal.style.display = 'none';
    }

    // Skill Choice Modal (Solo Pause OR Online 20s Wave Pause)
    const modal = document.getElementById('skill-choice-modal');
    if (me.pendingChoices && me.pendingChoices.length > 0) {
      const badge = document.getElementById('skill-modal-badge');
      const sub = document.getElementById('skill-modal-subtitle');
      if (state.onlineMulti && state.pauseTimer > 0) {
        badge.textContent = `⏸️ PAUSED · 残り ${state.pauseTimer}s`;
        sub.textContent = '全員が選ぶか制限時間終了（未選択は強制選択）で再開します';
      } else {
        badge.textContent = '⏸️ PAUSED · LEVEL UP!';
        sub.textContent = 'ソロプレイ中はゲームが一時停止しています — じっくり選んでください';
      }

      const choiceKey = me.pendingChoices.map(c => c.id + c.nextLv).join(',');
      if (modal.dataset.renderedKey !== choiceKey) {
        modal.dataset.renderedKey = choiceKey;
        const grid = document.getElementById('skill-choices-grid');
        grid.innerHTML = '';
        for (const c of me.pendingChoices) {
          const btn = document.createElement('button');
          btn.className = 'skill-choice-btn';
          btn.innerHTML = `
            <div class="skill-icon">${c.icon}</div>
            <div class="skill-name">${c.name}</div>
            <div class="skill-lv">Lv.${c.nextLv}</div>
            <div class="skill-desc">${c.desc}</div>
          `;
          btn.onclick = () => {
            window.soundManager.playClick();
            sendPacket('input', { type: 'choose_skill', skillId: c.id });
            modal.style.display = 'none';
          };
          grid.appendChild(btn);
        }
      }
      modal.style.display = 'flex';
    } else {
      modal.style.display = 'none';
      modal.dataset.renderedKey = '';
    }

    // Waiting banner if I already picked while others are still picking
    const waitBanner = document.getElementById('pause-wait-banner');
    if (state.paused && !me.pendingInitialPick && !(me.pendingChoices && me.pendingChoices.length > 0)) {
      document.getElementById('pause-wait-sec').textContent = state.pauseTimer || 0;
      waitBanner.style.display = 'block';
    } else {
      waitBanner.style.display = 'none';
    }
  }

  function renderInitialPickGrid() {
    const grid = document.getElementById('initial-pick-grid');
    const countEl = document.getElementById('initial-pick-count');
    const confirmBtn = document.getElementById('btn-confirm-initial-pick');
    if (!grid || !window.SKILL_POOL) return;

    grid.innerHTML = '';
    countEl.textContent = initialModalPicked.length;
    confirmBtn.disabled = initialModalPicked.length !== 3;

    for (const sk of window.SKILL_POOL) {
      const card = document.createElement('button');
      const selected = initialModalPicked.includes(sk.id);
      card.className = `initial-pick-card ${selected ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="ip-icon">${sk.icon}</div>
        <div>
          <div class="ip-title">${sk.name}</div>
          <div class="ip-desc">${sk.desc}</div>
        </div>
      `;
      card.onclick = () => {
        window.soundManager.playClick();
        const idx = initialModalPicked.indexOf(sk.id);
        if (idx !== -1) {
          initialModalPicked.splice(idx, 1);
        } else {
          if (initialModalPicked.length >= 3) initialModalPicked.shift();
          initialModalPicked.push(sk.id);
        }
        renderInitialPickGrid();
      };
      grid.appendChild(card);
    }

    confirmBtn.onclick = () => {
      if (initialModalPicked.length !== 3) return;
      window.soundManager.playClick();
      sendPacket('input', { type: 'choose_initial_loadout', skillIds: initialModalPicked });
      document.getElementById('initial-loadout-modal').style.display = 'none';
    };
  }

  function renderResultScreen(state) {
    const title = document.getElementById('result-title');
    const sub = document.getElementById('result-subtitle');
    title.textContent = state.gameMode === 'COOP' ? `WAVE ${state.wave} CLEAR RECORD` : 'BATTLE RESULT';
    sub.textContent = `参加者 ${state.rankings.length}名`;

    const table = document.getElementById('rankings-table');
    table.innerHTML = '';
    for (const r of state.rankings) {
      const row = document.createElement('div');
      row.className = `rank-row ${r.rank === 1 ? 'rank-1' : ''}`;
      row.innerHTML = `
        <div><b>#${r.rank}</b> <span style="color:${r.color}">●</span> ${r.name} <small>(${r.coreType.toUpperCase()})</small></div>
        <div>撃破 <b>${r.kills}</b> | 与ダメ <b>${r.damageDealt}</b></div>
      `;
      table.appendChild(row);
    }
  }

  // --- Event Processing (Audio + Particles) ---
  function processEvents(events) {
    const me = getMyPlayer();
    const mx = me ? me.x : arenaData.arenaSize / 2;

    for (const ev of events) {
      const dx = (ev.x !== undefined ? ev.x : mx) - mx;
      switch (ev.type) {
        case 'shoot':
          window.soundManager.playShoot(ev.power, dx);
          spawnParticles(ev.x, ev.y, ev.color || '#00f0ff', 10, 240);
          break;
        case 'bounce':
          window.soundManager.playBounce(ev.bounces, dx);
          spawnParticles(ev.x, ev.y, ev.color || '#ffffff', 7, 180);
          break;
        case 'hit':
          window.soundManager.playHit(ev.combo || 0, dx);
          spawnParticles(ev.x, ev.y, ev.color || '#fde047', 8, 220);
          floatTexts.push({ x: ev.x, y: ev.y - 12, text: `${ev.dmg}`, color: ev.color || '#fff', life: 0.7 });
          if (ev.dmg >= 45) {
            screenShake = Math.max(screenShake, 8);
            hitStopTimer = 0.032;
          }
          break;
        case 'shockwave':
          window.soundManager.playShockwave(dx);
          shockwaves.push({ x: ev.x, y: ev.y, maxR: ev.radius, r: 10, color: ev.color || '#00f0ff', life: 0.35 });
          break;
        case 'cross_ricochet':
          window.soundManager.playShockwave(dx);
          floatTexts.push({ x: ev.x, y: ev.y - 24, text: 'CROSS RICOCHET!', color: '#00f0ff', life: 0.9 });
          screenShake = Math.max(screenShake, 9);
          break;
        case 'enemy_kill':
          window.soundManager.playKill(dx);
          spawnParticles(ev.x, ev.y, ev.color || '#fb7185', 18, 320);
          screenShake = Math.max(screenShake, ev.kind === 'boss' ? 16 : 5);
          break;
        case 'player_kill':
          window.soundManager.playKill(dx);
          spawnParticles(ev.x, ev.y, ev.color || '#fb7185', 26, 360);
          addFeedItem(`💥 ${ev.killerName} が ${ev.victimName} を撃破！`);
          screenShake = Math.max(screenShake, 12);
          break;
        case 'player_down':
          addFeedItem(`🆘 ${ev.name} がダウン！触れて蘇生しよう`);
          break;
        case 'revive':
          window.soundManager.playLevelUp();
          floatTexts.push({ x: ev.x, y: ev.y - 20, text: 'REVIVED!', color: '#4ade80', life: 1.0 });
          break;
        case 'level_up':
          if (ev.id === myPlayerId) window.soundManager.playLevelUp();
          shockwaves.push({ x: ev.x, y: ev.y, maxR: 130, r: 10, color: '#fde047', life: 0.45 });
          break;
        case 'auto_skill_up': {
          const def = window.SKILL_POOL && window.SKILL_POOL.find(s => s.id === ev.skillId);
          const label = def ? `${def.icon} ${def.name} Lv.${ev.lv}` : `SKILL Lv.${ev.lv}`;
          if (ev.id === myPlayerId) {
            window.soundManager.playLevelUp();
            addFeedItem(`⚡ 自動強化: ${label}`);
          }
          floatTexts.push({ x: ev.x, y: ev.y - 26, text: label, color: '#fde047', life: 1.1 });
          shockwaves.push({ x: ev.x, y: ev.y, maxR: 110, r: 10, color: '#00f0ff', life: 0.4 });
          break;
        }
        case 'forced_pick_complete':
          window.soundManager.playWaveStart(false);
          addFeedItem('⏱️ 制限時間終了！未選択モジュールが強制決定されました');
          break;
        case 'wave_start':
          window.soundManager.playWaveStart(ev.isBoss);
          addFeedItem(ev.isBoss ? `⚠️ BOSS WAVE ${ev.wave} 出現！` : `🌊 WAVE ${ev.wave} 開始！`);
          break;
      }
    }
  }

  function addFeedItem(text) {
    const feed = document.getElementById('kill-feed');
    const div = document.createElement('div');
    div.className = 'feed-item';
    div.textContent = text;
    feed.prepend(div);
    while (feed.children.length > 5) feed.lastChild.remove();
    setTimeout(() => { if (div.parentNode) div.remove(); }, 4500);
  }

  function spawnParticles(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.7) * speed;
      particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 2 + Math.random() * 3.5,
        color,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6
      });
    }
  }

  // --- Main Render Loop ---
  function renderLoop(now) {
    const rawDt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    if (hitStopTimer > 0) {
      hitStopTimer -= rawDt;
    } else {
      updateFX(rawDt);
    }

    drawWorld(now);
    requestAnimationFrame(renderLoop);
  }

  function updateFX(dt) {
    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 28);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) { shockwaves.splice(i, 1); continue; }
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 14);
    }
    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const ft = floatTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) { floatTexts.splice(i, 1); continue; }
      ft.y -= 36 * dt;
    }
  }

  function drawWorld(now) {
    const W = canvas.width;
    const H = canvas.height;
    const S = arenaData.arenaSize || 1400;

    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, W, H);

    if (!gameState || gameState.state === 'LOBBY') {
      drawLobbyAmbient(now, W, H);
      return;
    }

    // Update Camera
    const me = getMyPlayer();
    if (camera.overview || !me || me.isSpectator) {
      camera.x = S / 2;
      camera.y = S / 2;
      camera.zoom = Math.min(W / (S + 100), H / (S + 120));
    } else {
      camera.x += (me.x - camera.x) * 0.14;
      camera.y += (me.y - camera.y) * 0.14;
      camera.zoom = Math.min(1.05, Math.max(0.62, Math.min(W, H) / 900));
    }

    ctx.save();
    const shakeX = (Math.random() - 0.5) * screenShake;
    const shakeY = (Math.random() - 0.5) * screenShake;
    ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // Arena Grid
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.08)';
    ctx.lineWidth = 1;
    const step = 100;
    for (let x = 0; x <= S; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
    }
    for (let y = 0; y <= S; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
    }

    // Arena Outer Border
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, S, S);

    // VS Plasma Zone Ring
    if (gameState.gameMode !== 'COOP') {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.75)';
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 10]);
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, gameState.zoneRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Boost Pads
    for (const pad of (arenaData.boostPads || [])) {
      ctx.save();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, pad.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
      ctx.fill();
      ctx.restore();
    }

    // Hazards (Trails & Gravity Wells)
    for (const h of (gameState.hazards || [])) {
      ctx.save();
      ctx.globalAlpha = h.alpha * 0.45;
      ctx.fillStyle = h.kind === 'gravity' ? '#c084fc' : h.color;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Bumpers
    for (const b of (gameState.bumpers || [])) {
      const glow = 1 + b.pulse * 0.22;
      ctx.save();
      ctx.fillStyle = b.pulse > 0.1 ? 'rgba(0, 240, 255, 0.35)' : 'rgba(30, 41, 59, 0.9)';
      ctx.strokeStyle = b.pulse > 0.1 ? '#fde047' : '#00f0ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * glow, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Breakable Blocks
    for (const blk of (gameState.blocks || [])) {
      ctx.save();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.25)';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(blk.x, blk.y, blk.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Gems & Orbs
    for (const g of (gameState.gems || [])) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(g.x, g.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const orbColors = { heal: '#4ade80', triple: '#00f0ff', giant: '#fde047', shock: '#c084fc' };
    for (const o of (gameState.orbs || [])) {
      ctx.save();
      ctx.fillStyle = orbColors[o.kind] || '#fff';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Enemies
    for (const e of (gameState.enemies || [])) {
      drawEnemy(e);
    }

    // Players & Trails
    for (const p of (gameState.players || [])) {
      if (p.isSpectator || (!p.alive && !p.downed)) continue;
      drawPlayer(p);
    }

    // Slingshot Aiming Prediction Line!
    if (drag.active && me && me.alive && !me.downed) {
      drawAimGuide(me);
    }

    // Projectiles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pr of (gameState.projectiles || [])) {
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Shockwaves & Particles
    for (const sw of shockwaves) {
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.life / 0.35);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const pt of particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Floating Damage Texts
    ctx.font = 'bold 16px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    for (const ft of floatTexts) {
      ctx.fillStyle = ft.color;
      ctx.globalAlpha = Math.max(0, ft.life);
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
    drawMinimap();
  }

  function drawEnemy(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = e.hitFlash ? '#ffffff' : e.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = e.kind === 'boss' ? 3.5 : 1.8;

    const sides = e.kind === 'triangle' ? 3 : (e.kind === 'shooter' ? 6 : (e.kind === 'shield' ? 8 : 4));
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * e.r;
      const py = Math.sin(a) * e.r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // HP bar if damaged
    if (e.hp < e.maxHp) {
      const bw = e.r * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(-bw / 2, -e.r - 10, bw, 4);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(-bw / 2, -e.r - 10, bw * Math.max(0, e.hp / e.maxHp), 4);
    }
    ctx.restore();
  }

  function drawPlayer(p) {
    // Trail update
    if (!trails.has(p.id)) trails.set(p.id, []);
    const tr = trails.get(p.id);
    if (Math.hypot(p.vx, p.vy) > 160) {
      tr.push({ x: p.x, y: p.y });
      if (tr.length > 10) tr.shift();
    } else if (tr.length > 0) {
      tr.shift();
    }

    if (tr.length > 1) {
      ctx.save();
      ctx.strokeStyle = p.color;
      ctx.lineCap = 'round';
      for (let i = 1; i < tr.length; i++) {
        ctx.globalAlpha = (i / tr.length) * 0.45;
        ctx.lineWidth = (i / tr.length) * p.r * 1.4;
        ctx.beginPath();
        ctx.moveTo(tr[i - 1].x, tr[i - 1].y);
        ctx.lineTo(tr[i].x, tr[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, p.y);

    if (p.downed) {
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, p.r + 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(251, 113, 133, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Invuln shield
      if (p.invuln) {
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.8)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 7, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Main Core
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.fillStyle = '#070b14';
      ctx.beginPath();
      ctx.arc(0, 0, p.r * 0.45, 0, Math.PI * 2);
      ctx.fill();

      // Ready / Reload progress ring around core
      if (p.cooldown <= 0) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 4, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const maxCd = p.maxCooldown || 0.95;
        const pct = Math.max(0, Math.min(1, 1 - p.cooldown / maxCd));
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 4, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
        ctx.stroke();
      }

      // Orbital Blades
      const orbCount = (p.skills && p.skills.orbital) || 0;
      if (orbCount > 0) {
        const orbitR = p.r + 36;
        ctx.fillStyle = '#fde047';
        for (let k = 0; k < orbCount; k++) {
          const oa = p.orbitalAngle + (k / orbCount) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(Math.cos(oa) * orbitR, Math.sin(oa) * orbitR, 8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Nameplate & HP bar
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px M PLUS 1p, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.name, 0, -p.r - 14);
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(-22, -p.r - 10, 44, 5);
    ctx.fillStyle = p.downed ? '#fb7185' : '#4ade80';
    ctx.fillRect(-22, -p.r - 10, 44 * Math.max(0, p.hp / p.maxHp), 5);

    ctx.restore();
  }

  function drawAimGuide(me) {
    const dx = drag.startX - drag.curX;
    const dy = drag.startY - drag.curY;
    const dist = Math.hypot(dx, dy);
    const power = Math.min(1, dist / 135);
    if (power < 0.12) return;

    const angle = Math.atan2(dy, dx);
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const S = arenaData.arenaSize || 1400;
    const r = me.r || 22;

    // Raycast to Arena Wall for 1-bounce preview!
    let tMin = 420 * power + 80;
    let hitNormal = null;
    if (dirX < -0.001) {
      const t = (r - me.x) / dirX;
      if (t > 0 && t < tMin) { tMin = t; hitNormal = [1, 0]; }
    } else if (dirX > 0.001) {
      const t = (S - r - me.x) / dirX;
      if (t > 0 && t < tMin) { tMin = t; hitNormal = [-1, 0]; }
    }
    if (dirY < -0.001) {
      const t = (r - me.y) / dirY;
      if (t > 0 && t < tMin) { tMin = t; hitNormal = [0, 1]; }
    } else if (dirY > 0.001) {
      const t = (S - r - me.y) / dirY;
      if (t > 0 && t < tMin) { tMin = t; hitNormal = [0, -1]; }
    }

    const hx = me.x + dirX * tMin;
    const hy = me.y + dirY * tMin;

    const canShoot = me.cooldown <= 0 && !gameState.paused;
    ctx.save();
    ctx.strokeStyle = canShoot ? '#fde047' : 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(me.x, me.y);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    // Reflected segment!
    if (hitNormal) {
      const dot = dirX * hitNormal[0] + dirY * hitNormal[1];
      const rx = dirX - 2 * dot * hitNormal[0];
      const ry = dirY - 2 * dot * hitNormal[1];
      ctx.strokeStyle = canShoot ? '#00f0ff' : 'rgba(148, 163, 184, 0.35)';
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + rx * 200 * power, hy + ry * 200 * power);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMinimap() {
    if (!gameState) return;
    const S = arenaData.arenaSize || 1400;
    const mw = minimapCanvas.width;
    const scale = mw / S;

    minimapCtx.fillStyle = 'rgba(7, 11, 20, 0.9)';
    minimapCtx.fillRect(0, 0, mw, mw);

    for (const e of (gameState.enemies || [])) {
      minimapCtx.fillStyle = '#fb7185';
      minimapCtx.fillRect(e.x * scale - 1.5, e.y * scale - 1.5, 3, 3);
    }
    for (const p of (gameState.players || [])) {
      if (!p.alive || p.isSpectator) continue;
      minimapCtx.fillStyle = p.id === myPlayerId ? '#ffffff' : p.color;
      minimapCtx.beginPath();
      minimapCtx.arc(p.x * scale, p.y * scale, p.id === myPlayerId ? 3.5 : 2.5, 0, Math.PI * 2);
      minimapCtx.fill();
    }
  }

  function drawLobbyAmbient(now, W, H) {
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.06)';
    ctx.lineWidth = 1;
    const offset = (now * 0.02) % 60;
    for (let x = offset; x < W; x += 60) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = offset; y < H; y += 60) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  }

  init();
})();
