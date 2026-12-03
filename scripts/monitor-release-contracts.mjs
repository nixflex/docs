// Apply the switch-gated agent settings and signed monitor events to the expanded public spec.
const jsonSchema = response => response.content['application/json'].schema;
const string = { type: 'string' };
const bool = { type: 'boolean' };
const nullable = schema => ({ ...schema, type: [schema.type, 'null'] });
const bounded = maxLength => ({ type: 'string', maxLength });
// SC7 measures JavaScript UTF-16 code units. maxLength alone counts Unicode code points.
const codeUnits = maxLength => ({ maxLength, 'x-nixflex-max-utf16': maxLength });
const text = limit => ({ type: 'string', ...codeUnits(limit), pattern: '^[^\\u0000]*$' });
const nonblank = { pattern: '\\S' };
const requiredText = limit => ({ ...text(limit), allOf: [nonblank] });
const when = (properties, then) => ({ if: { type: 'object', required: Object.keys(properties), properties }, then });
const enabled = { enabled: { const: true } };
const object = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const id = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' };
const flag = object({ id, label: requiredText(48), watch_for: requiredText(240), enabled: bool,
  paused: bool, paused_by_card: bool }, ['id', 'label', 'watch_for', 'enabled']);
flag.allOf = [{ if: { required: ['paused_by_card'], properties: { paused_by_card: { const: true } } },
  then: { required: ['paused'], properties: { paused: { const: true } } } }];
const destination = object({ id, label: requiredText(60), number: { type: 'string', pattern: '^\\+[1-9]\\d{6,14}$' },
  when: requiredText(240) }, ['id', 'label', 'number', 'when']);
const window = object({
  days: { type: 'array', minItems: 1, maxItems: 7, uniqueItems: true, items: { enum: ['mon','tue','wed','thu','fri','sat','sun'] } },
  start_minutes: { type: 'integer', minimum: 0, maximum: 1439 }, end_minutes: { type: 'integer', minimum: 0, maximum: 1440 }
}, ['days', 'start_minutes', 'end_minutes']);
window['x-nixflex-distinct-fields'] = ['start_minutes', 'end_minutes'];
window.description = 'Start and end must differ. An overnight window can end before it starts.';
const settings = {
  transfer_policy: object({ enabled: bool, destinations: { type: 'array', maxItems: 8, items: destination,
    uniqueItems: true, 'x-nixflex-unique-fields': { id: 'exact', number: 'exact' },
    description: 'Each destination ID and each phone number must be unique.' },
    connect_line: text(160), window: nullable(window), closed_reply: text(240) }, ['enabled']),
  phone_menu_policy: object({ enabled: bool, on_menu: { enum: ['get_through', 'hang_up'] }, rules: text(1000) }, ['enabled']),
  silence_reminder: object({ enabled: bool, max_count: { type: 'integer', minimum: 0, maximum: 3 } }, ['enabled']),
  allow_caller_wait: bool, caller_wait_rules: text(1000), end_call_rules: text(1000),
  incall_sms_policy: object({ rules: text(1000) }, ['rules']),
  call_screening: object({ enabled: bool, business_name: text(80), public_reason: text(160) }, ['enabled']),
  call_flag_rules: { type: 'array', maxItems: 10, items: flag, uniqueItems: true,
    'x-nixflex-unique-fields': { id: 'exact', label: 'trim-lowercase' },
    description: 'IDs must be unique. Flag labels must be unique after trimming whitespace and converting to lowercase.' },
  webhook_events: { type: 'array', maxItems: 4, uniqueItems: true, items: { enum: ['call.started','call.completed','call.bookings','call.flagged'] } }
};
settings.transfer_policy.allOf = [
  when(enabled, { required: ['destinations'], properties: { destinations: { minItems: 1 } } }),
  when({ ...enabled, window: { type: 'object' } }, { required: ['closed_reply'], properties: { closed_reply: nonblank } })
];
settings.phone_menu_policy.allOf = [
  when(enabled, { required: ['on_menu'] }),
  when({ ...enabled, on_menu: { const: 'get_through' } }, { required: ['rules'], properties: { rules: nonblank } })
];
settings.silence_reminder.allOf = [when(enabled, { required: ['max_count'] })];
settings.call_screening.allOf = [when(enabled, { required: ['business_name','public_reason'],
  properties: { business_name: nonblank, public_reason: nonblank } })];
const optionalSettings = Object.fromEntries(Object.entries(settings).map(([name, schema]) => [name, nullable(schema)]));
const revision = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const voiceKeys = ['voice_key','voice_id','language','voice_route_key','backup_voice_key','backup_voice_route_key','voice_pair_version'];
const voice = { ...object(Object.fromEntries(voiceKeys.map(k => [k, { type: ['string','integer','null'], ...codeUnits(200) }])), []), minProperties: 1 };

export function applyMonitorRelease(spec) {
  const agents = spec.paths['/agents'], byId = spec.paths['/agents/{id}'];
  for (const row of [jsonSchema(agents.post.responses[201]), jsonSchema(byId.put.responses[200]),
    jsonSchema(byId.get.responses[200]), jsonSchema(agents.get.responses[200]).items]) {
    Object.assign(row.properties, optionalSettings, { settings_revision: { ...revision, readOnly: true, description: 'Returned with the agent settings switch enabled.' } });
  }
  const update = jsonSchema(byId.put.requestBody);
  const create = jsonSchema(agents.post.requestBody);
  Object.assign(create.properties, optionalSettings);
  Object.assign(update.properties, optionalSettings, { voice_route_key: nullable(bounded(200)),
    backup_voice_key: nullable(bounded(36)), backup_voice_route_key: nullable(bounded(200)) });
  const changes = { type: 'object', minProperties: 1, additionalProperties: false, properties: { ...update.properties } };
  Object.assign(update.properties, { if_revision: revision, if_voice: voice, changes });
  update.description += ' With settings enabled, guards reject unknown fields. Use the revision from a fresh read. An envelope requires if_revision and places every edit inside changes. A disabled engine rejects the envelope with empty_agent_update and older engines can return invalid_agent_field.';
  update.allOf = [
    { if: { required: ['changes'] }, then: { required: ['if_revision'], propertyNames: { enum: ['changes','if_voice','if_revision'] } } },
    { if: { anyOf: [{ required: ['if_voice'] }, { required: ['if_revision'] }] },
      then: { propertyNames: { enum: Object.keys(update.properties) }, anyOf: ['changes', ...Object.keys(changes.properties)].map(field => ({ required: [field] })) } }
  ];
  for (const [event, description] of Object.entries({
    'call.listening_started': 'First confirmed audio playback, once per call per destination.',
    'call.taken_over': 'First committed human takeover, once per call per destination.'
  })) {
    const booking = spec.webhooks['call.bookings'].post;
    const payload = { type: 'object', required: ['event','call_id'], properties: {
      event: { const: event }, call_id: string, agent_id: nullable(string), direction: nullable(string),
      from: nullable(string), to: nullable(string), status: nullable(string), started_at: nullable(string),
      ended_at: nullable(string), duration_seconds: { type: ['number','null'] }
    }, additionalProperties: true, description: 'Flat call payload. Mid-call fields may be null. The engine knows recovery is durable when Redis acknowledges the event. A process failure before the first successful Redis write can lose the event. Pending journal entries expire 7 days after the first successful Redis write. Retries do not reset that clock. Queued deliveries follow the queue retry policy. Transport redelivery can repeat an event. Deduplicate by event and call_id. After a call deletion is confirmed, its waiting monitor events are not sent. An event that was already being sent at that moment may still arrive.' };
    spec.webhooks[event] = { post: { summary: description, security: [], parameters: booking.parameters,
      requestBody: { required: true, content: { 'application/json': { schema: payload } } },
      responses: { '200': { description: 'Receiver durably accepted the signed delivery.' } } } };
  }
}
