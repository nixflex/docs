import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const spec = JSON.parse(read('api-reference/public.openapi.json'));
const schema = response => response.content['application/json'].schema;

test('Monitor release preserves prior operation IDs and binds both new endpoints', () => {
  const before = JSON.parse(execFileSync('git', ['show', '1f594e7:api-reference/public.openapi.json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  for (const [route, item] of Object.entries(before.paths))
    for (const [method, operation] of Object.entries(item))
      assert.equal(spec.paths[route][method].operationId, operation.operationId);
  const pass = spec.paths['/monitor/calls/{callId}/pass'].post;
  assert.equal(pass.responses[201].headers['Cache-Control'].schema.const, 'no-store');
  assert.deepEqual(Object.keys(schema(pass.responses[201]).properties).sort(),
    ['call_id','expires_in','mode','pass','socket_url','takeover']);
  assert.equal(schema(pass.requestBody).additionalProperties, false);
  assert.equal(schema(pass.responses[201]).properties.expires_in.const, 60);
  assert.equal(spec.paths['/monitor/calls'].get.operationId, 'listLiveCalls');
  for (const name of ['call.listening_started', 'call.taken_over']) {
    const event = spec.webhooks[name].post;
    assert.equal(schema(event.requestBody).properties.event.const, name);
    assert.ok(event.parameters.some(p => p.name === 'X-Nixflex-Signature' && p.required));
  }
});

test('Guarded changes and card pauses survive the public build and DOC8 survives the page build', () => {
  const update = spec.paths['/agents/{id}'].put;
  const { changes, if_revision, if_voice } = schema(update.requestBody).properties;
  assert.equal(changes.additionalProperties, false);
  assert.equal(changes.minProperties, 1);
  assert.equal(if_revision.pattern, '^[0-9a-f]{24}$');
  assert.equal(if_voice.additionalProperties, false);
  const flag = changes.properties.call_flag_rules.items;
  assert.deepEqual(flag.allOf[0].then, { required: ['paused'], properties: { paused: { const: true } } });
  assert.deepEqual(schema(update.responses[409]).properties.error.properties.code.enum,
    ['settings_revision_conflict', 'agent_voice_conflict']);
  const warning = read('concepts/variables.mdx').split('\n').find(s => s.includes('missing_voice_details') && s.includes('may be off'));
  assert.ok(warning && read('spec-source/c14-pages/concepts--variables.mdx.txt').includes(warning.trim()));
});

test('Downloadable browser helper waits for playback and reconciles a lost commit acknowledgement', async () => {
  const source = read('downloads/nixflex-monitor.js');
  // Import the real public module with local media and socket fixtures. No live credentials or network.
  const fakeKit = `const { Room, RoomEvent, Track, createLocalAudioTrack } = globalThis.__monitorFixture;`;
  const code = source.replace(/^import .* from "livekit-client";$/m, fakeKit);
  const rooms = [];
  class Room {
    constructor() { rooms.push(this); this.localParticipant = { sid: 'PA_fixture', async publishTrack() {} }; this.handlers = {}; }
    on(event, fn) { this.handlers[event] = fn; }
    async connect() {}
    async startAudio() {}
    async disconnect() {}
  }
  const sent = [];
  let socket;
  class Socket {
    static OPEN = 1;
    constructor() { socket = this; this.readyState = 1; }
    close() { this.readyState = 3; }
    send(wire) {
      const m = JSON.parse(wire);
      sent.push(m);
      if (m.action === 'takeover_commit') throw Error('Lost acknowledgement');
      if (m.requestId) queueMicrotask(() => this.onmessage({ data: JSON.stringify({
        requestId: m.requestId, ok: true, id: m.attemptId, url: 'wss://room.invalid', token: 'fixture',
        phase: sent.some(x => x.action === 'takeover_commit') ? 'active' : 'preparing', micReady: true
      }) }));
    }
  }
  const saved = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  globalThis.__monitorFixture = { Room, RoomEvent: { TrackSubscribed: 'sub', TrackUnsubscribed: 'unsub' },
    Track: { Kind: { Audio: 'audio' }, Source: { Microphone: 'microphone' } },
    createLocalAudioTrack: async () => ({ stop() {} }) };
  try {
    const { openMonitor } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
    const output = { append() {} }, element = { dataset: {}, addEventListener(_, fn) { this.play = fn; }, remove() {} };
    const viewer = openMonitor('wss://fixture.invalid', output, () => {});
    await socket.onmessage({ data: JSON.stringify({ event: 'connected', livekit: { url: 'fixture', token: 'fixture' } }) });
    rooms[0].handlers.sub({ kind: 'audio', attach: () => element }, {}, {});
    assert.equal(sent.length, 0);
    element.play();
    element.play();
    assert.deepEqual(sent, [{ action: 'listen_playing', participantSid: 'PA_fixture' }]);
    const result = await viewer.takeOver(crypto.randomUUID());
    assert.equal(result.phase, 'active');
    assert.equal(element.muted, true);
    assert.deepEqual(sent.slice(1).map(m => m.action), ['takeover_prepare','takeover_status','takeover_commit','takeover_status']);
    assert.equal(sent.find(m => m.action === 'takeover_commit').commandNo, 1);
    viewer.close();
  } finally {
    globalThis.WebSocket = saved;
    delete globalThis.__monitorFixture;
  }
});
