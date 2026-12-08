// Public wire projection checked against the 7 December release.
const text = {type:'string'};
const bool = {type:'boolean'};
const nullable = {type:['string','null']};
const count = {type:'integer',minimum:0};
const exact = properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const id = {type:'string',minLength:1,maxLength:200,'x-nixflex-max-utf16':200,
  pattern:'^[^\\x00-\\x1f\\x7f]+$',allOf:[{pattern:'\\S'}]};
const rule = {type:'string',pattern:'^[A-Za-z0-9_-]{1,40}$'};
const matches = {type:'array',minItems:1,maxItems:10,items:exact({id:rule,label:{type:'string',maxLength:48}})};
const flags = exact({matches,seen:bool});
const instant = {type:'string',format:'date-time',maxLength:40,pattern:'^\\d{4}-\\d\\d-\\d\\dT.*(Z|[+-]\\d\\d:\\d\\d)$'};
const uuid = {type:'string',format:'uuid',pattern:'^[0-9A-Fa-f]{8}-(?:[0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}$'};
const query = (name,schema,description) => ({name,in:'query',required:false,schema,description});
const json = (schema,example) => ({content:{'application/json':{schema,example}}});
const success = op => op.responses[200].content['application/json'].schema;
const limit = {...count,minimum:1,maximum:50,default:50};
const offset = {...count,maximum:1000000,default:0};
const row = exact({call_id:id,agent_id:nullable,agent_name:nullable,created_at:{...nullable,format:'date-time'},
  number:nullable,caller_name:nullable,duration_ms:{type:['integer','null']},call_summary:nullable,call_flags:flags});
const sample = {call_id:'call_42',agent_id:'agent_7',agent_name:'Reception',created_at:'2026-12-07T10:00:00Z',
  number:null,caller_name:null,duration_ms:42000,call_summary:'The caller asked for a quote and a callback.',
  call_flags:{matches:[{id:'callback',label:'Wants a callback'},{id:'quote',label:'Quote requested'}],seen:false}};
const error = (code,description) => ({description,...json(exact({error:{
  type:'object',required:['type','code','message','doc_url'],properties:{
    type:text,code:{type:'string',enum:[code]},message:text,doc_url:text,details:{type:'object',additionalProperties:true}
  }}}))});
const failures = () => ({
  400:error('invalid_call_flags','Correct the flag filters or body before retrying.'),
  401:error('unauthorized','Authenticate the intended account.'),
  403:error('permission_denied','Ask the account owner to check permissions.'),
  404:error('not_found','Flags are disabled or the requested flagged call is inaccessible.'),
  429:error('rate_limit_exceeded','Wait for the rate limit to reset.'),
  503:error('call_flags_unavailable','Retry the same request later. Never infer an empty list.')
});

export function applyJoinRelease(spec) {
  const paths = spec.paths;
  paths['/calls/flags'] = {get:{
    operationId:'listFlaggedCalls',tags:['Calls'],summary:'List flagged calls',
    description:'One row per call, newest created_at then call_id descending. Filters combine. Unknown parameters are rejected. Use canonical decimal page bounds. Reading has no side effects.',
    parameters:[query('flag',rule,'Saved rule ID, not its label.'),query('agent',id,'Agent ID.'),
      {...query('call_id',{type:'array',minItems:1,maxItems:50,items:id},'Repeat this key for each call ID.'),style:'form',explode:true},
      query('since',instant,'Inclusive start before until.'),query('until',instant,'Exclusive end after since.'),
      query('seen',bool,'Omit for both states.'),query('limit',limit,'Rows per request.'),query('offset',offset,'Rows to skip.')],
    responses:{200:{description:'Filtered total and account-wide unseen calls.',
      ...json(exact({data:{type:'array',items:row,maxItems:50},total:count,unseen:count,limit,offset,has_more:bool}),
        {data:[sample],total:1,unseen:3,limit:50,offset:0,has_more:false})},...failures()}
  }};
  paths['/calls/flags/seen'] = {post:{
    operationId:'markCallFlagsSeen',tags:['Calls'],summary:'Mark a flagged call seen',
    description:'Owner or Admin write. Marks all matches on this call seen account-wide. Repeating the same request is safe.',
    requestBody:{required:true,...json(exact({call_id:id}),{call_id:sample.call_id})},
    responses:{200:{description:'The call is seen.',...json(exact({call_id:id,seen:{const:true}}),{call_id:sample.call_id,seen:true})},...failures()}
  }};
  for (const legacy of [success(paths['/calls'].get).anyOf[0].items,success(paths['/calls/{id}'].get).anyOf[0]]) {
    legacy.properties.call_flags = {anyOf:[flags,{type:'null'}],description:'Optional saved matches on default call rows only.'};
  }
  const signature = structuredClone(spec.webhooks['call.bookings'].post.parameters);
  signature[0].description = 'Verify the timestamp, a dot and original bytes with the account signing secret. Reject stale signatures.';
  spec.webhooks['call.flagged'] = {post:{summary:'A call matched one or more flags. Includes the saved flag names.',
    security:[],parameters:signature,requestBody:{required:true,...json(exact({event:{const:'call.flagged'},call_id:id,agent_id:id,flags:matches}),
      {event:'call.flagged',call_id:sample.call_id,agent_id:sample.agent_id,flags:sample.call_flags.matches})},
    responses:{200:{description:'Received. Deduplicate retries by account, event and call ID.'}}}};
  const recording = success(paths['/calls/{id}/recording'].get).properties.status;
  recording.enum.push('carrier_unconfirmed');
  recording.description += ' carrier_unconfirmed means the carrier outcome could not be confirmed. Check again before drawing conclusions.';
  const erase = paths['/phone-numbers/{phoneNumber}/callers/{callerNumber}'].delete;
  erase.parameters.push(query('archive_id',uuid,'Target this archived export row only. Omit for ordinary deletion.'));
  success(erase).properties.archive_id = uuid;
  erase.responses[400].description += ' invalid_id means the archive selector is malformed.';
  const media = erase.responses[400].content['application/json'];
  media.examples ||= {};
  if (media.example) { media.examples.missing_field={value:media.example}; delete media.example; }
  media.examples.invalid_id={value:{error:{code:'invalid_id',message:'Use the archive_id from your caller export.'}}};
  const outcome = {reason:nullable,status_label:nullable,hold_reason:nullable};
  const voice = paths['/campaigns/{id}'].get;
  voice.parameters.push(query('include',{type:'string',enum:['recipients']},'Include a page of recipient outcomes.'),
    query('limit',{type:'integer',minimum:1,maximum:500,default:200},'Recipient page size.'),
    query('recipient_cursor',uuid,'Use the returned recipient cursor with include=recipients.'));
  voice.responses[400]=error('invalid_request','Supply a valid recipient cursor and page size.');
  const detail = success(voice);
  detail.properties.recipients={type:'array',items:{...exact({id:uuid,phone_number:text,call_id:nullable,status:text,...outcome}),
    required:['id','phone_number','call_id','status','hold_reason']}};
  detail.properties.pagination=exact({recipient_cursor:{...nullable,format:'uuid'}});
  detail.dependentRequired={recipients:['pagination'],pagination:['recipients']};
  const sms = success(paths['/sms/campaigns/{id}'].get).properties.recipients.items;
  Object.assign(sms.properties,{reason:nullable,status_label:nullable});
  for (const schema of [sms,detail.properties.recipients.items]) {
    schema.description = 'A verified pre-send block returns failed, reason do_not_contact, status_label Not sent - do not contact and hold_reason null. No new charge or automatic retry.';
  }
}
