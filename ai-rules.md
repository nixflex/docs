# Nixflex rules for AI

Last reviewed 11 December 2026. Refresh from https://docs.nixflex.com/ai-rules.md. Add to project instructions or attach to your chat.

Agents are unlimited. There is no fee per agent. Customers pay only for usage (minutes and texts).

<a id="account-access"></a>

## Accounts, API keys and environments

**FIXED** Raw HTTP base URL: `https://api.nixflex.com/v1`. Node and Python SDK base URL: `https://api.nixflex.com`. The SDK adds `/v1`. Keep the credential on your server.

**NOT OFFERED** There is one public API: `https://api.nixflex.com/v1`. There is no sandbox. Test with your own number on production. Use local fixtures when no real call or text is needed. Real calls and texts can be billed.

**YOU CAN CHANGE** Rotate the credential and update its callers together.

In Help, New request covers a capacity review, complaint or problem, abuse report or other issue. Follow Your open chats. Owners and Admins see organisation tickets, Members their own while authorised. Close chat removes it from the open list. A staff-closed chat can surface until its final reply is read. `POST /v1/support/tickets/chat-summary` is a read. watch_ticket checks a displayed ticket outside the current page.

Use /v1/support/tickets. A personal session sends X-Nixflex-Expected-Account with the original workspace’s public key_id for list, detail, chat-summary, writes and receipt lookup. Organisation keys select their own account. On 409 account_changed, discard the stale draft and refresh Help in the intended workspace.

Create, reply and solve each need an Idempotency-Key. Reply uses X-Expected-Revision. Solve sends version in JSON. Lost response? The original person can `GET /v1/support/tickets/requests/{request_key}` with the original account header. A 200 returns the current ticket and original receipt. 404 means missing or inaccessible. Never resend in a different workspace. Organisation keys can replay only the identical write with its key, body and revision.

**SCOPE · account** A platform uses one Nixflex account for all its businesses, with one agent per business or a shared agent. Separate accounts only when businesses sign up themselves. No platform account-creation loop. Sub-accounts are not offered. Authorise each tenant on your server.

The default allowance is 300 requests per minute. Read the effective limit the API returns.

<a id="organisations"></a>

## Organisations and team roles

**FIXED** Owner manages keys, transfer and closure. Admin can manage ordinary resources, billing and Activity. Member can read ordinary resources.

**NOT OFFERED** An Admin cannot manage another Admin or take ownership by editing a role. Use the Owner’s personal session and the ownership transfer workflow.

**YOU CAN CHANGE** Invite a colleague with a permitted role. The recipient claims the invitation.

**SCOPE · organisation** Invite people to share the same business resources and review team activity under that organisation.

<a id="agents-voices"></a>

## Agent settings, languages and voices

**FIXED** For a different inbound opening per number, use Dynamic greeting with the opening in that number’s custom_prompt. Fixed welcome_message text, spoken language, pickup delay and general call timezone are shared agent settings. Use separate agents when those must differ. A booking timezone changes calendar times only.

**NOT OFFERED** A line cannot replace a fixed greeting or the agent time zone. Four phone actions have independent line overrides. Use its Dynamic greeting instead.

**YOU CAN CHANGE** Choose a catalogue voice, eligible route, speech terms and extraction fields. With settings on, `PUT /v1/agents/{id}` accepts {if_revision, if_voice?, changes}. Unknown guarded fields fail. On 409 settings_revision_conflict or agent_voice_conflict, reread and merge. Disabled returns 400 empty_agent_update, older engines invalid_agent_field. call_flag_rules[].paused_by_card:true requires paused:true.

**SCOPE · number** A complete primary and backup pair on a number overrides the whole agent pair. Set voice_pair_inherit to use the agent pair. Legacy voice_id can clear its key. Partial pairs may be unavailable. Avoid alias precedence.

A changed manual list accepts up to 20 keyterms. Existing over-limit text can stay on an unrelated edit.

<a id="phone-numbers"></a>

## Phone numbers and bringing your own number

**FIXED** A number belongs to an account and agent. On a shared agent always pass that customer’s eligible from_number.

**NOT OFFERED** A number cannot change fixed agent settings. Use its Dynamic greeting and custom_prompt for the opening.

**YOU CAN CHANGE** Use `POST /v1/phone-numbers` on your server with the customer’s own `phone_number` and an active, owned `agent_id`. Send one complete pair. Twilio needs `twilio_sid` and `twilio_token`. Telnyx needs `telnyx_api_key` and `telnyx_connection_id` with optional `telnyx_public_key`. Keep secrets out of browsers and AI prompts. `custom_prompt` is optional. Number format alone does not confirm carrier coverage; check the number’s voice and SMS capabilities.

PATCH fields below. Clearing depends on the field. Null record_call or require_booking_confirmation inherits. `calcom_timezone_override`, `custom_prompt`, `voice_id`, `sms_reply_enabled`, `sms_prompt`, `web_prompt`, `speaking_rate`, `dtmf_enabled`, `require_booking_confirmation`, `record_call`, `recording_source`, `voicemail_leave_enabled`, `voicemail_message`, `transfer_policy`, `phone_menu_policy`, `incall_sms_policy`, `call_screening`.

Set the complete number pair, or set voice_pair_inherit for the agent pair. `voice_key`, `voice_route_key`, `backup_voice_key`, `backup_voice_route_key`.

**SCOPE · number** Import an owned carrier number, assign an agent, edit its channels or remove its Nixflex connection.

Number text limits in UTF-16 code units. `custom_prompt` 8,000 · `sms_prompt` 20,000 · `web_prompt` 16,000 · `voicemail_message` 2,000.

On import and PATCH, custom_prompt accepts up to 8,000 characters; a 12,000-character profile fails with 400 custom_prompt_too_long. Keep it short and put extra facts in agent knowledge, or a separate agent if private to one business.

<a id="inbound-calls"></a>

## Inbound phone calls and greetings

**FIXED** Shared call mechanics and action permissions still apply when a number supplies business instructions.

**NOT OFFERED** A number’s Dynamic greeting is generated and may include a known caller’s name. For a verbatim greeting use the agent’s fixed welcome_message.

**YOU CAN CHANGE** Keep Dynamic greeting on (the default) and put each business’s opening line in its number’s custom_prompt, for example “Start every call with: Thank you for calling Oak and Stone”.

**SCOPE · number** Put common rules in the agent system_prompt and business details in the dialled number’s custom_prompt. The number profile wins on conflicting business details but cannot grant new permissions.

Inbound action forms depend on the agent’s enabled capabilities; outbound menu controls do not apply. `[SEND_SMS: id]`, `[TRANSFER: id]`, `[WAIT]`, `[END_CALL]`.

<a id="outbound-calls"></a>

## Single outbound calls and request receipts

**FIXED** Pass the customer’s verified from_number. With require_from_number_for_shared_agent off (default), omission selects the oldest eligible number by created_at then id; a disabled number is not eligible. With it on, two or more settled attachments, even disabled ones, require an explicit sender (400 from_number_required). A sole eligible number works; none gives 400 agent_missing_phone_number. Pending imports do not count.

**NOT OFFERED** Outbound developer instructions do not inherit the agent’s inbound system_prompt or the number’s custom_prompt. Include the business and purpose in prompt or the recipient’s prompt_override. Fixed call rules and enabled knowledge and tools can still apply.

**YOU CAN CHANGE** Send agent_id, from_number, to_number and a meaningful prompt. Choose dynamic_vars for this call.

Read `GET /v1/organisation/outbound-settings`. Where available, the Owner or organisation API key can PATCH the same path with require_from_number_for_shared_agent. Campaigns need a reviewed sender. If it changes, choose and confirm again.

**SCOPE · call** Keep an outbound request’s ID across an uncertain response and check its receipt status before dialling again.

Blank purposes are rejected. With prompt_validation=strict, a nonblank purpose under 10 trimmed characters gets 400 prompt_too_short before dialling. Otherwise the call apologises and ends.

Create the call, then look up its durable request status when an ID is returned. `POST /v1/calls/outbound`, `GET /v1/calls/outbound/requests/{request_id}`.

from_number_not_found means the supplied sender is ineligible. Check account ownership, assignment and the number’s outbound controls.

<a id="outbound-actions-variables"></a>

## Action tags and outbound variables

**MUST** Replace legacy `[TRANSFER: phone_number]` and `[SEND_SMS: message]` with saved destination and text IDs. Check `incall_sms_enabled` and the line policy.
Use `[WAIT]` for pauses and `[END_CALL]` for goodbyes. Outbound-only menus take one offered key per step, replacing legacy `[PRESS: digits]`. For other actions, use a custom function. `[SEND_SMS: id]`, `[TRANSFER: id]`, `[WAIT]`, `[END_CALL]`, `[IVR]`, `[PRESS: digit]`, `[IVR_END]`.

The engine fills these double-brace variables after merging recipient data, so its values win. `caller_phone`, `business_phone`, `current_date`, `current_time`, `tomorrow_date`, `call_id`, `agent_id`, `call_direction`, `current_iso_date`, `current_iso_time`, `tomorrow_iso_date`, `current_day_of_week`, `current_timezone`, `upcoming_days`.

**NOT OFFERED** You cannot register a new action tag in a prompt. For your own workflow, configure a number-level custom function with defined arguments.

Outbound does not fill caller_history, caller_name or business_name. Supply needed facts in dynamic_vars or recipients[].variables.

**YOU CAN CHANGE** Use case-sensitive ASCII letters, digits and underscores for names such as `{{pickup_time}}`. Send dynamic_vars for one call. Map CSV columns to recipients[].variables for each campaign row. Supply caller_name and business_name when referenced. Post-call SMS uses single braces: `{business_name}` defaults to the agent name or “our business”. Per-call variables override it.

**SCOPE · call** Outbound uses its call purpose for developer instructions. Inbound combines the shared agent instructions with the dialled number’s profile. Engine rules and eligible knowledge can also apply.

Validate every row before sending. The required voice-details flag can be off. Reject absent, null or blank non-system values and malformed names yourself. When on, the engine refuses before dispatch with 409 missing_voice_details (see details.missing) or 409 unsupported_voice_placeholder. Rename a bad key in both template and row. Never rely on a literal placeholder being spoken.

<a id="transfer-voicemail-keypad"></a>

## Transfer, voicemail and phone menus

**FIXED** Only a saved transfer destination can be dialled. The agent time zone controls opening hours.

**NOT OFFERED** An instruction cannot supply an unrestricted transfer destination. Set transfer_policy on the number or inherit it from the agent.

**YOU CAN CHANGE** Set number voicemail controls and the message on an API-imported number. Review the effective settings before a voicemail-enabled call.

**SCOPE · call** Outbound menu navigation can send keypad digits. Caller-entered digits on inbound are a separate input capability.

<a id="campaigns"></a>

## Voice and SMS campaigns

**MUST** Resume covers only unattempted work in the existing running launch, and neither resume nor reuse replays completed work.\
reuse_campaign_id replaces settings and recipients atomically only on an owned, never-launched voice draft or scheduled campaign. A launch claim prevents replacement. SMS creation always generates a fresh ID, even if the request forwards this field. Omit it for SMS.

**NOT OFFERED** A launched or finished campaign cannot run again. For another run create a campaign with a fresh ID, selected recipients and reviewed settings. The dashboard’s Use again button follows the same rule for voice: it edits a never-launched campaign, otherwise it opens a copy with the original settings and recipients for review. SMS campaigns have no Use again button.

There is no scheduled_at promise of dispatch at an exact second. Choose a date and local window, then track actual recipient status.

**YOU CAN CHANGE** Use schedule_type=schedule, scheduled_date (YYYY-MM-DD), timezone, window_days and paired optional window_start_minutes/window_end_minutes. UTC dates, local windows and capacity apply. A failed do_not_contact recipient is final. Never resend.

For `GET /v1/campaigns` or `GET /v1/sms/campaigns` send owned business_number (+ as %2B) or omit for account scope. Restart SMS paging if sender or status changes. Voice include_totals=true covers returned campaigns only (default 50, max 200).

Pickup rate = answered attempts / all attempts, including failed starts. Answered means over five seconds with no detected voicemail. Sum counts before dividing. Zero attempts means no rate. SMS delivery rate = delivered / (delivered + failed).

**SCOPE · campaign** `DELETE /v1/calls/batch/{id}` deletes a voice campaign. Voice and SMS have separate cancel routes. Cancel stops future work. Running attempts may finish.

<a id="contact-controls"></a>

## Contact hours, consent and opt-outs

**FIXED** SMS STOP to 1554 blocks calls and texts from 1554. It adds no block to 140. Existing all-number blocks still apply. A verified later START on that line can lift its keyword block. Check history=resubscriptions, active blocks and consent separately.

**NOT OFFERED** MCP cannot remove blocks. Only a person can remove eligible owner entries via dashboard, API, SDK or CLI. Never bypass STOP.

**YOU CAN CHANGE** Confirm recipient, channel (all, voice, sms) and business_number before writing. Use an owned E.164 sender or all (default). List filters do not carry over.

Keyword STOP works independently. SMS AI objection detection is off by default with no switch for customers. When enabled it blocks calls and texts from that business number and may send one goodbye.

`GET /v1/contact-suppressions` with one business_number filters keyword evidence. Use source=attributed for AI too. Use scope=effective with it for that sender plus global blocks. Rows show business_number scope and opted_out_business_number evidence. Pass next_cursor unchanged as after. Only Owner or account key can correct AI mistakes via `POST /v1/contact-suppressions/ai-corrections` with phone_number, channel=all, review_version and reason. Reload on review_changed. Keyword STOP and other restrictions stay locked. Correction never supplies consent.

**SCOPE · recipient** Check local contact rules before outreach. Report holds and resolve the reason. `needs_timezone`, `timezone_policy_paused`, `contact_policy_paused`, `consent_required`, `consent_withdrawn`, `do_not_contact`, `outside_hours`, `not_due_local`, `policy_migration_required`, `country_policy_review`, `holiday_data_unavailable`, `public_holiday`.

<a id="sms"></a>

## SMS, automatic replies and in-call texting

**FIXED** An API-imported Twilio or Telnyx number sends in-call texts like any other number with incall_sms_enabled, an SMS-capable line, its credential and an approved text. Send to the inbound caller or outbound recipient from that line, never another tenant’s. Respect STOP. Three attempts include bookings.

**NOT OFFERED** SMS does not automatically inherit the inbound phone profile. Put this business’s SMS instructions in its number’s sms_prompt.

**YOU CAN CHANGE** Choose sms_reply_enabled for this number.

**SCOPE · message** A single text, an automatic conversation reply and a call-triggered text are separate sends. A single text appears in that number’s SMS thread and does not pause automatic replies. Keep each message’s sender, receipt and consent together.

sms_outcome_unknown means delivery could not be confirmed. Check the receipt and history before another send.

<a id="website-agent"></a>

## Website chat, voice and installation

**FIXED** Website chat and voice offer eligible custom functions only. Built-in calendar booking and availability are excluded. Phone and eligible SMS can use a configured calendar.

**NOT OFFERED** Install code is dashboard-only for now; the public API does not return ready-to-paste install HTML. Use the Install action for each customer’s number. The settings read includes install_id; an install receipt only shows that a widget was seen.

**YOU CAN CHANGE** Enable website custom functions only if every enabled function on that number is safe for the public. To offer booking, share the booking link or hand off to phone or SMS. Website voice uses one stored switch: `phone_numbers.web_calls_enabled`. Number PATCH (`web_calls_enabled`), web-agent PATCH (`settings.web_calls_enabled`) and web-calls integration PUT (`enabled`) write the same value.

**SCOPE · number** Configure each number’s sms_prompt for SMS and web_prompt for website chat and voice. Neither channel inherits its phone custom_prompt. Both still use the agent knowledge enabled for that channel and their own channel rules.

Read the number’s widget settings and install ID. `GET /v1/agent-web/{number}`.

<a id="inbox-history"></a>

## Inbox, history and tenant-scoped reads

**FIXED** Inbox number discovery is account-wide. Filter threads by channel and number, history by number. `DELETE /v1/calls` purges all calls and related recordings (sms_deleted=0). For one customer verify IDs and use `DELETE /v1/calls/{id}`.

**NOT OFFERED** A business_number filter on campaign and opt-out reads does not establish tenant identity. Authorise the tenant and its number on your server.

**YOU CAN CHANGE** History filters include direction, source, outcome and period. `GET /v1/calls/flags` repeats call_id (max 50). Only `POST /v1/calls/flags/seen` marks the call seen account-wide. `direction` `all`, `inbound`, `outbound`, `web` · `source` `all`, `campaign`, `web`, `test`, `other` · `outcome` `all`, `successful`, `unsuccessful`, `unknown`, `failed` · `period` `all`, `today`, `week`, `month`.

**SCOPE · account** Use the history cursor with limit alone. Flag pages use offset.

<a id="knowledge"></a>

## Knowledge bases

**FIXED** One live knowledge base belongs to an agent. Its attached numbers use that base on enabled channels. Only the active revision and eligible, unsuppressed pieces enter live retrieval.

A small eligible base is supplied whole. Larger bases use question matches. Seeing every small-base piece does not mean one answers the question. Use the configured not-found response for missing information.

**NOT OFFERED** Knowledge and its enabled channels belong to the agent. Retired per-number knowledge operations return 410 number_knowledge_removed. Use separate agents when a number needs different knowledge or none.

Knowledge Test accepts knowledge mode. It does not simulate the number’s whole call prompt or take a call purpose. Use it for source-backed answers and a real test call for the full call instructions.

**YOU CAN CHANGE** Use pasted text, PDF, DOCX or plain UTF-8 text, or discover a website and import selected pages. API submissions can request review.

Choose enabled channels; the initial default is inbound only. `inbound`, `outbound`, `web_voice`, `web_chat`, `sms`.

Choose a supported match setting. Set not_found to nonblank wording within the character limit. `match` `Strict`, `Normal` · `defaultMatch` Strict · `notFoundMaxChars` 500.

**SCOPE · agent** Review knowledge drafts and publish approved material. Limits per base: `sources` 50 · `kbTokens` 100,000 · `topics` 1,000.

The limit is 20 nondeleted knowledge bases per account. Agent count is independent.

<a id="caller-context"></a>

## Caller records and memory

**FIXED** A caller record is keyed by business number and caller number. Authorise both.

**NOT OFFERED** History fields are engine-managed. Store supported caller attributes in Nixflex and app-only fields locally.

**YOU CAN CHANGE** Import or update caller data under the tenant’s verified business number.

**SCOPE · recipient** Use caller context for known callers on eligible inbound paths. Outbound names still need explicit variables.

<a id="bookings-calendars"></a>

## Bookings and calendars

**FIXED** For new Google Calendar or Cal.com voice bookings, collect spelled name and email separately. Finish the combined read-back and get a later clear yes before the write, even with require_booking_confirmation=false. To reschedule or cancel an existing Cal.com appointment that changed across lookups, read back the current target in full and get a fresh yes. Google Calendar skips this; its moves and cancels follow require_booking_confirmation. Confirm success only after the calendar write succeeds. SMS uses its own flow.

**NOT OFFERED** The booking zone cannot change general call time. Set calcom_timezone_override on the number to an IANA zone, or null to inherit. Cal.com uses number → agent → saved connection → Europe/London. With a booking context, read effective_calcom_timezone and effective_calcom_timezone_source. Google Calendar keeps its own number-calendar setting.

**YOU CAN CHANGE** These Google Calendar settings configure that number’s booking calendar. `timezone`, `hours`, `slot_minutes`, `calendar_id`, `send_invites`.

**SCOPE · number** For an owned number assigned to an agent, send only return_url to start Google Calendar consent. Open the returned url for the calendar owner. A competing calendar is refused. Then read the number’s status to confirm connection.

<a id="integrations"></a>

## Automation, CRM and notifications

**FIXED** Scope each connection to its business number, including Slack.

**NOT OFFERED** The Slack settings read cannot recover a saved incoming webhook URL. Read webhook_url_set to check configuration. Enter the replacement secret on your server to rotate it.

**YOU CAN CHANGE** Verify the business number, endpoint and settings before changing an integration.

**SCOPE · number** Use that number’s integration for Slack, GoHighLevel, Zapier or Make.

<a id="custom-functions"></a>

## Custom functions and visitor access

**FIXED** With website functions enabled, eligible enabled functions on that number can be offered to visitors. A visitor ID groups a conversation; it cannot authorise access to your customer records.

**NOT OFFERED** Putting a new action tag like [BOOK_NOW] in a prompt does not create a function. Configure a number-scoped function with its argument schema, or use a supported phone booking integration.

**YOU CAN CHANGE** Choose a supported name, HTTPS destination and HTTP method. Keep credentials in trusted configuration; return only the fields the agent needs.

**SCOPE · operation** A configured function can call your service with validated arguments. Make each public function safe for its audience.

On duplicate_function choose a unique name or update the intended existing function by ID.

<a id="webhooks"></a>

## Webhook verification and tenant routing

**MUST** With organisations enabled, each organisation has one signing secret. Send the human Owner to the dashboard. Never ask for it in chat or expose it to AI tools.\
An authorised server can use an Owner session or the organisation API credential. Admin and Member sessions cannot retrieve it. Store it on the receiving server. Without organisations, the signing secret is only the owning credential’s `KEY_SECRET` part. In either mode pass it as `keySecret` to the Node verifier.

**NOT OFFERED** call.bookings has no account field or per-number secret. After signature verification, look up number in your own tenant table. It is the business to number inbound and from number outbound.

**YOU CAN CHANGE** Per-number destinations and agent or number pre-call settings are separate from signing secrets. Opt into call.flagged per agent. Verify saved IDs and labels, then fetch the call with the same account. call.listening_started marks first confirmed audio playback. call.taken_over marks first commit. Each is queued once per call per URL. The engine knows recovery is durable when Redis acknowledges the event. A process failure before the first successful Redis write can lose the event. Pending journal entries expire 7 days after the first successful Redis write. Retries do not reset that clock. Queued deliveries follow the queue retry policy. Transport redelivery can repeat an event. Deduplicate by event and call ID. After a call deletion is confirmed, its waiting monitor events are not sent. An event that was already being sent at that moment may still arrive.

**SCOPE · operation** Verify X-Nixflex-Signature (`t=<timestamp>,v1=<hex>`) with HMAC-SHA256 over timestamp + "." + the original raw request body. Compare the digest in constant time and enforce a freshness policy before trusting the payload.

These are the top-level call.bookings keys. Use call_id to correlate processing and design for redelivery. `event`, `call_id`, `agent_id`, `from`, `to`, `number`, `ended_at`, `timeline`, `final`.

With organisations enabled, this read is server-only; the SDKs, CLI and MCP server omit it. `GET /v1/organisation/signing-secret`.

<a id="recordings-retention"></a>

## Recordings, retention and deletion

**FIXED** `DELETE /v1/calls` covers all the account’s calls and related recordings, takes no number or campaign filter and reports sms_deleted=0.

**NOT OFFERED** There is no bulk erase for just one customer’s number in a shared account. Verify each tenant-owned call ID, then delete it singly.

**YOU CAN CHANGE** Agents inherit account retention until changed. Use the export’s archive_id only for archived caller deletion.

**SCOPE · call** Follow expires_at. Distinguish pending, carrier_unconfirmed, expired, unavailable and customer storage.

<a id="billing-usage"></a>

## Agent pricing and usage

**FIXED** Agents are unlimited. There is no fee per agent. Customers pay only for usage (minutes and texts). Many customers can use one shared agent, each with its own number and number prompt. Use separate agents only for different knowledge or agent settings. List page size, knowledge-base quotas and simultaneous-call limits do not cap agent count.

**NOT OFFERED** A separate agent does not get its own capacity budget. Pace each business within the account-wide call budget.

**YOU CAN CHANGE** Save the customer and verified business number with each request.

**SCOPE · agent** Group numbers by the knowledge and agent settings their customers need. Attribute each customer’s usage to its verified business number.

<a id="limits-errors"></a>

## Limits, errors and safe retries

**FIXED** Inbound and outbound share the account/API-key concurrency budget. Read max_concurrent for the effective limit.

**NOT OFFERED** No per-number concurrency reservation exists. Queue or pace each business within the shared budget.

**YOU CAN CHANGE** Pace submissions. Accepted work may wait for capacity.

**SCOPE · operation** Check the code and details to distinguish refusal, acceptance and unknown outcome before retrying.

The default is 10 simultaneous calls when the account has no positive override.

<a id="testing-live-status"></a>

## Testing and live status

**FIXED** The phone tester places a real call to the selected number.

**NOT OFFERED** The public API has no simulated phone network. Test request construction with fixtures.

**YOU CAN CHANGE** Keep the API key on your server. Issue a single-use pass per call and reconnect. Its 60 seconds is a deadline to join. A connected listener stays while permission holds. The access check runs about every 2 seconds. Audio stops as soon as the check detects lost access. Both modes need the number listening switch. Human takeover cannot be handed back to the AI.

**SCOPE · call** An authorised monitor connection shows live media. Check the final call record for its outcome. The live list counts only audio listeners in the listeners field (0 to 10).

A lost monitor connection does not mean the call ended; recheck live status. A call takes 10 audio listeners and 100 in total with text. On HTTP 409 or socket audio_seats_full, issue a fresh text pass.
