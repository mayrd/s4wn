#!/usr/bin/env node
/**
 * SCE — Settlers Couch Edition Zero-Dependency Couch Multiplayer WebSocket Relay Server (RFC 6455)
 *
 * Hosts 2–4 player couch rooms (+ AI seats) using crisp 4-character room codes.
 * Supports:
 * - Room creation & 4-char join codes (compatible with QR deep links `?room=XXXX`)
 * - Up to 4 human players + configurable AI seats & Teams
 * - Guest self-customization (own faction & Ready toggle)
 * - RFC 6455 Ping/Pong keepalive for mobile Wi-Fi & Caddy proxies
 * - Turn lockstep broadcast, typed ally map pings, quick couch chat
 * - Graceful peer disconnect broadcast + started-room reconnect resync grace window
 * - One-tap Couch Rematch (fresh seed, same seats) & Return to Lobby
 *
 * Run with: npm run mp:relay  (defaults to ws://0.0.0.0:8767)
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8767);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const STARTED_ROOM_GRACE_MS = 60_000;

export function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf, 'utf8');
  const len = payload.length;
  const firstByte = 0x80 | (opcode & 0x0f);
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = firstByte;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = firstByte;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = firstByte;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export function encodeWsTextFrame(text) {
  return encodeWsFrame(0x01, Buffer.from(text, 'utf8'));
}

export function encodeWsPongFrame(payloadBuf = Buffer.alloc(0)) {
  return encodeWsFrame(0x0a, payloadBuf);
}

export function decodeWsFrames(buf) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    const masked = (buf[offset + 1] & 0x80) !== 0;
    let payloadLen = buf[offset + 1] & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buf.length) break;
      payloadLen = buf.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buf.length) break;
      payloadLen = Number(buf.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    const frameEnd = offset + headerLen + maskLen + payloadLen;
    if (frameEnd > buf.length) break;

    const payload = Buffer.alloc(payloadLen);
    if (masked) {
      const mask = buf.subarray(offset + headerLen, offset + headerLen + 4);
      const dataStart = offset + headerLen + 4;
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buf[dataStart + i] ^ mask[i & 3];
      }
    } else {
      buf.copy(payload, 0, offset + headerLen, frameEnd);
    }

    if (opcode === 0x08) {
      messages.push({ type: 'close' });
    } else if (opcode === 0x09) {
      messages.push({ type: 'ping', payload });
    } else if (opcode === 0x0a) {
      messages.push({ type: 'pong', payload });
    } else if (opcode === 0x01) {
      messages.push({ type: 'text', text: payload.toString('utf8') });
    }
    offset = frameEnd;
  }
  return { messages, remaining: buf.subarray(offset) };
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[crypto.randomInt(chars.length)];
  }
  return code;
}

const VALID_NATIONS = new Set(['romans', 'vikings', 'mayans']);

function sanitizeNation(n, fallback = 'romans') {
  return VALID_NATIONS.has(n) ? n : fallback;
}

function defaultSeats(hostNation, mode) {
  return [
    { playerId: 1, kind: 'human', nation: sanitizeNation(hostNation, 'romans'), team: 1, connected: true },
    { playerId: 2, kind: 'human', nation: 'vikings', team: mode === 'coop' ? 1 : 2, connected: false },
    { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
    { playerId: 4, kind: 'ai', nation: 'romans', team: 2, difficulty: 'normal' },
  ];
}

function sendJson(socket, obj) {
  if (!socket.destroyed && !socket.writableEnded && socket.writable) {
    try {
      socket.write(encodeWsTextFrame(JSON.stringify(obj)));
    } catch {
      // ignore broken pipe; close event cleans up
    }
  }
}

function buildPayload(room) {
  return {
    roomCode: room.roomCode,
    mode: room.mode,
    mapSize: room.mapSize,
    theme: room.theme,
    seed: room.seed,
    peers: room.peers.map((p) => ({
      playerId: p.playerId,
      nation: p.nation,
      ready: p.ready,
      team: p.team,
    })),
    seats: room.seats.map((s) => ({
      ...s,
      connected: s.kind === 'human' ? room.peers.some((p) => p.playerId === s.playerId) : undefined,
    })),
    started: room.started,
  };
}

function broadcastRoomState(room) {
  const payload = buildPayload(room);
  for (const p of room.peers) {
    sendJson(p.socket, {
      type: 'room_state',
      room: payload,
      assignedPlayerId: p.playerId,
    });
  }
}

export function startRelayServer(port = PORT) {
  const rooms = new Map();

  function cancelGraceTimer(room) {
    if (room.graceTimer) {
      clearTimeout(room.graceTimer);
      room.graceTimer = null;
    }
  }

  function handleMessage(socket, state, rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }

    if (msg.type === 'create_room') {
      let code = generateRoomCode();
      while (rooms.has(code)) code = generateRoomCode();
      const mode = msg.mode === 'pvp' ? 'pvp' : 'coop';
      const nation = sanitizeNation(msg.nation, 'romans');
      const seats = Array.isArray(msg.seats) && msg.seats.length > 0 ? msg.seats : defaultSeats(nation, mode);
      const room = {
        roomCode: code,
        mode,
        mapSize: Number(msg.mapSize) || 72,
        theme: msg.theme || 'spring',
        seed: crypto.randomInt(100000, 999999),
        started: false,
        seats,
        peers: [{ playerId: 1, nation, team: seats[0]?.team ?? 1, ready: true, socket }],
        graceTimer: null,
      };
      rooms.set(code, room);
      state.room = room;
      state.playerId = 1;
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        sendJson(socket, { type: 'error', message: `Room "${code}" not found.` });
        return;
      }

      cancelGraceTimer(room);

      // Graceful phone reconnect to an already-started match
      if (msg.reconnectPlayerId && room.started) {
        const pid = Number(msg.reconnectPlayerId);
        const seat = room.seats.find((s) => s.playerId === pid);
        const nation = sanitizeNation(msg.nation, seat?.nation || 'vikings');
        const team = seat?.team ?? 1;
        const existingIdx = room.peers.findIndex((p) => p.playerId === pid);
        if (existingIdx >= 0) {
          room.peers[existingIdx].socket = socket;
          room.peers[existingIdx].ready = true;
        } else {
          room.peers.push({
            playerId: pid,
            nation,
            team,
            ready: true,
            socket,
          });
        }
        state.room = room;
        state.playerId = pid;
        broadcastRoomState(room);
        // Send start_match so reconnected phone boots straight into the live match
        sendJson(socket, { type: 'start_match', room: buildPayload(room) });
        // Ask the lowest-ID other connected peer (usually Host P1) for a fresh state snapshot
        const syncSource = room.peers
          .filter((p) => p.playerId !== pid)
          .sort((a, b) => a.playerId - b.playerId)[0];
        if (syncSource) {
          sendJson(syncSource.socket, { type: 'sync_request', from: pid });
        }
        return;
      }

      if (room.started) {
        sendJson(socket, { type: 'error', message: `Room "${code}" is already in progress.` });
        return;
      }

      // Pick next open seat (prefer human seat not yet taken, up to 4 players)
      const taken = new Set(room.peers.map((p) => p.playerId));
      let assignedId = null;
      for (const s of room.seats) {
        if (s.kind === 'human' && !taken.has(s.playerId)) {
          assignedId = s.playerId;
          break;
        }
      }
      if (!assignedId) {
        for (const id of [1, 2, 3, 4]) {
          if (!taken.has(id)) {
            assignedId = id;
            const seat = room.seats.find((s) => s.playerId === id);
            if (seat) {
              seat.kind = 'human';
              seat.nation = sanitizeNation(msg.nation, seat.nation);
            }
            break;
          }
        }
      }
      if (!assignedId) {
        sendJson(socket, { type: 'error', message: `Room "${code}" is full (4/4 players).` });
        return;
      }

      const seat = room.seats.find((s) => s.playerId === assignedId);
      const chosenNation = sanitizeNation(msg.nation, seat?.nation || 'vikings');
      if (seat) seat.nation = chosenNation;
      room.peers.push({
        playerId: assignedId,
        nation: chosenNation,
        team: seat?.team ?? 1,
        ready: true,
        socket,
      });
      state.room = room;
      state.playerId = assignedId;
      broadcastRoomState(room);
      return;
    }

    const room = state.room;
    if (!room) return;

    // Guest or host self-customization (own faction + Ready toggle)
    if (msg.type === 'update_my_seat') {
      const peer = room.peers.find((p) => p.playerId === state.playerId);
      const seat = room.seats.find((s) => s.playerId === state.playerId);
      if (peer) {
        if (typeof msg.nation === 'string' && VALID_NATIONS.has(msg.nation)) {
          peer.nation = msg.nation;
          if (seat) seat.nation = msg.nation;
        }
        if (typeof msg.ready === 'boolean') {
          peer.ready = msg.ready;
        }
        broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'update_seats' && state.playerId === 1 && Array.isArray(msg.seats)) {
      room.seats = msg.seats;
      for (const p of room.peers) {
        const s = room.seats.find((x) => x.playerId === p.playerId);
        if (s) {
          p.nation = s.nation;
          p.team = s.team;
        }
      }
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'start_match' && state.playerId === 1) {
      room.started = true;
      const payload = buildPayload(room);
      for (const p of room.peers) {
        sendJson(p.socket, { type: 'start_match', room: payload });
      }
      return;
    }

    // One-tap Couch Rematch: fresh deterministic map seed, keep exact room & seats
    if (msg.type === 'rematch' && state.playerId === 1) {
      room.seed = crypto.randomInt(100000, 999999);
      room.started = true;
      const payload = buildPayload(room);
      for (const p of room.peers) {
        sendJson(p.socket, { type: 'start_match', room: payload });
      }
      return;
    }

    // Return whole couch party together back to the lobby without re-scanning QR
    if (msg.type === 'return_to_lobby' && state.playerId === 1) {
      room.started = false;
      const payload = buildPayload(room);
      for (const p of room.peers) {
        sendJson(p.socket, { type: 'return_to_lobby', room: payload });
      }
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'sync_snapshot' && msg.to) {
      const target = room.peers.find((p) => p.playerId === msg.to);
      if (target) sendJson(target.socket, msg);
      return;
    }

    if (
      msg.type === 'turn_commands' ||
      msg.type === 'chat' ||
      msg.type === 'ping_map' ||
      msg.type === 'sync_request'
    ) {
      for (const p of room.peers) {
        if (p.socket !== socket) {
          sendJson(p.socket, msg);
        }
      }
    }
  }

  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ service: 'sce-couch-relay', rooms: rooms.size }));
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n'),
    );

    const state = { room: null, playerId: null };
    let buffer = Buffer.alloc(0);

    socket.on('error', () => {
      // ignore abrupt client disconnects / broken mobile pipes
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { messages, remaining } = decodeWsFrames(buffer);
      buffer = remaining;
      for (const m of messages) {
        if (m.type === 'close') {
          socket.end();
          return;
        }
        if (m.type === 'ping') {
          if (!socket.destroyed && !socket.writableEnded && socket.writable) {
            try {
              socket.write(encodeWsPongFrame(m.payload));
            } catch {
              // ignore broken pipe
            }
          }
          continue;
        }
        if (m.type === 'text') {
          handleMessage(socket, state, m.text);
        }
      }
    });

    socket.on('close', () => {
      const room = state.room;
      const droppedId = state.playerId;
      if (!room) return;
      room.peers = room.peers.filter((p) => p.socket !== socket);
      if (room.peers.length === 0) {
        if (room.started) {
          cancelGraceTimer(room);
          room.graceTimer = setTimeout(() => {
            if (room.peers.length === 0) rooms.delete(room.roomCode);
          }, STARTED_ROOM_GRACE_MS);
          room.graceTimer.unref?.();
        } else {
          rooms.delete(room.roomCode);
        }
      } else {
        if (room.started && droppedId) {
          for (const p of room.peers) {
            sendJson(p.socket, { type: 'peer_disconnected', playerId: droppedId });
          }
        }
        broadcastRoomState(room);
      }
    });
  });

  // Periodic RFC 6455 Ping keepalive so mobile proxies & Caddy don't idle-close connections
  const heartbeat = setInterval(() => {
    const pingFrame = encodeWsFrame(0x09, Buffer.from('sce'));
    for (const room of rooms.values()) {
      for (const p of room.peers) {
        if (!p.socket.destroyed && !p.socket.writableEnded && p.socket.writable) {
          try {
            p.socket.write(pingFrame);
          } catch {
            // ignore broken pipe; close event cleans up
          }
        }
      }
    }
  }, 25_000);
  heartbeat.unref?.();
  server.on('close', () => {
    clearInterval(heartbeat);
    for (const room of rooms.values()) cancelGraceTimer(room);
  });

  server.listen(port, '0.0.0.0', () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    if (port !== 0) {
      console.log(`SCE Couch Multiplayer Relay listening on ws://0.0.0.0:${actualPort}`);
    }
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startRelayServer();
}
