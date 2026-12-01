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

for (const scenario of ['confirmed refusal', 'lost active ACK', 'ambiguous then terminal']) {
  test('Browser takeover: ' + scenario, async () => {
    const source = read('downloads/nixflex-monitor.js').replace(/^import .* from "livekit-client";$/m,
      'const { Room, RoomEvent, Track, createLocalAudioTrack } = globalThis.__monitorFixture;');
    const rooms = [], sent = [], events = [];
    const mic = { stopped: false, stop() { this.stopped = true; } };
    const elements = [];
    let socket;
    class Room {
      constructor() {
        rooms.push(this);
        this.localParticipant = { sid: 'PA_fixture', async publishTrack(track) { assert.equal(track, mic); } };
        this.handlers = {};
      }
      on(event, fn) { this.handlers[event] = fn; }
      async connect() {}
      async startAudio() {}
      async disconnect() { this.disconnected = true; }
    }
    class Socket {
      static OPEN = 1;
      constructor() { socket = this; this.readyState = 1; }
      close() { this.readyState = 3; }
      send(wire) {
        const m = JSON.parse(wire);
        sent.push(m);
        if (!m.requestId) return;
        let reply = { ok: true, phase: 'preparing', micReady: true, aiStopped: false };
        if (m.action === 'takeover_prepare') Object.assign(reply, { id: m.attemptId, url: 'wss://room.invalid', token: 'fixture' });
        if (m.action === 'takeover_commit') {
          assert.equal(elements[0].muted, true);
          if (scenario === 'lost active ACK') return; // The successful commit reply never arrives.
          reply = scenario === 'confirmed refusal'
            ? { ok: false, phase: 'ending', aiStopped: false, reason: 'The AI has not been stopped.' }
            : { ok: false, code: 'control_unavailable' };
        }
        if (m.action === 'takeover_status' && sent.some(x => x.action === 'takeover_commit')) {
          if (scenario === 'lost active ACK') Object.assign(reply, { phase: 'active', aiStopped: true });
          else if (sent.filter(x => x.action === 'takeover_status').length === 3) reply.phase = 'ended';
        }
        queueMicrotask(() => this.onmessage({ data: JSON.stringify({ ...reply, requestId: m.requestId }) }));
      }
    }
    const savedSocket = globalThis.WebSocket;
    globalThis.WebSocket = Socket;
    globalThis.__monitorFixture = { Room, RoomEvent: { TrackSubscribed: 'sub', TrackUnsubscribed: 'unsub' },
      Track: { Kind: { Audio: 'audio' }, Source: { Microphone: 'microphone' } }, createLocalAudioTrack: async () => mic };
    try {
      const { openMonitor } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64') + '#' + encodeURIComponent(scenario));
      const element = { dataset: {}, addEventListener(_, fn) { this.play = fn; }, remove() { this.removed = true; } };
      const viewer = openMonitor('wss://fixture.invalid', { append(el) { elements.push(el); } }, msg => events.push(msg.event));
      await socket.onmessage({ data: JSON.stringify({ event: 'connected', livekit: { url: 'fixture', token: 'fixture' } }) });
      rooms[0].handlers.sub({ kind: 'audio', attach: () => element }, {}, {});
      assert.equal(sent.length, 0);
      element.play();
      element.play();
      assert.deepEqual(sent, [{ action: 'listen_playing', participantSid: 'PA_fixture' }]);
      const attempt = crypto.randomUUID();
      const reply = await viewer.takeOver(attempt);
      if (scenario === 'lost active ACK') {
        assert.equal(reply.phase, 'active');
        assert.equal(reply.aiStopped, true);
        assert.equal(element.muted, true);
        assert.equal(mic.stopped, false);
        assert.ok(!rooms[1].disconnected);
        assert.deepEqual(sent.slice(1).map(m => m.action),
          ['takeover_prepare','takeover_status','takeover_commit','takeover_status']);
      } else {
        if (scenario === 'ambiguous then terminal') {
          assert.equal(reply.phase, 'preparing');
          assert.equal(mic.stopped, false);
          assert.equal(element.muted, true);
          assert.equal((await viewer.takeoverStatus(attempt)).phase, 'ended');
        } else assert.equal(reply.ok, false);
        assert.equal(element.muted, false);
        assert.ok(!element.removed && !rooms[0].disconnected);
        assert.equal(socket.readyState, Socket.OPEN);
        assert.equal(mic.stopped, true);
        assert.equal(rooms[1].disconnected, true);
        assert.equal(events.at(-1), 'listening_restored');
      }
      assert.deepEqual(sent.filter(m => m.action === 'takeover_commit').map(m => m.commandNo), [1]);
      viewer.close();
    } finally {
      globalThis.WebSocket = savedSocket;
      delete globalThis.__monitorFixture;
    }
  });
}
