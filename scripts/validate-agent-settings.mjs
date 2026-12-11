// node scripts/validate-agent-settings.mjs <installed Ajv module> <SC7 engine repository> <reviewed ref>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { addAgentSettingsKeywords } from '../downloads/nixflex-agent-settings.mjs';

const [ajvModule, engine, ref] = process.argv.slice(2);
assert.ok(ajvModule && engine && ref, 'Supply the installed validator, engine repository and reviewed ref');
const Ajv = createRequire(import.meta.url)(ajvModule);
const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const cases = read('tests/fixtures/agent-settings-examples.json');
const paths = read('api-reference/public.openapi.json').paths;
const create = paths['/agents'].post.requestBody.content['application/json'].schema;
const update = paths['/agents/{id}'].put.requestBody.content['application/json'].schema;
const revision = 'a'.repeat(24);
const source = execFileSync('git', ['-C', engine, 'show', ref + ':api/agents/actionSettings.js'], { encoding: 'utf8' });
const context = { module: { exports: {} } };
vm.runInNewContext(source, context);
const { FIELDS, problem } = context.module.exports;
assert.deepEqual([...FIELDS].sort(), Object.keys(cases.valid).sort());

function validators(keywords) {
  const ajv = new Ajv({ allErrors: true, unknownFormats: 'ignore', logger: false });
  if (keywords) addAgentSettingsKeywords(ajv);
  const post = ajv.compile(create), put = ajv.compile(update);
  return {
    put,
    check(changes, expected) {
      for (const [validate, body] of [[post, changes], [put, changes],
        [put, { if_revision: revision, ...changes }], [put, { if_revision: revision, changes }]]) {
        assert.equal(validate(body), expected, JSON.stringify({ changes, errors: validate.errors }));
      }
    }
  };
}
const stock = validators(false), full = validators(true);
let checks = 0;
function check(changes, expected, extension = false) {
  const valid = Object.entries(changes).every(([key,value]) => problem(key, value) === null);
  assert.equal(valid, expected, 'SC7 disagrees for ' + JSON.stringify(changes));
  full.check(changes, expected);
  if (!extension) stock.check(changes, expected);
  checks++;
}
check(cases.valid, true);
for (const invalid of cases.invalid) check(invalid, false);
for (const name of FIELDS) check({ [name]: null }, true);
const transfer = cases.valid.transfer_policy, dest = transfer.destinations[0];
check({webhook_events:['call.bookings']},true);
check({incall_sms_policy:{messages:[]}},true);
const message = cases.valid.incall_sms_policy.messages[0];
for(const change of [{confirmed:false},{body:'[WAIT]'},{body:'Hi {name}'},{extra:true}]){
 check({incall_sms_policy:{messages:[{...message,...change}]}},false);
}
check({incall_sms_policy:{messages:[message,message]}},false,true);
const flag = cases.valid.call_flag_rules[0];
for (const [key, values] of Object.entries({
  transfer_policy: [{ enabled: false }, { enabled: false, destinations: [], window: null, closed_reply: '' },
    { ...transfer, window: null, closed_reply: '' }, { ...transfer, window: { days: ['mon'], start_minutes: 0, end_minutes: 1440 } }],
  phone_menu_policy: [{ enabled: false, rules: '' }, { enabled: true, on_menu: 'hang_up' }],
  silence_reminder: [{ enabled: false }, { enabled: true, max_count: 0 }, { enabled: true, max_count: 3 }],
  allow_caller_wait: [false], caller_wait_rules: [''], end_call_rules: [''], incall_sms_policy: [{ rules: '' }],
  call_screening: [{ enabled: false, public_reason: '' }], webhook_events: [[]],
  call_flag_rules: [[{ ...flag, paused_by_card: false }], [{ ...flag, paused: true, paused_by_card: true }]]
})) for (const value of values) check({ [key]: value }, true);
for (const [key, values] of Object.entries({
  transfer_policy: [{ enabled: true }, { ...transfer, closed_reply: '  ' },
    { ...transfer, destinations: [{ ...dest, when: '\n' }] }, { ...transfer, destinations: [{ ...dest, label: ' ' }] },
    { ...transfer, destinations: [{ ...dest, number: '+12' }] }, { ...transfer, window: { ...transfer.window, days: ['mon','mon'] } }],
  phone_menu_policy: [{ enabled: true, on_menu: 'get_through', rules: '\t' }, { enabled: false, on_menu: 'other' }],
  silence_reminder: [{ enabled: true, max_count: 4 }], allow_caller_wait: [0], caller_wait_rules: ['a\0b'],
  end_call_rules: ['a'.repeat(1001)], incall_sms_policy: [{ rules: 'a\0' }],
  call_screening: [{ enabled: true, public_reason: 'x' }, { enabled: true, public_reason: ' ', business_name: 'x' }],
  webhook_events: [['call.started','call.started']], call_flag_rules: [[{ ...flag, enabled: 1 }]]
})) for (const value of values) check({ [key]: value }, false);
for (const duplicate of [{ ...dest, number: '+12025550100' }, { ...dest, id: 'second' }]) {
  check({ transfer_policy: { ...transfer, destinations: [dest, duplicate] } }, false, true);
}
check({ transfer_policy: { ...transfer, window: { ...transfer.window, end_minutes: transfer.window.start_minutes } } }, false, true);
for (const duplicate of [{ ...flag, id: 'other', label: ' ' + flag.label.toUpperCase() }, { ...flag, label: 'Another flag' }]) {
  check({ call_flag_rules: [flag, duplicate] }, false, true);
}
check({ end_call_rules: '😀'.repeat(500) }, true);
check({ end_call_rules: '😀'.repeat(501) }, false, true);
const invalidBodies = [
  { changes: { name: 'edit' } }, { if_revision: revision, changes: {} },
  { if_revision: revision, name: 'mixed', changes: { name: 'edit' } }, { if_revision: 'A'.repeat(24), name: 'edit' },
  { if_voice: {}, name: 'edit' }, { if_voice: { unknown: 'value' }, name: 'edit' },
  { if_voice: { voice_id: false }, name: 'edit' }, { if_revision: revision, unrecognised: true },
  { if_revision: revision }, { if_voice: { language: 'en' } }
];
for (const body of invalidBodies) assert.equal(full.put(body), false, JSON.stringify(body));
assert.equal(full.put({ if_voice: { language: '😀'.repeat(101) }, name: 'edit' }), false);
assert.equal(full.put({ if_voice: { language: 'en', voice_id: null, voice_pair_version: 2 }, name: 'edit' }), true);
for (const row of cases.refusals) {
  const body = { if_revision: revision, ...row.body };
  assert.equal(full.put(body), row.status === 409, row.name);
  assert.equal(stock.put(body), row.status === 409, row.name);
}
console.log(checks + ' setting cases agree with SC7 on create, flat PUT, guarded flat PUT and envelope PUT.');
console.log('All nine shared invalid settings fail stock Ajv. Both 409 fixtures pass shape validation. Unknown guarded fields fail.');
