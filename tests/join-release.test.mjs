import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const spec = JSON.parse(read('api-reference/public.openapi.json'));
const paths = spec.paths;
const media = obj => obj.content['application/json'];
const ok = op => media(op.responses[200]).schema;

test('JOIN flags are separate from legacy and history pagination',()=>{
  const list = paths['/calls/flags'].get;
  const params = Object.fromEntries(list.parameters.map(p=>[p.name,p]));
  assert.deepEqual(Object.keys(params).sort(),['agent','call_id','flag','limit','offset','seen','since','until']);
  assert.equal(params.call_id.explode,true);
  assert.equal(params.call_id.style,'form');
  assert.equal(params.call_id.schema.maxItems,50);
  assert.equal(params.limit.schema.default,50);
  assert.equal(params.offset.schema.maximum,1000000);
  const page = media(list.responses[200]).example;
  assert.equal(page.data.length,1);
  assert.equal(page.data[0].call_flags.matches.length,2);
  assert.ok(page.unseen>page.total);
  const seen = paths['/calls/flags/seen'].post;
  assert.deepEqual(media(seen.requestBody).schema.required,['call_id']);
  assert.equal(media(seen.requestBody).schema.additionalProperties,false);
  assert.equal(ok(seen).properties.seen.const,true);
  for(const op of [seen,list]) assert.deepEqual(Object.keys(op.responses),['200','400','401','403','404','429','503']);
  for(const row of [ok(paths['/calls'].get).anyOf[0].items,ok(paths['/calls/{id}'].get).anyOf[0]]) {
    assert.ok(row.properties.call_flags.anyOf.some(t=>t.type==='null'));
    assert.ok(!row.required?.includes('call_flags'));
  }
  for(const view of [ok(paths['/calls/history'].get),ok(paths['/calls'].get).anyOf[1],ok(paths['/calls/{id}'].get).anyOf[1]])
    assert.doesNotMatch(JSON.stringify(view),/call_flags/);
});

test('JOIN event contains only saved matches and identifiers',()=>{
  const event = spec.webhooks['call.flagged'].post;
  assert.equal(event.parameters[0].name,'X-Nixflex-Signature');
  const schema=media(event.requestBody).schema;
  assert.deepEqual(schema.required,['event','call_id','agent_id','flags']);
  assert.equal(schema.additionalProperties,false);
  assert.deepEqual(schema.properties.flags.items.required,['id','label']);
  assert.equal(schema.properties.flags.items.additionalProperties,false);
  for(const file of ['llms.txt','ai-rules.md','snippets/ai-rules/webhooks.mdx'])
    assert.match(read(file),/call\.flagged/);
  for(const path of ['api-reference/calls/flags','api-reference/calls/flags-seen','api-reference/call-flagged'])
    assert.ok(read('llms.txt').includes('https://docs.nixflex.com/'+path));
});

test('JOIN campaign outcomes, uncertain recordings and optional caller archive selection',()=>{
  for(const path of ['/campaigns/{id}','/sms/campaigns/{id}']){
    const recipient=ok(paths[path].get).properties.recipients.items;
    for(const k of ['status','reason','status_label','hold_reason'])assert.ok(recipient.properties[k]);
    assert.match(recipient.description,/Not sent - do not contact/);
  }
  assert.ok(ok(paths['/calls/{id}/recording'].get).properties.status.enum.includes('carrier_unconfirmed'));
  const erase=paths['/phone-numbers/{phoneNumber}/callers/{callerNumber}'].delete;
  const selector=erase.parameters.find(p=>p.name==='archive_id');
  assert.equal(selector.required,false);
  assert.equal(selector.schema.format,'uuid');
  assert.ok(ok(erase).properties.archive_id);
  assert.ok(media(erase.responses[400]).examples.invalid_id);
});

test('JOIN published directories enumerate each client entry exactly once',()=>{
  for(const [file,regex,n] of [
    ['sdks/node',/^\| `(client\.[^`]+)` \|/gm,145],
    ['sdks/python',/^\| `(client\.[^`]+)` \|/gm,142],
    ['sdks/mcp',/^\| `(\w+)` \| (?:Read|Write or state change) \|/gm,100],
    ['cli/commands',/^\| `(nixflex [^`]+)` \|$/gm,151]
  ]){
    const names=[...read(file+'.mdx').matchAll(regex)].map(m=>m[1]);
    assert.equal(names.length,n,file);
    assert.equal(new Set(names).size,n,file);
  }
});
