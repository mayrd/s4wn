import {
  computeStateChecksum,
  LockstepCoordinator,
  MinimalSocket,
  MultiplayerClient,
  NetMessage,
  RoomStatePayload,
} from '../MultiplayerNetcode';

function createMockSocket() {
  const sent: string[] = [];
  const sock: MinimalSocket & { sent: string[]; triggerOpen(): void; receive(msg: NetMessage): void } = {
    readyState: 1,
    sent,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data: string) {
      sent.push(data);
    },
    close() {
      this.readyState = 3;
      this.onclose?.({});
    },
    triggerOpen() {
      this.onopen?.({});
    },
    receive(msg: NetMessage) {
      this.onmessage?.({ data: JSON.stringify(msg) });
    },
  };
  return sock;
}

describe('MultiplayerNetcode (Track 4 — 2P Lockstep & Relay Client)', () => {
  test('computeStateChecksum is deterministic and detects any single-field divergence', () => {
    const base = {
      ticks: 100,
      resources: [20, 5, 4, 2, 10],
      buildings: [{ index: 1, x: 10, y: 12, hp: 500, constructionProgress: 1 }],
      units: [{ id: 1, x: 11.5, y: 12.0, hp: 150, ownerId: 1 }],
      blightedCount: 12,
    };

    const h1 = computeStateChecksum(base);
    const h2 = computeStateChecksum({ ...base });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{8}$/);

    // Mutate a single HP or blight tile -> different checksum
    const h3 = computeStateChecksum({
      ...base,
      units: [{ id: 1, x: 11.5, y: 12.0, hp: 149, ownerId: 1 }],
    });
    const h4 = computeStateChecksum({ ...base, blightedCount: 13 });
    expect(h3).not.toBe(h1);
    expect(h4).not.toBe(h1);
  });

  test('LockstepCoordinator schedules with input delay, orders deterministically, and detects desyncs', () => {
    const host = new LockstepCoordinator(1, 2);
    const guest = new LockstepCoordinator(2, 2);

    // Ticks below inputDelayTicks can advance immediately
    expect(host.canAdvanceTick(0)).toBe(true);
    expect(host.canAdvanceTick(1)).toBe(true);

    host.queueLocalCommand({ tick: 0, type: 'place_decoration', payload: { tier: 'small', x: 10, y: 10 } });
    guest.queueLocalCommand({ tick: 0, type: 'recruit_unit', payload: { kind: 1 } });

    const outHost = host.flushLocalTurn(0, 'aaaaaaaa');
    const outGuest = guest.flushLocalTurn(0, 'aaaaaaaa');

    expect(outHost.type).toBe('turn_commands');
    expect(outGuest.type).toBe('turn_commands');
    if (outHost.type !== 'turn_commands' || outGuest.type !== 'turn_commands') return;

    // Host cannot advance tick 2 until remote turn arrives
    expect(host.canAdvanceTick(2)).toBe(false);

    host.receiveRemoteTurn(outGuest.tick, outGuest.commands, outGuest.checksum);
    guest.receiveRemoteTurn(outHost.tick, outHost.commands, outHost.checksum);

    expect(host.canAdvanceTick(2)).toBe(true);
    expect(guest.canAdvanceTick(2)).toBe(true);

    // Both peers drain identical deterministic order (player 1 before player 2)
    const hostCmds = host.drainCommandsForTick(2);
    const guestCmds = guest.drainCommandsForTick(2);
    expect(hostCmds.map((c) => `${c.playerId}:${c.type}`)).toEqual(['1:place_decoration', '2:recruit_unit']);
    expect(guestCmds.map((c) => `${c.playerId}:${c.type}`)).toEqual(['1:place_decoration', '2:recruit_unit']);
    expect(host.desyncs).toHaveLength(0);

    // Inject mismatched checksum -> desync reported cleanly
    host.flushLocalTurn(50, '11111111');
    host.receiveRemoteTurn(52, [], '22222222');
    expect(host.desyncs).toEqual([{ tick: 50, localHash: '11111111', remoteHash: '22222222' }]);
  });

  test('MultiplayerClient handles room creation, join, start_match, turn_commands & chat', async () => {
    const mockSock = createMockSocket();
    let seenRoom: RoomStatePayload | null = null;
    let started = false;
    const receivedTurns: number[] = [];
    const chats: string[] = [];

    const client = new MultiplayerClient(
      {
        onRoomState: (room) => {
          seenRoom = room;
        },
        onMatchStart: () => {
          started = true;
        },
        onRemoteTurn: (tick) => {
          receivedTurns.push(tick);
        },
        onChat: (_from, text) => {
          chats.push(text);
        },
      },
      () => mockSock,
    );

    const p = client.connect('ws://localhost:8767');
    mockSock.triggerOpen();
    await p;

    expect(client.createRoom('romans', 'coop', 80, 'spring')).toBe(true);
    expect(JSON.parse(mockSock.sent[0]).type).toBe('create_room');

    const roomPayload: RoomStatePayload = {
      roomCode: 'ROM4X9',
      mode: 'coop',
      mapSize: 80,
      theme: 'spring',
      seed: 4242,
      peers: [
        { playerId: 1, nation: 'romans', ready: true },
        { playerId: 2, nation: 'vikings', ready: true },
      ],
      started: false,
    };

    mockSock.receive({ type: 'room_state', room: roomPayload, assignedPlayerId: 1 });
    expect(seenRoom).not.toBeNull();
    expect(client.room?.roomCode).toBe('ROM4X9');

    mockSock.receive({ type: 'start_match', room: { ...roomPayload, started: true } });
    expect(started).toBe(true);

    mockSock.receive({ type: 'turn_commands', tick: 12, playerId: 2, commands: [] });
    expect(receivedTurns).toEqual([12]);

    mockSock.receive({ type: 'chat', from: 2, text: 'GLHF!' });
    expect(chats).toEqual(['GLHF!']);

    client.disconnect();
    expect(mockSock.readyState).toBe(3);
  });

  test('LockstepCoordinator supports 4 couch players deterministically (P1..P4)', () => {
    const p1 = new LockstepCoordinator(1, 2, [1, 2, 3, 4]);
    p1.queueLocalCommand({ tick: 0, type: 'place_building', payload: { kind: 12, x: 5, y: 5 } });
    p1.flushLocalTurn(0);

    // Waiting on P2, P3, P4
    expect(p1.canAdvanceTick(2)).toBe(false);
    p1.receiveRemoteTurn(2, [{ tick: 2, type: 'toggle_pause_building', payload: { buildingIndex: 0 } }], undefined, 2);
    expect(p1.canAdvanceTick(2)).toBe(false);
    p1.receiveRemoteTurn(2, [{ tick: 2, type: 'move_units', payload: { ids: [1], x: 9, y: 9 } }], undefined, 3);
    expect(p1.canAdvanceTick(2)).toBe(false);
    p1.receiveRemoteTurn(2, [{ tick: 2, type: 'recruit_unit', payload: { role: 'swordsman' } }], undefined, 4);

    // All 4 peers arrived -> advances in deterministic 1->2->3->4 order!
    expect(p1.canAdvanceTick(2)).toBe(true);
    const drained = p1.drainCommandsForTick(2);
    expect(drained.map((c) => `${c.playerId}:${c.type}`)).toEqual([
      '1:place_building',
      '2:toggle_pause_building',
      '3:move_units',
      '4:recruit_unit',
    ]);
  });

  test('MultiplayerClient forwards ally map pings and mobile reconnect sync snapshots', async () => {
    const mockSock = createMockSocket();
    const pings: Array<{ from: number; x: number; y: number }> = [];
    const snapshots: string[] = [];

    const client = new MultiplayerClient(
      {
        onMapPing: (from, x, y) => pings.push({ from, x, y }),
        onSyncSnapshot: (json) => snapshots.push(json),
      },
      () => mockSock,
    );

    const p = client.connect('ws://localhost:8767');
    mockSock.triggerOpen();
    await p;

    mockSock.receive({ type: 'ping_map', from: 3, x: 24, y: 18, label: 'Defend here!' });
    mockSock.receive({ type: 'sync_snapshot', to: 2, snapshotJson: '{"version":3}' });

    expect(pings).toEqual([{ from: 3, x: 24, y: 18 }]);
    expect(snapshots).toEqual(['{"version":3}']);
  });
});
