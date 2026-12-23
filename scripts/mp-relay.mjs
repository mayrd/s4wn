#!/usr/bin/env node
/**
 * SCE — Settlers Couch Edition Zero-Dependency Couch Multiplayer WebSocket Relay Server (RFC 6455)
 *
 * Hosts 2–4 player couch rooms (+ AI seats) using crisp 4-character room codes.
 * Supports:
 * - Room creation & 4-char join codes (compatible with QR deep links `?room=XXXX`)
 * - Up to 4 human players + configurable AI seats & Teams
 * - Turn lockstep broadcast, ally map pings, quick chat & mobile reconnect resync
 *
 * Run with: npm run mp:relay  (defaults to ws://0.0.0.0:8767)
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8767);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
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

const rooms = new Map();

function sendJson(socket, obj) {
  if (!socket.destroyed) {
    socket.write(encodeWsTextFrame(JSON.stringify(obj)));
  }
}

function defaultSeats(hostNation, mode) {
  return [
    { playerId: 1, kind: 'human', nation: hostNation || 'romans', team: 1, connected: true },
    { playerId: 2, kind: 'human', nation: 'vikings', team: mode === 'coop' ? 1 : 2, connected: false },
    { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
    { playerId: 4, kind: 'ai', nation: 'romans', team: 2, difficulty: 'normal' },
  ];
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
    const nation = msg.nation || 'romans';
    const room = {
      roomCode: code,
      mode,
      mapSize: Number(msg.mapSize) || 64,
      theme: msg.theme || 'spring',
      seed: crypto.randomInt(100000, 999999),
      started: false,
      seats: Array.isArray(msg.seats) && msg.seats.length > 0 ? msg.seats : defaultSeats(nation, mode),
      peers: [{ playerId: 1, nation, team: 1, ready: true, socket }],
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

    // Support graceful phone reconnect to an already-started match
    if (msg.reconnectPlayerId && room.started) {
      const existingIdx = room.peers.findIndex((p) => p.playerId === msg.reconnectPlayerId);
      if (existingIdx >= 0) {
        room.peers[existingIdx].socket = socket;
      } else {
        room.peers.push({
          playerId: msg.reconnectPlayerId,
          nation: msg.nation || 'vikings',
          team: 1,
          ready: true,
          socket,
        });
      }
      state.room = room;
      state.playerId = msg.reconnectPlayerId;
      broadcastRoomState(room);
      // Ask host (player 1) for a fresh state snapshot
      const host = room.peers.find((p) => p.playerId === 1);
      if (host) sendJson(host.socket, { type: 'sync_request', from: msg.reconnectPlayerId });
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
            seat.nation = msg.nation || seat.nation;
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
    if (seat && msg.nation) seat.nation = msg.nation;
    room.peers.push({
      playerId: assignedId,
      nation: msg.nation || seat?.nation || 'vikings',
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

  if (msg.type === 'start_match') {
    room.started = true;
    const payload = buildPayload(room);
    for (const p of room.peers) {
      sendJson(p.socket, { type: 'start_match', room: payload });
    }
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

export function startRelayServer(port = PORT) {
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

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { messages, remaining } = decodeWsFrames(buffer);
      buffer = remaining;
      for (const m of messages) {
        if (m.type === 'close') {
          socket.end();
          return;
        }
        if (m.type === 'text') {
          handleMessage(socket, state, m.text);
        }
      }
    });

    socket.on('close', () => {
      const room = state.room;
      if (!room) return;
      room.peers = room.peers.filter((p) => p.socket !== socket);
      if (room.peers.length === 0) {
        rooms.delete(room.roomCode);
      } else {
        broadcastRoomState(room);
      }
    });
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`SCE Couch Multiplayer Relay listening on ws://0.0.0.0:${port}`);
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startRelayServer();
}
