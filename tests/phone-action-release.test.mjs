import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertProviderNames } from './support/phone-action-provider-check.mjs';

const spec = JSON.parse(readFileSync(new URL('../api-reference/public.openapi.json', import.meta.url)));
const media = operation => operation.responses[200].content['application/json'];

test('number updates document all 24 public fields in the response and example', () => {
  const response = media(spec.paths['/phone-numbers/{phoneNumber}'].patch);
  const saved = response.schema.properties.phone_number.oneOf[0];
  const fields = [
    'agent_id', 'call_screening', 'custom_prompt', 'dtmf_enabled', 'inbound_enabled', 'incall_sms_policy',
    'monitor_enabled', 'outbound_enabled', 'phone_menu_policy', 'phone_number', 'record_call', 'recording_source',
    'require_booking_confirmation', 'sms_prompt', 'sms_reply_enabled', 'speaking_rate', 'transfer_policy',
    'voice_id', 'voicemail_leave_enabled', 'voicemail_message', 'web_agent_enabled', 'web_calls_enabled',
    'web_functions_enabled', 'web_prompt'
  ];
  assert.deepEqual([...saved.required].sort(), fields);
  assert.deepEqual(Object.keys(response.example.phone_number).sort(), fields);
});

test('active suppressions and verified re-subscriptions have distinct paged responses', () => {
  const operation = spec.paths['/contact-suppressions'].get;
  assert.deepEqual(operation.parameters.find(p => p.name === 'history').schema.enum, ['resubscriptions']);
  const page = media(operation).schema;
  assert.deepEqual(page.required, ['next_cursor']);
  assert.deepEqual(page.oneOf, [{ required: ['entries'] }, { required: ['events'] }]);
  assert.equal(page.properties.events.maxItems, 25);
  const receipt = page.properties.events.items;
  assert.deepEqual([...receipt.required].sort(), ['business_number', 'event', 'message', 'phone_number', 'recorded_at', 'sent_at']);
  assert.equal(receipt.properties.event.const, 'sms_resubscribe');
  for (const example of page.examples) {
    assert.equal(Number('events' in example) + Number('entries' in example), 1);
    assert.ok('next_cursor' in example);
  }
});

test('the public signing-key name is refused outside its exact PATCH restriction', () => {
  const route = '/phone-numbers/{phoneNumber}';
  const key = 'telnyx_public_key';
  const pattern = /telnyx/i;
  const source = { paths: { [route]: { patch: spec.paths[route].patch } } };
  assert.doesNotThrow(() => assertProviderNames(source, pattern));
  for (const insert of [
    s => { s.description = key; },
    s => { s.paths['/agents'] = { get: { description: key } }; },
    s => { s.paths[route].patch.responses[200].description = key; },
    s => { s.paths[route].patch.requestBody.content['application/json'].schema.oneOf[0].properties[key] = {}; },
    s => {
      const rules = s.paths[route].patch.requestBody.content['application/json'].schema.oneOf[0].allOf;
      rules.push(structuredClone(rules[0]));
    },
    s => {
      const rule = s.paths[route].patch.requestBody.content['application/json'].schema.oneOf[0].allOf[0];
      rule.not.anyOf.pop();
    }
  ]) {
    const changed = structuredClone(source);
    insert(changed);
    assert.throws(() => assertProviderNames(changed, pattern), assert.AssertionError);
  }
});
