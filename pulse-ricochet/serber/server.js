// PULSE RICOCHET: Main Server (Static HTTP + WebSocket Multi-Room Fallback)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('./websocket');
const { CONSTANTS, P2PGameRoom } = require('../js/game-engine');

const PORT = process.env.PORT || 3000;
const ROOT_DIR = path.join(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const httpServer = http.createServer((req, res) => {
  let reqPath = req.url.split('?')[0];
  if (reqPath === '/') reqPath = '/index.html';

  const safePath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(ROOT_DIR, safePath);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Access-Control-Allow-Origin': '*'
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

class ServerGameRoom {
  constructor(roomId) {
    this.roomId = roomId;
    this.sockets = new Map();
    this.engine = new P2PGameRoom(roomId, (payload) => {
      this.broadcast(payload);
    });
    this.engine.startLoop();
  }

  broadcast(payload) {
    const json = JSON.stringify(payload);
    for (const [, ws] of this.sockets) {
      if (ws && ws.isOpen && !ws.socket.destroyed) {
        ws.send(json);
      }
    }
  }

  addPlayer(ws, playerName) {
    if (this.engine.players.length >= CONSTANTS.MAX_PLAYERS) {
      return { success: false, reason: 'Room is full (10 players max)' };
    }
    const isFirst = this.engine.players.length === 0;
    const playerId = 'p_' + Math.random().toString(36).substring(2, 9);
    const player = this.engine.addPlayer(playerId, playerName, isFirst);
    if (!player) return { success: false, reason: 'Could not allocate slot' };
    this.sockets.set(playerId, ws);
    return { success: true, player };
  }

  removePlayer(playerId) {
    this.sockets.delete(playerId);
    this.engine.removePlayer(playerId);
    if (this.engine.players.length === 0) {
      this.engine.stopLoop();
    }
  }

  sendArena(ws) {
    if (ws && ws.isOpen && !ws.socket.destroyed) {
      ws.send(JSON.stringify(this.engine.getArenaPayload()));
    }
  }
}

const rooms = new Map();

function getOrCreateRoom(roomCode) {
  const code = (roomCode || 'PULSE').trim().toUpperCase().substring(0, 16) || 'PULSE';
  if (!rooms.has(code)) {
    rooms.set(code, new ServerGameRoom(code));
  }
  return rooms.get(code);
}

const wss = new WebSocketServer(httpServer);

wss.on('connection', (ws, req) => {
  let initialRoomCode = 'PULSE';
  try {
    const urlParts = (req.url || '').split('?');
    if (urlParts.length > 1) {
      const r = new URLSearchParams(urlParts[1]).get('room');
      if (r) initialRoomCode = r;
    }
  } catch (e) {}

  let currentRoom = null;
  let currentPlayer = null;

  function joinRoom(targetCode, playerName = null) {
    if (currentRoom && currentPlayer) {
      currentRoom.removePlayer(currentPlayer.id);
    }
    currentRoom = getOrCreateRoom(targetCode);
    const res = currentRoom.addPlayer(ws, playerName);
    if (!res.success) {
      ws.send(JSON.stringify({ type: 'kicked', reason: res.reason }));
      return;
    }
    currentPlayer = res.player;
    ws.send(JSON.stringify({
      type: 'welcome',
      playerId: currentPlayer.id,
      slot: currentPlayer.slot,
      isHost: currentPlayer.isHost,
      roomCode: currentRoom.roomId
    }));
    currentRoom.sendArena(ws);
    ws.send(JSON.stringify(currentRoom.engine.getBroadcastPayload()));
  }

  joinRoom(initialRoomCode);

  ws.on('message', (msgStr) => {
    try {
      const msg = JSON.parse(msgStr);
      if (!currentRoom || !currentPlayer) return;
      const data = msg.data || {};
      switch (msg.type) {
        case 'join_room':
          if (data.roomCode || msg.roomCode) joinRoom(data.roomCode || msg.roomCode, currentPlayer.name);
          break;
        case 'update_config':
          currentRoom.engine.updatePlayerConfig(currentPlayer.id, data);
          break;
        case 'input':
          currentRoom.engine.handlePlayerInput(currentPlayer.id, data);
          break;
        case 'set_player_team':
          currentRoom.engine.setPlayerTeam(data.id, data.team);
          break;
        case 'start_game':
          if (currentPlayer.isHost) {
            currentRoom.engine.startGame();
            for (const [, s] of currentRoom.sockets) currentRoom.sendArena(s);
          }
          break;
        case 'return_to_lobby':
          if (currentPlayer.isHost) {
            currentRoom.engine.returnToLobby();
            for (const [, s] of currentRoom.sockets) currentRoom.sendArena(s);
          }
          break;
        case 'force_end_game':
          if (currentPlayer.isHost) currentRoom.engine.forceEndGame();
          break;
        case 'set_game_mode':
          if (currentPlayer.isHost && data.mode) currentRoom.engine.setGameMode(data.mode);
          break;
        case 'add_bot':
          if (currentPlayer.isHost) currentRoom.engine.addBot(data.coreType);
          break;
        case 'remove_one_bot':
          if (currentPlayer.isHost) currentRoom.engine.removeOneBot();
          break;
        case 'fill_bots':
          if (currentPlayer.isHost) currentRoom.engine.fillBots(data.count || 6);
          break;
        case 'remove_bots':
          if (currentPlayer.isHost) currentRoom.engine.removeBots();
          break;
        case 'kick_player':
          if (currentPlayer.isHost && data.id) {
            const targetWs = currentRoom.sockets.get(data.id);
            if (targetWs && targetWs.isOpen) {
              targetWs.send(JSON.stringify({ type: 'kicked', reason: 'ホストによりキックされました' }));
            }
            currentRoom.removePlayer(data.id);
          }
          break;
      }
    } catch (e) {
      console.error('WS message error:', e);
    }
  });

  ws.on('close', () => {
    if (currentRoom && currentPlayer) {
      currentRoom.removePlayer(currentPlayer.id);
      if (currentRoom.engine.players.length === 0) {
        rooms.delete(currentRoom.roomId);
      }
    }
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`=======================================================`);
  console.log(`⚡ PULSE RICOCHET Server running on http://0.0.0.0:${PORT}`);
  console.log(`🎮 Multi-Room / Room Code enabled`);
  console.log(`=======================================================`);
});
