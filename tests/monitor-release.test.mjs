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

// MON-F2: engine contract at codex/monitor-api 52a85a7 (api/monitorPass.js, shared/monitor/listenerCapacity.js,
// shared/monitor/liveSession.js, shared/monitor/monitorSocket.js).
const seatsFull = 'Audio seats are full. Text mode is still available.';
const monitorPages = ['api-reference/monitor/create-pass', 'api-reference/monitor/socket',
  'guides/developer/live-monitor', 'guides/developer/live-monitor/apps'];

test('MON-F2 audio seats: HTTP 409 audio_seats_full is published with the exact engine body', () => {
  const pass = spec.paths['/monitor/calls/{callId}/pass'].post;
  const conflict = pass.responses[409].content['application/json'];
  assert.deepEqual(conflict.schema.properties.error.properties.code.enum, ['call_ended', 'audio_seats_full']);
  const body = { error: { type: 'conflict', code: 'audio_seats_full', message: seatsFull,
    doc_url: 'https://docs.nixflex.com/errors/audio_seats_full', details: {} } };
  assert.deepEqual(conflict.examples.audio_seats_full.value, body);
  const reference = read('api-reference/monitor/create-pass.mdx');
  assert.ok(reference.includes(JSON.stringify(body)), 'reference shows the exact 409 body');
  assert.match(reference, /^\| 409 \| `call_ended`, `audio_seats_full` \|.*no pass was issued.*\{"mode":"text"\}/m);
  assert.match(read('guides/developer/live-monitor.mdx'), /HTTP 409 `audio_seats_full` with the message “Audio seats are full\. Text mode is still available\.” No pass is issued\./);
});

test('MON-F2 audio seats: socket refusal, 100-listener refusal and limits are documented on every monitor page', () => {
  const socket = read('api-reference/monitor/socket.mdx');
  assert.ok(socket.includes('{"event":"error","code":"audio_seats_full","reason":"' + seatsFull + '"}'), 'exact socket refusal');
  assert.match(socket, /A pass does not reserve a seat\./);
  assert.match(socket, /already has 100 listeners, the next connection receives `connection_unavailable` and closes/);
  assert.match(socket, /Closing an audio connection frees its seat/);
  assert.doesNotMatch(socket, /listener limit is 100 per call/);
  for (const slug of monitorPages) {
    const page = read(slug + '.mdx');
    assert.match(page, /up to 10 audio listeners at the same time and up to 100 listeners in total across audio and text/, slug);
    assert.ok(page.includes('{"mode":"text"}'), slug + ' names the text fallback');
  }
});

test('MON-F2 join deadline, public socket address and outage-tolerant monitor events', () => {
  const pass = spec.paths['/monitor/calls/{callId}/pass'].post;
  assert.equal(schema(pass.responses[201]).properties.socket_url.pattern, '^wss://');
  assert.match(pass.description, /The 60 seconds is a deadline to join\. A connected listener keeps listening while their permission holds\./);
  for (const slug of ['api-reference/monitor/create-pass', 'api-reference/monitor/socket', 'guides/developer/live-monitor']) {
    const page = read(slug + '.mdx');
    assert.match(page, /deadline to join\. A connected listener keeps listening (?:after it )?while their permission holds\./, slug);
    assert.match(page, /always uses the public `wss:\/\/` address of the API/, slug);
  }
  for (const description of [pass.description, read('api-reference/monitor/socket.mdx'), read('guides/developer/live-monitor.mdx')])
    assert.ok(description.includes('The access check runs about every 2 seconds. Audio stops as soon as the check detects lost access.'));
});

const webhookPages = ['api-reference/webhooks', 'advanced/webhooks', 'guides/developer/webhooks/event-types'];
const monitorEvents = ['call.listening_started', 'call.taken_over'];
const recovery = 'The engine knows recovery is durable when Redis acknowledges the event. A process failure before the first successful Redis write can lose the event. Pending journal entries expire 7 days after the first successful Redis write. Retries do not reset that clock. Queued deliveries follow the queue retry policy. Transport redelivery can repeat an event.';
const deletion = 'After a call deletion is confirmed, its waiting monitor events are not sent. An event that was already being sent at that moment may still arrive.';
const webhookDescriptions = monitorEvents.map(name => schema(spec.webhooks[name].post.requestBody).description);
const monitorCopies = [...webhookPages, 'guides/developer/live-monitor'].map(slug => read(slug + '.mdx'))
  .concat(webhookDescriptions);

test('MON-R4-CLOCK recovery acknowledgement and expiry from the first successful write', () => {
  for (const copy of monitorCopies) assert.ok(copy.includes(recovery));
});

test('MON-R4-DELETE waiting and in-flight events after confirmed deletion', () => {
  for (const copy of monitorCopies) assert.ok(copy.includes(deletion));
});

function checkWebhookPage(page) {
  assert.match(page, /deduplicate by trusted account, event name and call ID\./);
}

for (const slug of webhookPages) {
  test('MON-R4-DEDUPE trusted account required on ' + slug, () => {
    const page = read(slug + '.mdx');
    checkWebhookPage(page);
    const unscoped = page.replace('deduplicate by trusted account, event name', 'deduplicate by event name');
    assert.throws(() => checkWebhookPage(unscoped), assert.AssertionError);
    // The Monitor guide's wording also omits the account and previously passed the shared regex.
    assert.throws(() => checkWebhookPage(unscoped.replace('deduplicate by event name', 'deduplicate by event type')), assert.AssertionError);
  });
}

test('MON-R4-DEDUPE Monitor guide and webhook schemas use their own field names', () => {
  assert.match(read('guides/developer/live-monitor.mdx'), /deduplicate by event type and call ID\./);
  for (const description of webhookDescriptions) assert.match(description, /Deduplicate by event and call_id\./);
});

test('MON-R4-LIST text-only examples match the verified directory response', () => {
  const media = spec.paths['/monitor/calls'].get.responses[200].content['application/json'];
  const field = media.schema.properties.calls.items.properties.listeners;
  assert.deepEqual([field.minimum, field.maximum], [0, 10]);
  assert.equal(field.description, 'Audio listeners on this call (0 to 10). Text-only listeners do not count.');
  assert.equal(media.schema.properties.calls.items.properties.state.enum, undefined);
  // Captured from a verified synthetic inbound call with one attached text listener.
  const projected = JSON.parse(read('tests/fixtures/monitor-text-only.json'));
  const page = read('api-reference/monitor/list-live-calls.mdx');
  const example = JSON.parse(page.match(/```json\s+([\s\S]*?)```/)[1]);
  assert.equal(projected.complete, true);
  assert.equal(projected.calls.length, 1);
  assert.equal(projected.calls[0].state, 'live');
  assert.equal(projected.live_count, 1);
  assert.equal(projected.calls[0].listeners, 0);
  assert.equal(projected.listening_count, 0);
  assert.deepEqual(example, projected);
  assert.deepEqual(media.examples.text_only.value, projected);
});

test('MON-F2 public monitor pages keep media servers, internal costs and raw keys out', () => {
  for (const file of [...monitorPages.map(slug => slug + '.mdx'), 'api-reference/monitor/list-live-calls.mdx',
    'concepts/live-monitor.mdx', 'guides/live-monitoring.mdx', 'downloads/nixflex-monitor.js']) {
    const text = read(file);
    assert.doesNotMatch(text, /LiveKit Cloud|Nixflex RTC|publisher/i, file);
    assert.doesNotMatch(text, /[?&]key=nxf_|nxfs_/, file + ' shows no raw API key in a socket URL');
  }
});

test('MON-F2 AI rules carry the join deadline, seat limits, text fallback and event deduplication', () => {
  const rules = read('ai-rules.md');
  assert.match(rules, /Its 60 seconds is a deadline to join\. A connected listener stays while permission holds\./);
  assert.match(rules, /A call takes 10 audio listeners and 100 in total with text\. On HTTP 409 or socket audio_seats_full, issue a fresh text pass\./);
  for (const copy of [rules, read('snippets/ai-rules/webhooks.mdx')]) {
    assert.ok(copy.includes('Recovery becomes durable after the engine receives its first Redis acknowledgement for the event. Pending events expire 7 days after that first write. Transport redelivery can repeat an event. Deduplicate by event and call ID. After a call deletion is confirmed, its waiting monitor events are not sent.'));
  }
  for (const copy of [rules, read('snippets/ai-rules/testing-live-status.mdx')]) {
    assert.ok(copy.includes('The access check runs about every 2 seconds. Audio stops as soon as the check detects lost access.'));
    assert.match(copy, /counts only audio listeners in the listeners field \(0 to 10\)/);
  }
  for (const copy of ['CLAUDE.md', 'AGENTS.md', 'downloads/nixflex-ai-rules.txt']) assert.equal(read(copy), rules, copy);
  assert.ok(Buffer.byteLength(rules) <= 28672, 'rules stay within the 28,672-byte cap');
});

for (const code of ['audio_seats_full', 'connection_unavailable']) {
  test('Browser listen: socket ' + code + (code === 'audio_seats_full' ? ' offers the text fallback' : ' offers no text fallback'), async () => {
    const source = read('downloads/nixflex-monitor.js').replace(/^import .* from "livekit-client";$/m,
      'const { Room, RoomEvent, Track, createLocalAudioTrack } = globalThis.__monitorFixture;');
    const rooms = [], events = [];
    let socket;
    class Room {
      constructor() { rooms.push(this); }
      on() {}
      async connect() { this.connected = true; }
      async disconnect() { this.disconnected = true; }
    }
    class Socket {
      static OPEN = 1;
      constructor(url) { socket = this; this.url = url; this.readyState = 1; this.sent = []; }
      send(wire) { this.sent.push(wire); }
      close() { this.readyState = 3; }
    }
    const savedSocket = globalThis.WebSocket;
    globalThis.WebSocket = Socket;
    globalThis.__monitorFixture = { Room, RoomEvent: { TrackSubscribed: 'sub', TrackUnsubscribed: 'unsub' },
      Track: { Kind: { Audio: 'audio' }, Source: { Microphone: 'microphone' } }, createLocalAudioTrack: async () => assert.fail('no microphone') };
    try {
      const { openMonitor } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64') + '#' + code);
      const container = { append() { assert.fail('no audio element'); } };
      openMonitor('wss://fixture.invalid/monitor/listen?callId=CA1&key=mon_audio', container, message => events.push(message));
      const audioSocket = socket;
      const reason = code === 'audio_seats_full' ? seatsFull : 'Connection unavailable';
      await audioSocket.onmessage({ data: JSON.stringify({ event: 'error', code, reason }) });
      const offered = code === 'audio_seats_full' ? [{ event: 'text_available', code, reason }] : [];
      assert.deepEqual(events, [{ event: 'error', code, reason }, ...offered]);
      assert.equal(audioSocket.readyState, 3);
      assert.ok(!rooms[0].connected, 'no audio room joined');
      assert.deepEqual(audioSocket.sent, []);
      audioSocket.onclose();
      assert.deepEqual(events.at(-1), { event: 'closed' });
      if (code !== 'audio_seats_full') return;
      // The app follows the offer with a fresh text pass. The same helper shows the transcript and joins no room.
      const text = openMonitor('wss://fixture.invalid/monitor/listen?callId=CA1&key=mon_text&mode=text', container, message => events.push(message));
      assert.notEqual(socket, audioSocket);
      await socket.onmessage({ data: JSON.stringify({ event: 'connected', callId: 'CA1', mode: 'text', transcript: [], transcriptSeq: 0, takeoverEnabled: false }) });
      await socket.onmessage({ data: JSON.stringify({ event: 'transcript_line', line: { role: 'caller', text: 'Hello' }, seq: 1 }) });
      assert.deepEqual(events.slice(-2).map(message => message.event), ['connected', 'transcript_line']);
      assert.ok(!rooms[1].connected, 'text mode joins no audio room');
      assert.deepEqual(socket.sent, []);
      assert.equal(socket.readyState, Socket.OPEN);
      text.close();
    } finally {
      globalThis.WebSocket = savedSocket;
      delete globalThis.__monitorFixture;
    }
  });
}
