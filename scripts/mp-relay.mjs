#!/usr/bin/env node
/**
 * S4WN v2 — Zero-Dependency Room-Code WebSocket Relay Server (RFC 6455)
 *
 * Hosts 2-player 1v1 PvP & Co-op skirmish rooms using 6-character room codes.
 * Run with: npm run mp:relay  (defaults to ws://0.0.0.0:8767)
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8767);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** Encode a UTF-8 string into an RFC 6455 unmasked server text frame. */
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

/** Decode complete client->server masked RFC 6455 frames from a Buffer. */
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
  for (let i = 0; i < 6; i++) {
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

function broadcastRoomState(room) {
  const payload = {
    roomCode: room.roomCode,
    mode: room.mode,
    mapSize: room.mapSize,
    theme: room.theme,
    seed: room.seed,
    peers: room.clients.map((c) => ({ playerId: c.playerId, nation: c.nation, ready: true })),
    started: room.started,
  };
  for (const c of room.clients) {
    sendJson(c.socket, { type: 'room_state', room: payload, assignedPlayerId: c.playerId });
  }
}

export function createRelayServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('S4WN Multiplayer WebSocket Relay\n');
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    let buffer = Buffer.alloc(0);
    let currentRoom = null;
    let clientMeta = null;

    const cleanup = () => {
      if (!currentRoom) return;
      currentRoom.clients = currentRoom.clients.filter((c) => c.socket !== socket);
      if (currentRoom.clients.length === 0) {
        rooms.delete(currentRoom.roomCode);
      } else {
        broadcastRoomState(currentRoom);
      }
      currentRoom = null;
    };

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { messages, remaining } = decodeWsFrames(buffer);
      buffer = remaining;

      for (const frame of messages) {
        if (frame.type === 'close') {
          socket.end();
          cleanup();
          return;
        }
        let msg;
        try {
          msg = JSON.parse(frame.text);
        } catch {
          continue;
        }

        if (msg.type === 'create_room') {
          cleanup();
          const code = generateRoomCode();
          const room = {
            roomCode: code,
            mode: msg.mode === 'coop' ? 'coop' : 'pvp',
            mapSize: Number(msg.mapSize) || 80,
            theme: String(msg.theme || 'spring'),
            seed: crypto.randomInt(1, 999999),
            started: false,
            clients: [],
          };
          clientMeta = { socket, playerId: 1, nation: String(msg.nation || 'romans') };
          room.clients.push(clientMeta);
          rooms.set(code, room);
          currentRoom = room;
          broadcastRoomState(room);
        } else if (msg.type === 'join_room') {
          cleanup();
          const code = String(msg.roomCode || '').trim().toUpperCase();
          const room = rooms.get(code);
          if (!room) {
            sendJson(socket, { type: 'error', message: `Room "${code}" not found` });
            continue;
          }
          if (room.clients.length >= 2) {
            sendJson(socket, { type: 'error', message: `Room "${code}" is full` });
            continue;
          }
          const takenId = room.clients[0]?.playerId ?? 1;
          const assignedId = takenId === 1 ? 2 : 1;
          clientMeta = { socket, playerId: assignedId, nation: String(msg.nation || 'vikings') };
          room.clients.push(clientMeta);
          currentRoom = room;
          broadcastRoomState(room);
        } else if (msg.type === 'start_match' && currentRoom) {
          currentRoom.started = true;
          const payload = {
            roomCode: currentRoom.roomCode,
            mode: currentRoom.mode,
            mapSize: currentRoom.mapSize,
            theme: currentRoom.theme,
            seed: currentRoom.seed,
            peers: currentRoom.clients.map((c) => ({ playerId: c.playerId, nation: c.nation, ready: true })),
            started: true,
          };
          for (const c of currentRoom.clients) {
            sendJson(c.socket, { type: 'start_match', room: payload });
          }
        } else if ((msg.type === 'turn_commands' || msg.type === 'chat') && currentRoom) {
          for (const c of currentRoom.clients) {
            if (c.socket !== socket) {
              sendJson(c.socket, msg);
            }
          }
        }
      }
    });

    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const srv = createRelayServer();
  srv.listen(PORT, () => {
    console.log(`[S4WN MP Relay] Listening on ws://0.0.0.0:${PORT} (health: /healthz)`);
  });
}
