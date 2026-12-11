// ==========================================================================
// PULSE RICOCHET: WebRTC P2P Network Layer (PeerJS Star Topology)
// Host's browser acts as the authoritative server; Guests connect via 5-char code.
// ==========================================================================
(function(global) {
  'use strict';

  const PEER_PREFIX = 'PULSERICO-';

  class P2PNetwork {
    constructor() {
      this.peer = null;
      this.connections = new Map(); // peerId -> DataConnection (Host) or 'host' -> DataConnection (Guest)
      this.guestPlayerIds = new Map(); // conn.peer -> playerId
      this.isHost = false;
      this.roomCode = null;
      this.localPlayerId = null;
      this.hostRoom = null;
      this.onMessageCallback = null;
      this.onStatusChangeCallback = null;
    }

    init(onMessage, onStatusChange) {
      this.onMessageCallback = onMessage;
      this.onStatusChangeCallback = onStatusChange;
    }

    cleanup() {
      if (this.hostRoom) {
        this.hostRoom.stopLoop();
        this.hostRoom = null;
      }
      for (const [, conn] of this.connections) {
        try { conn.close(); } catch (e) {}
      }
      this.connections.clear();
      this.guestPlayerIds.clear();
      if (this.peer) {
        try { this.peer.destroy(); } catch (e) {}
        this.peer = null;
      }
    }

    static generateRoomCode() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return code;
    }

    createRoom(roomCode = null, playerName = 'Player 1') {
      this.cleanup();
      this.isHost = true;
      this.roomCode = (roomCode || P2PNetwork.generateRoomCode()).toUpperCase();
      const peerId = PEER_PREFIX + this.roomCode;
      this.localPlayerId = 'host_' + Math.random().toString(36).substring(2, 7);

      this._setStatus(`ホスト準備中 (コード: ${this.roomCode})...`);

      try {
        this.peer = new Peer(peerId, {
          debug: 1,
          config: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:global.stun.twilio.com:3478' }
            ]
          }
        });
      } catch (e) {
        console.warn('PeerJS init failed:', e);
        this.peer = new Peer({ debug: 1 });
      }

      this.peer.on('open', () => {
        this._setStatus(`ホスト待機中 [コード: ${this.roomCode}]`);

        this.hostRoom = new global.P2PGameRoom(this.roomCode, (payload) => {
          this.broadcast(payload);
          if (this.onMessageCallback) {
            this.onMessageCallback(payload);
          }
        });

        const p1 = this.hostRoom.addPlayer(this.localPlayerId, playerName, true);
        if (this.onMessageCallback) {
          this.onMessageCallback({
            type: 'welcome',
            playerId: p1.id,
            slot: p1.slot,
            isHost: true,
            roomCode: this.roomCode
          });
          this.onMessageCallback(this.hostRoom.getArenaPayload());
          this.onMessageCallback(this.hostRoom.getBroadcastPayload());
        }

        this.hostRoom.startLoop();
      });

      this.peer.on('connection', (conn) => {
        this._handleGuestConnection(conn);
      });

      this.peer.on('error', (err) => {
        console.error('Peer error:', err);
        if (err.type === 'unavailable-id') {
          this.createRoom(null, playerName);
        } else {
          this._setStatus(`接続エラー: ${err.type}`);
        }
      });
    }

    joinRoom(roomCode, playerName = 'Guest') {
      this.cleanup();
      this.isHost = false;
      this.roomCode = roomCode.toUpperCase().trim();
      const targetPeerId = PEER_PREFIX + this.roomCode;
      this.localPlayerId = 'guest_' + Math.random().toString(36).substring(2, 7);

      this._setStatus(`部屋 [${this.roomCode}] へ接続中...`);

      this.peer = new Peer({
        debug: 1,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:global.stun.twilio.com:3478' }
          ]
        }
      });

      this.peer.on('open', () => {
        const conn = this.peer.connect(targetPeerId, { reliable: true });

        const onOpen = () => {
          this.connections.set('host', conn);
          this._setStatus(`部屋 [${this.roomCode}] に接続完了!`);
          conn.send({
            type: 'join',
            playerId: this.localPlayerId,
            name: playerName
          });
        };

        if (conn.open) onOpen();
        else conn.on('open', onOpen);

        conn.on('data', (data) => {
          if (this.onMessageCallback) {
            this.onMessageCallback(data);
          }
        });

        conn.on('close', () => {
          this._setStatus('ホストとの接続が切断されました');
        });

        conn.on('error', () => {
          this._setStatus('ホストへの接続に失敗しました');
        });
      });

      this.peer.on('error', (err) => {
        console.error('PeerJS guest error:', err);
        this._setStatus('部屋が見つかりませんでした (コードを確認してください)');
      });
    }

    _handleGuestConnection(conn) {
      this.connections.set(conn.peer, conn);

      conn.on('data', (msg) => {
        if (!this.hostRoom) return;
        if (msg.type === 'join') {
          const newPlayer = this.hostRoom.addPlayer(msg.playerId, msg.name, false);
          if (newPlayer) {
            this.guestPlayerIds.set(conn.peer, newPlayer.id);
            conn.send({
              type: 'welcome',
              playerId: newPlayer.id,
              slot: newPlayer.slot,
              isHost: false,
              roomCode: this.roomCode
            });
            conn.send(this.hostRoom.getArenaPayload());
            conn.send(this.hostRoom.getBroadcastPayload());
          } else {
            conn.send({ type: 'kicked', reason: '部屋が満員です (最大10人)' });
          }
          return;
        }
        this._dispatchHostAction(msg.playerId, msg.type, msg.data || {}, false);
      });

      conn.on('close', () => {
        this.connections.delete(conn.peer);
        const pid = this.guestPlayerIds.get(conn.peer);
        this.guestPlayerIds.delete(conn.peer);
        if (this.hostRoom && pid && this.hostRoom.state === 'LOBBY') {
          this.hostRoom.removePlayer(pid);
        }
      });
    }

    _dispatchHostAction(playerId, type, data = {}, isLocalHost = false) {
      if (!this.hostRoom) return;
      switch (type) {
        case 'update_config':
          this.hostRoom.updatePlayerConfig(playerId, data);
          break;
        case 'input':
          this.hostRoom.handlePlayerInput(playerId, data);
          break;
        case 'set_player_team':
          this.hostRoom.setPlayerTeam(data.id, data.team);
          break;
        case 'start_game':
          if (isLocalHost) {
            this.hostRoom.startGame();
            const arena = this.hostRoom.getArenaPayload();
            this.broadcast(arena);
            if (this.onMessageCallback) this.onMessageCallback(arena);
          }
          break;
        case 'return_to_lobby':
          if (isLocalHost) {
            this.hostRoom.returnToLobby();
            const arena = this.hostRoom.getArenaPayload();
            this.broadcast(arena);
            if (this.onMessageCallback) this.onMessageCallback(arena);
          }
          break;
        case 'force_end_game':
          if (isLocalHost) this.hostRoom.forceEndGame();
          break;
        case 'set_game_mode':
          if (isLocalHost) this.hostRoom.setGameMode(data.mode);
          break;
        case 'add_bot':
          if (isLocalHost) this.hostRoom.addBot(data.coreType);
          break;
        case 'remove_one_bot':
          if (isLocalHost) this.hostRoom.removeOneBot();
          break;
        case 'fill_bots':
          if (isLocalHost) this.hostRoom.fillBots(data.count || 6);
          break;
        case 'remove_bots':
          if (isLocalHost) this.hostRoom.removeBots();
          break;
        case 'kick_player':
          if (isLocalHost && data.id) this.kickPlayer(data.id);
          break;
      }
    }

    send(type, data = {}) {
      if (this.isHost) {
        this._dispatchHostAction(this.localPlayerId, type, data, true);
      } else {
        const hostConn = this.connections.get('host');
        if (hostConn && hostConn.open) {
          hostConn.send({ type, playerId: this.localPlayerId, data });
        }
      }
    }

    broadcast(payload) {
      for (const [, conn] of this.connections) {
        if (conn.open) {
          try { conn.send(payload); } catch (e) {}
        }
      }
    }

    kickPlayer(targetPlayerId) {
      if (!this.isHost || !this.hostRoom) return;
      for (const [peerId, pid] of this.guestPlayerIds) {
        if (pid === targetPlayerId) {
          const conn = this.connections.get(peerId);
          if (conn && conn.open) {
            try { conn.send({ type: 'kicked', reason: 'ホストによりキックされました' }); } catch (e) {}
          }
        }
      }
      this.hostRoom.kickPlayer(targetPlayerId);
    }

    _setStatus(status) {
      if (this.onStatusChangeCallback) {
        this.onStatusChangeCallback(status);
      }
    }
  }

  global.p2pNetwork = new P2PNetwork();
})(typeof window !== 'undefined' ? window : globalThis);
