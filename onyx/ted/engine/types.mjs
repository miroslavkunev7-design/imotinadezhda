// Only types: one @typedef per collection of design/DATA-MODEL.md, with the same field names. No code.
// Times are ISO-8601 UTC strings. `Page` always means the document; a list result is `ResultPage<T>`.

// ---------- Shared small types ----------

/** @typedef {'internal'|'read'|'write'|'send'|'spend'|'delete'} ActionClass   order of strictness, as written */
/** @typedef {{untrusted:boolean, private:boolean}} Taint   untrusted = content written by an outsider entered the context; private = the owner's private data entered it */
/** @typedef {'allow'|'ask'|'handoff'|'deny'} Decision */
/** @typedef {'low'|'medium'|'high'|'xhigh'|'max'} Effort */
/** @typedef {'web'|'push'|'email'|'telegram'|'viber'|'sms'|'slack'|'teams'|'phone'} ChannelKind */
/** @typedef {{status:'работи'|'нужен е ключ'|'симулация'|'изключено', name:string, kind:string, detail?:string, env?:string[], domain?:string}} AdapterStatus   domain: email only, what stands after the @ of a new address */
/** @template T @typedef {{items:T[], next_cursor:string|null}} ResultPage */

// ---------- 1. Identity and control ----------

/** The owner. `id` is the user id; there is no `user_id`.
 * @typedef {Object} Profile
 * @property {string} id
 * @property {string|null} email
 * @property {string} display_name
 * @property {string} locale              default 'bg'
 * @property {string} timezone            IANA name, default 'Europe/Sofia'
 * @property {Object<string, {visible:boolean, conversation_id?:string, at:string}>|null} presence   screens signed in with Supabase before those sessions had a token row; never leaves the server
 * @property {object|null} second_step   the second step of signing in (second-step.mjs); never leaves the server
 * @property {string|null} sessions_ended_at   when the owner last left all browsers; a Supabase session that began earlier and has no row is refused. Never leaves the server
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Agent
 * @property {string} id
 * @property {string} user_id
 * @property {string} name                default 'Тед', 1–40 chars
 * @property {string} handle              [a-z0-9-]{3,40}
 * @property {{kind:'ice'|'char'|'pet'|'ring', ice?:string, shape?:string, eyes?:string, glasses?:string, acc?:string, petId?:string, pet?:{rows:string, pal:{a:string, b:string, c:string, p:string}}}} look
 * @property {'ice'|'sky'|'azure'|'blue'|'violet'|'pink'|'coral'|'orange'|'green'} color
 * @property {string} custom_instructions   max 8000 chars
 * @property {string|null} custom_instructions_prev
 * @property {'ask_me'|'review_for_me'} approval_mode
 * @property {'setup'|'active'|'paused'} state
 * @property {'owner'|'safety'|null} state_reason
 * @property {string} state_changed_at
 * @property {string|null} first_responsibility
 * @property {string|null} setup_done_at
 * @property {string|null} main_conversation_id
 * @property {string|null} selected_computer_id
 * @property {string} created_at
 * @property {string} updated_at
 */

/** One row per user; the primary key is `user_id`. null in retention = keep until deleted.
 * @typedef {Object} Settings
 * @property {string} user_id
 * @property {{routes:{decision:string[], result:string[], update:string[], reminder:string[], risk:string[], system:string[]}, quiet_hours:{enabled:boolean, from:string, to:string}, on_complete:boolean, on_question:boolean, on_approval:boolean, digest:'off'|'daily'}} notifications
 * @property {{conversations_days:number|null, activity_days:number, events_days:number, transient_events_minutes:number, meeting_audio_hours:number, meeting_transcript_days:number|null, files_days:number|null, cloud_snapshot_days:number, deleted_grace_days:number}} retention
 * @property {{runs_per_day:number, model_tokens_per_day:number, max_iterations_per_run:number, tool_calls_per_run:number, max_parallel_agents:number, cloud_minutes_per_day:number, emails_per_day:number, messages_per_day:number, max_denials_per_run:number, web_searches_per_day:number, chat_reserve_tokens:number}} limits
 * @property {{proactive:boolean, proactive_interval_minutes:number, meetings:boolean, meeting_sounds:boolean, meeting_reminders:boolean, meeting_reminder_minutes:number, meeting_autostart:boolean, web_search:boolean, voice:boolean, open_in_chat:boolean}} features
 * @property {{effort_chat:Effort, effort_task:Effort, effort_proactive:Effort}} model
 * @property {{browser:boolean, network:boolean, computer_use:boolean, password_manager:boolean, site_access:'ask'|'auto'|'always'}} cloud
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} AuthToken
 * @property {string} id
 * @property {string} user_id
 * @property {'session'|'device'|'api'|'signin'|'embed'|'notice'|'supabase'} kind   'notice' = the buttons of one notification on one browser; 'supabase' = a session of Supabase Auth
 * @property {string} token_hash          hex SHA-256; the token itself is never stored. 'supabase': of the name of the session
 * @property {string} label
 * @property {string|null} client          browser and system of a session, in rough words
 * @property {string[]} scopes
 * @property {string|null} used_at        set once for 'signin' and 'notice'
 * @property {{visible:boolean, conversation_id?:string, at:string}|null} presence
 * @property {string|null} computer_id
 * @property {string|null} expires_at
 * @property {string|null} last_used_at
 * @property {string|null} revoked_at
 * @property {string} created_at
 * @property {string} updated_at
 */

// ---------- 2. Conversations and agent runs ----------

/** @typedef {Object} Conversation
 * @property {string} id
 * @property {string} user_id
 * @property {'main'|'chat'|'task'|'channel'|'meeting'|'page'|'proactive'} kind
 * @property {string} title
 * @property {string|null} channel_id
 * @property {string|null} channel_thread
 * @property {string|null} task_id
 * @property {string|null} meeting_id
 * @property {string|null} page_id
 * @property {string|null} summary        everything before context_from_seq
 * @property {number} context_from_seq
 * @property {string|null} last_context_hash
 * @property {string|null} prefix_hash
 * @property {number} thinking_valid_from_seq
 * @property {Taint} taint
 * @property {number} last_seq
 * @property {string|null} last_message_at
 * @property {string|null} active_run_id
 * @property {boolean} archived
 * @property {boolean} pinned
 * @property {boolean} temporary
 * @property {boolean} read_only          kept after a reset or a deletion: it is only read, nobody writes in it any more
 * @property {string} created_at
 * @property {string} updated_at
 */

/** Our own content block inside `Message.content`. @typedef {{type:'kapka_file', file_id:string, name:string, mime:string}} KapkaFileBlock */

/** @typedef {Object} Message
 * @property {string} id
 * @property {string} user_id
 * @property {string} conversation_id
 * @property {number|null} seq            null only while status is 'queued'
 * @property {'user'|'assistant'|'system'} role
 * @property {'owner'|'agent'|'context'|'tool_results'|'note'|'channel_in'|'other_person'} origin
 * @property {Array<object|KapkaFileBlock>} content   blocks in model format
 * @property {string} text                plain text for display and search
 * @property {boolean} hidden
 * @property {boolean} display_only       shown to the owner, never sent to the model
 * @property {string|null} run_id
 * @property {'web'|'voice'|'email'|'telegram'|'viber'|'sms'|'slack'|'teams'|'phone'|'system'} via
 * @property {'queued'|'streaming'|'complete'|'stopped'|'truncated'|'refused'|'error'} status
 * @property {Array<{title:string, url:string}>} sources
 * @property {string[]} file_ids
 * @property {{value:'up'|'down', note?:string, at:string}|null} feedback
 * @property {string|null} model          'demo' for the demo model
 * @property {{input_tokens:number, output_tokens:number, cache_read_input_tokens:number, cache_creation_input_tokens:number}|null} usage
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Run
 * @property {string} id
 * @property {string} user_id
 * @property {'chat'|'task'|'schedule'|'followup'|'proactive'|'channel'|'meeting'|'page'} kind
 * @property {'queued'|'running'|'waiting_approval'|'waiting_owner'|'waiting_signin'|'waiting_children'|'sleeping'|'paused'|'done'|'failed'|'stopped'} status
 * @property {string} conversation_id
 * @property {string|null} task_id
 * @property {string|null} schedule_id
 * @property {{type:'owner_message'|'task_start'|'schedule'|'followup'|'proactive'|'channel_message'|'approval'|'child_done'|'page_comment'|'meeting', ref:string|null}} trigger
 * @property {object|null} input          text and file ids of a run that waits for its conversation
 * @property {string|null} occurrence_key   `sched:<id>:<at>` / `fup:<id>`
 * @property {boolean} read_only
 * @property {boolean} web_search
 * @property {string|null} skill
 * @property {Taint} taint
 * @property {Effort} effort
 * @property {number} iterations
 * @property {number} pause_resumes
 * @property {number} denials
 * @property {{assistant_message_id:string, calls:import('./agent/loop.mjs').PendingCall[]}|null} pending
 * @property {string|null} lock_owner
 * @property {string|null} lock_until
 * @property {number} model_retries
 * @property {number} recoveries
 * @property {string|null} container_id
 * @property {{input_tokens:number, output_tokens:number, cache_read_input_tokens:number, cache_creation_input_tokens:number, model_calls:number, tool_calls:number}} usage
 * @property {{code:string, message:string}|null} error
 * @property {boolean} stop_requested
 * @property {'owner'|'system'|null} stop_reason
 * @property {string|null} wake_at
 * @property {string|null} started_at
 * @property {string|null} finished_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Job
 * @property {string} id
 * @property {string} user_id
 * @property {'run_step'|'approval_execute'|'reconcile'|'schedule_fire'|'followup_fire'|'proactive_check'|'inbound_message'|'notify_deliver'|'notify_digest'|'calendar_tick'|'meeting_finalize'|'computer_maintain'|'retention_sweep'|'memory_digest'|'alarm_ring'} kind
 * @property {string|null} ref_id
 * @property {object} payload
 * @property {'queued'|'leased'|'done'|'failed'} status
 * @property {string} run_at
 * @property {number} attempts
 * @property {number} max_attempts
 * @property {string|null} leased_by
 * @property {string|null} lease_until
 * @property {string|null} dedupe_key
 * @property {string|null} last_error
 * @property {string} created_at
 * @property {string} updated_at
 */

/** A row of the `events` collection. What the store returns to callers is `KapkaEvent` (events.mjs), where `at` is this `created_at`.
 * @typedef {Object} EventRow
 * @property {number} seq
 * @property {string} user_id
 * @property {import('./events.mjs').EventName} type
 * @property {object} data
 * @property {boolean} transient
 * @property {string} created_at
 */

// ---------- 3. Work: tasks, schedules, follow-ups, memory ----------

/** @typedef {Object} Task
 * @property {string} id
 * @property {string} user_id
 * @property {'responsibility'|'task'|'agent'} kind
 * @property {string} title
 * @property {{goal:string, sources:string[], done_when:string, constraints:string, autonomy:'plan'|'draft'|'act', notify_when:string, stop_when:string, check_every_hours?:number}} brief
 * @property {'draft'|'queued'|'running'|'waiting_owner'|'waiting_approval'|'sleeping'|'paused'|'done'|'failed'|'stopped'} status
 * @property {string|null} parent_id
 * @property {string|null} parent_run_id
 * @property {string} root_id             = id for top-level
 * @property {'owner'|'agent_pause'|null} paused_by
 * @property {number} fail_count
 * @property {Taint} taint
 * @property {string} conversation_id
 * @property {'owner'|'agent'|'schedule'} created_by
 * @property {string|null} schedule_id
 * @property {'none'|'cloud'|'local'} run_on
 * @property {string|null} computer_id
 * @property {number} priority
 * @property {{summary:string, steps:Array<{at:string, text:string}>, percent:number|null}} progress   steps capped at 200
 * @property {{summary:string, file_ids:string[], page_ids:string[], links:Array<{title:string, url:string}>}|null} result
 * @property {string|null} blocked_reason
 * @property {boolean} needs_owner
 * @property {string|null} last_run_id
 * @property {string|null} due_at
 * @property {string|null} started_at
 * @property {string|null} finished_at
 * @property {boolean} archived
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Schedule
 * @property {string} id
 * @property {string} user_id
 * @property {string} title
 * @property {string} instructions
 * @property {{kind:'time', rrule:string, dtstart:string, timezone:string}|{kind:'once', at:string, timezone:string}|{kind:'event', any:import('./scheduler.mjs').EventSource[]}} trigger   dtstart is local 'YYYY-MM-DDTHH:mm'; `at` is ISO UTC; 1–5 event sources
 * @property {{to:'main'|'conversation'|'new_task', conversation_id?:string, notify:'always'|'on_change'|'on_risk'|'never'}} deliver
 * @property {'active'|'paused'|'ended'} status
 * @property {'run_once'|'skip'|'run_all'} missed_policy
 * @property {number} grace_minutes
 * @property {string|null} next_run_at
 * @property {string|null} last_run_at
 * @property {'done'|'failed'|'skipped'|'missed'|null} last_run_status
 * @property {number} run_count
 * @property {number|null} max_runs
 * @property {string|null} ends_at
 * @property {{watch?:Record<string, {hash:string, at:string}>, cursor?:Record<string, string>, pending_events?:Array<{at:string, summary:string, ref:string}>, seen_refs?:string[]}} state   watch by url, cursor by connection id, seen_refs = last 200
 * @property {string|null} page_id
 * @property {string|null} keep           what must stay untouched in an auto-refreshed page
 * @property {Taint} taint
 * @property {string|null} task_id
 * @property {string|null} skill
 * @property {Effort|null} effort
 * @property {'owner'|'agent'} created_by
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Followup
 * @property {string} id
 * @property {string} user_id
 * @property {string|null} task_id
 * @property {string} conversation_id
 * @property {string|null} run_id
 * @property {string} note
 * @property {string} due_at
 * @property {'pending'|'fired'|'done'|'cancelled'} status
 * @property {'self'|'owner'|'waiting_reply'|'meeting_action'|'retry'|'run_cap'} reason
 * @property {boolean} read_only
 * @property {Taint} taint
 * @property {'agent'|'owner'} created_by
 * @property {string|null} fired_run_id
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Memory
 * @property {string} id
 * @property {string} user_id
 * @property {'preference'|'fact'|'decision'|'instruction'|'person'|'project'|'note'} kind
 * @property {string} text                1–2000 chars
 * @property {string[]} tags
 * @property {{type:'owner'|'conversation'|'app'|'proactive'|'meeting'|'channel'|'import', ref:string|null, connection_id?:string}} source
 * @property {Taint} taint
 * @property {number} importance          1–5
 * @property {boolean} pinned
 * @property {string} tokens              text prepared for search
 * @property {string|null} last_used_at
 * @property {number} use_count
 * @property {string|null} expires_at
 * @property {'agent'|'owner'} created_by
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Skill
 * @property {string} id
 * @property {string} user_id
 * @property {string} name                slug [a-z0-9-]{3,40}
 * @property {string} title
 * @property {string} description
 * @property {string} when_to_use
 * @property {string} body_md             empty for a built-in override row
 * @property {boolean} enabled
 * @property {boolean} builtin
 * @property {string} created_at
 * @property {string} updated_at
 */

// ---------- 4. Safety: rules, approvals, activity, suggestions ----------

/** @typedef {Object} Rule
 * @property {string} id
 * @property {string} user_id
 * @property {string} title
 * @property {'allow'|'ask'|'handoff'|'deny'|'when_asked'} effect
 * @property {{tools?:string[], classes?:ActionClass[], apps?:string[], app_tools?:string[], targets?:string[], target_match?:'exact'|'glob', run_kinds?:string[], task_ids?:string[], schedule_ids?:string[], content_has?:string[], content_lacks?:string[]}} match   a missing key = any
 * @property {number} priority
 * @property {boolean} enabled
 * @property {'owner'|'approval'|'default'} source
 * @property {string|null} note
 * @property {string|null} expires_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** What the approval card shows. The other fields depend on `kind` (TOOLS.md, "Approval card previews").
 * @typedef {{kind:'email'|'message'|'command'|'file'|'event'|'page_share'|'page_write'|'web_action'|'question'|'app'|'instructions', [field:string]:unknown}} ApprovalPreview */

/** @typedef {Object} Approval
 * @property {string} id
 * @property {string} user_id
 * @property {string} run_id
 * @property {string|null} task_id
 * @property {string} conversation_id
 * @property {string} tool
 * @property {string} tool_use_id
 * @property {ActionClass} action_class
 * @property {string|null} app
 * @property {string[]} targets
 * @property {object} input               redacted
 * @property {string} input_enc           the exact input, encrypted; erased after the decision
 * @property {string} input_hash          hashCanonical({input, bind})
 * @property {Array<'once'|'task'|'always'>} scopes
 * @property {string} summary
 * @property {ApprovalPreview|null} preview
 * @property {string} reason              `rule:<id>` or `builtin:<name>`
 * @property {{outcome:'approve'|'ask_owner'|'block', reason:string}|null} reviewer
 * @property {'approve'|'handoff'|'question'} kind
 * @property {'pending'|'approved'|'denied'|'handed_off'|'answered'|'expired'|'cancelled'} status
 * @property {{option_index?:number, text?:string}|null} answer
 * @property {boolean} detached
 * @property {string|null} consumed_at
 * @property {'once'|'task'|'always'|null} decision_scope
 * @property {ChannelKind|'system'|null} decided_via   'system' = the automatic reviewer
 * @property {string|null} decided_at
 * @property {string} expires_at
 * @property {string|null} created_rule_id
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} ActivityEntry
 * @property {string} id
 * @property {string} user_id
 * @property {string} at
 * @property {'tool_call'|'rule_decision'|'approval'|'message_out'|'message_in'|'run'|'task'|'schedule'|'control'|'signin'|'data'|'error'} type
 * @property {'agent'|'owner'|'system'|'other'} actor
 * @property {string|null} tool
 * @property {ActionClass|null} action_class
 * @property {string|null} app
 * @property {string[]} targets
 * @property {string} summary
 * @property {object|null} input          redacted, max 8 KB
 * @property {object|null} result         redacted, max 8 KB
 * @property {Decision|null} decision
 * @property {string|null} rule_id        rule id or `builtin:<name>`
 * @property {string|null} approval_id
 * @property {boolean} ok
 * @property {string|null} error_code
 * @property {number|null} duration_ms
 * @property {string|null} run_id
 * @property {string|null} task_id
 * @property {string|null} conversation_id
 * @property {string} created_at
 */

/** @typedef {Object} Suggestion
 * @property {string} id
 * @property {string} user_id
 * @property {string} title
 * @property {string} body
 * @property {string} why
 * @property {Array<{label:string, ref:string}>} sources
 * @property {{kind:'task'|'schedule'|'message'|'rule'|'memory'|'instructions', payload:object}|null} proposed
 * @property {'new'|'accepted'|'dismissed'|'snoozed'} status
 * @property {string|null} snooze_until
 * @property {string|null} run_id
 * @property {string} dedupe_key
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} SitePermission
 * @property {string} id
 * @property {string} user_id
 * @property {string} origin              'https://example.com'
 * @property {'allow'|'ask'|'block'} effect
 * @property {'owner'|'approval'} source
 * @property {string} created_at
 * @property {string} updated_at
 */

// ---------- 5. Connections and channels ----------

/** @typedef {Object} Connection
 * @property {string} id
 * @property {string} user_id
 * @property {'gmail'|'google_calendar'|'google_drive'|'google_docs'|'google_contacts'|'outlook_mail'|'outlook_calendar'|'onedrive'|'home_assistant'|'onepassword'|'mcp'|'sim_mail'|'sim_calendar'|'sim_drive'|'sim_contacts'|'sim_home'} provider
 * @property {'google'|'microsoft'|'key'|'mcp'|'sim'} kind
 * @property {string} label
 * @property {string|null} account
 * @property {string|null} url
 * @property {'read'|'read_write'} access
 * @property {boolean} enabled
 * @property {'connected'|'needs_auth'|'expired'|'error'|'disabled'} status
 * @property {string[]} scopes
 * @property {Record<string, 'allow'|'ask'|'deny'>} tool_permissions   by tool name
 * @property {Array<{name:string, description:string, input_schema:object, read_only:boolean, hash:string, changed:boolean}>} tools_cache
 * @property {string|null} secret_enc     encrypted {access_token, refresh_token, expires_at} or {bearer}; for home_assistant and onepassword {bearer}
 * @property {string|null} oauth_state    hashed, single use
 * @property {string|null} oauth_enc      encrypted {code_verifier, expires_at}
 * @property {object} external            {client_id, authorization_endpoint, token_endpoint, resource}, or {items} of a simulated app
 * @property {string|null} last_used_at
 * @property {string|null} last_error
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Channel
 * @property {string} id
 * @property {string} user_id
 * @property {ChannelKind} kind
 * @property {'off'|'pending'|'active'|'error'} status
 * @property {string|null} address
 * @property {{reply_to_others:boolean, watched:string[], accept_from_others:boolean, ai_line?:boolean, copy_owner?:boolean, sender_name?:string|null, muted?:boolean}} settings   ai_line, copy_owner: left out = on (email); sender_name: null = the name of Kapka; muted: the owner answered STOP (sms)
 * @property {{code_hash:string, expires_at:string, attempts:number, target:string, pin_hash?:string, pin_fails?:number, pin_until?:string, pin_last?:string}|null} verify   a code that waits; for the phone also the PIN, the wrong ones in a row, until when no call is taken, and the last event that was counted
 * @property {object} external            provider ids (inbox_id, team_id, bot_user_id, service_url, …)
 * @property {string|null} secret_enc
 * @property {string|null} install_state  hashed, single use
 * @property {string|null} last_in_at
 * @property {string|null} last_out_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} ChannelIdentity
 * @property {string} id
 * @property {string} user_id
 * @property {string} channel_id
 * @property {ChannelKind} kind
 * @property {string} external_id
 * @property {string} tenant              Slack team id / Teams tenant id, else ''
 * @property {string|null} display_name
 * @property {'owner'|'allowed'|'blocked'} role
 * @property {string|null} verified_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} ChannelMessage
 * @property {string} id
 * @property {string} user_id
 * @property {string} channel_id
 * @property {'in'|'out'} direction
 * @property {string|null} external_id
 * @property {string|null} idempotency_key
 * @property {string} thread_key
 * @property {string} from_id
 * @property {string[]} to_ids
 * @property {string|null} subject
 * @property {string} text
 * @property {string|null} quoted         always external data
 * @property {string[]} file_ids
 * @property {{sender_verified:'yes'|'no'|'unknown', dmarc?:string, dkim_aligned?:boolean, signature_ok:boolean, cc?:string[], notice?:string, delivery?:{failed?:string[], delivered?:string[], complained?:string[], reason?:string, at:string}}} auth   cc: the copy line of a received letter; notice: the line above a sent one; delivery: what the provider said later
 * @property {'received'|'held'|'processed'|'ignored'|'queued'|'sent'|'delivered'|'failed'|'unknown'} status
 * @property {'not_owner'|'auth_failed'|'channel_off'|null} ignored_reason
 * @property {string|null} processed_at
 * @property {string|null} run_id
 * @property {string|null} task_id
 * @property {string|null} conversation_id
 * @property {string|null} message_id
 * @property {string|null} approval_id
 * @property {string} created_at
 * @property {string} updated_at
 */

// ---------- 6. Content: files, pages, meetings ----------

/** A stored file, not the browser's File. @typedef {Object} File
 * @property {string} id
 * @property {string} user_id
 * @property {string} name
 * @property {string} mime
 * @property {number} size                bytes, max 25 MB
 * @property {string} sha256
 * @property {'local'|'supabase'} storage
 * @property {string} storage_key         always `<user_id>/<id>`
 * @property {boolean} untrusted
 * @property {'upload'|'agent'|'email'|'channel'|'meeting'|'computer'|'export'} origin
 * @property {string|null} conversation_id
 * @property {string|null} task_id
 * @property {string|null} text_extract
 * @property {string|null} deleted_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Page
 * @property {string} id
 * @property {string} user_id
 * @property {string} title
 * @property {string} content_md
 * @property {number} version
 * @property {'page'|'meeting_notes'|'brief'|'report'|'slides'} kind
 * @property {string|null} task_id
 * @property {string|null} meeting_id
 * @property {string|null} schedule_id
 * @property {string|null} trashed_at
 * @property {'owner'|'agent'|'guest'} created_by
 * @property {'owner'|'agent'|'guest'} updated_by   only who wrote last; whether the text can be trusted is said by `untrusted`
 * @property {boolean} untrusted          words from outside are in it (a guest, a meeting, a run that read outside text); only pages.takeAsOwn clears it, for exactly the version the owner has read
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} PageVersion
 * @property {string} id
 * @property {string} user_id
 * @property {string} page_id
 * @property {number} version
 * @property {string} title
 * @property {string} content_md
 * @property {'owner'|'agent'|'guest'} by
 * @property {boolean} untrusted          the mark of the page at this version
 * @property {string} created_at
 */

/** @typedef {Object} PageComment
 * @property {string} id
 * @property {string} user_id
 * @property {string} page_id
 * @property {string|null} parent_id
 * @property {{quote:string, start:number, end:number}|null} anchor
 * @property {'owner'|'agent'|'guest'} author
 * @property {string} author_name
 * @property {string} text
 * @property {boolean} to_agent
 * @property {string|null} run_id
 * @property {string|null} resolved_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} PageShare
 * @property {string} id
 * @property {string} user_id
 * @property {string} page_id
 * @property {string} token_hash          never leaves the server
 * @property {'view'|'comment'|'edit'} access
 * @property {string} label
 * @property {string|null} expires_at
 * @property {string|null} revoked_at
 * @property {string|null} last_opened_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} Meeting
 * @property {string} id
 * @property {string} user_id
 * @property {string} title
 * @property {'listening'|'processing'|'done'|'failed'|'cancelled'} status
 * @property {string} consent_confirmed_at
 * @property {'mic'|'mic_system'|'upload'} source
 * @property {{connection_id:string, event_id:string, starts_at:string, attendees:string[]}|null} calendar_ref
 * @property {string|null} started_at
 * @property {string|null} ended_at
 * @property {string|null} page_id
 * @property {string} conversation_id     private side chat
 * @property {string} notes_conversation_id   hidden conversation of the live-notes runs
 * @property {string|null} summary
 * @property {Array<{text:string, owner:string|null, due:string|null, followup_id?:string, task_id?:string}>} action_items
 * @property {string|null} audio_file_id
 * @property {string|null} audio_delete_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} MeetingSegment
 * @property {string} id
 * @property {string} user_id
 * @property {string} meeting_id
 * @property {number} idx
 * @property {number} t_start_ms
 * @property {number} t_end_ms
 * @property {string|null} speaker
 * @property {string} text
 * @property {string} created_at
 */

// ---------- 7. Computers and website sign-in ----------

/** @typedef {Object} Computer
 * @property {string} id
 * @property {string} user_id
 * @property {'cloud'|'local'} kind
 * @property {string} name
 * @property {'off'|'starting'|'ready'|'busy'|'offline'|'pending_owner'|'revoked'|'error'} status
 * @property {'agent'|'owner'} control    who drives right now
 * @property {'vercel_sandbox'|'sim'|'local_agent'} provider
 * @property {string|null} provider_ref
 * @property {string|null} secret_enc
 * @property {{code_hash:string, expires_at:string, attempts:number}|null} pairing
 * @property {number} config_version
 * @property {string|null} snapshot_ref
 * @property {string|null} snapshot_at
 * @property {string|null} snapshot_expires_at
 * @property {'windows'|'macos'|'linux'|null} os
 * @property {Array<'files'|'commands'|'browser'|'screen'|'input'>} capabilities
 * @property {string[]} allowed_roots
 * @property {string[]} allowed_apps
 * @property {{browser:boolean, network:boolean, computer_use:boolean, prevent_sleep:boolean}} settings
 * @property {{url?:string, title?:string, run_id?:string, task_id?:string}} current
 * @property {string|null} last_screen_file_id
 * @property {string|null} last_seen_at
 * @property {string|null} access_granted_at
 * @property {string|null} access_revoked_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} ComputerCommand
 * @property {string} id
 * @property {string} user_id
 * @property {string} computer_id
 * @property {string|null} run_id
 * @property {string|null} tool_use_id
 * @property {'file_list'|'file_read'|'file_write'|'file_move'|'file_delete'|'run'|'screen'|'input'|'browser_open'|'browser_read'|'browser_click'|'browser_type'|'browser_screenshot'|'browser_inspect'|'browser_clear'|'process'|'app_open'|'skills'} action
 * @property {object} input               shapes in CORE-INTERFACES §25; what the owner typed is only {type, length}
 * @property {'queued'|'sent'|'done'|'failed'|'expired'|'cancelled'} status
 * @property {object|null} result
 * @property {string|null} error
 * @property {'agent'|'owner'} by
 * @property {string} expires_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** A reference only: no field can hold a password.
 * @typedef {Object} SiteLogin
 * @property {string} id
 * @property {string} user_id
 * @property {string} origin
 * @property {string} label
 * @property {string|null} username_hint  masked
 * @property {'owner_typed'|'password_manager'|'takeover'} method
 * @property {string|null} vault_ref
 * @property {string} computer_id
 * @property {boolean} session_active
 * @property {string|null} last_used_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} SigninRequest
 * @property {string} id
 * @property {string} user_id
 * @property {string} run_id
 * @property {string} tool_use_id
 * @property {string} conversation_id
 * @property {string|null} task_id
 * @property {string} computer_id
 * @property {boolean} detached
 * @property {string|null} form_token_hash   never leaves the server
 * @property {string|null} form_expires_at
 * @property {string} origin
 * @property {string} url
 * @property {string} reason
 * @property {'pending'|'filling'|'done'|'skipped'|'cancelled'|'expired'|'failed'} status
 * @property {'owner_typed'|'password_manager'|'takeover'|null} method
 * @property {boolean} needs_code
 * @property {string|null} site_login_id
 * @property {string} expires_at
 * @property {string} created_at
 * @property {string} updated_at
 */

// ---------- 8. Notifications, usage ----------

/** @typedef {Object} Notification
 * @property {string} id
 * @property {string} user_id
 * @property {'decision'|'result'|'update'|'reminder'|'risk'|'system'} kind
 * @property {string} title
 * @property {string} body
 * @property {{panel:string, id?:string}} link
 * @property {'low'|'normal'|'high'} importance
 * @property {string[]} channels_sent
 * @property {{type:string, id:string, join_url?:string|null, starts_at?:string}|null} ref   'alarm' and 'calendar_event' are not rows: the id of the job, and the id in the calendar
 * @property {string|null} dedupe_key
 * @property {string|null} read_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @typedef {Object} PushSubscription
 * @property {string} id
 * @property {string} user_id
 * @property {string} endpoint
 * @property {{p256dh:string, auth:string}} keys
 * @property {string} label
 * @property {string|null} last_ok_at
 * @property {number} failed_count
 * @property {string|null} token_id       the sign-in that allowed it; when that ends, so do the notifications
 * @property {string} created_at
 * @property {string} updated_at
 */

/** One row per user and day; no `id` and no `created_at` in the list of fields.
 * @typedef {Object} UsageDay
 * @property {string} user_id
 * @property {string} day                 'YYYY-MM-DD' in the owner's time zone
 * @property {number} runs
 * @property {number} model_calls
 * @property {number} input_tokens
 * @property {number} output_tokens
 * @property {number} cache_read_tokens
 * @property {number} cache_write_tokens
 * @property {number} tool_calls
 * @property {number} web_searches
 * @property {number} emails_sent
 * @property {number} messages_sent
 * @property {number} cloud_seconds
 * @property {number} stt_seconds
 * @property {string} updated_at
 */

// ---------- What the API may return: the same rows without secrets ----------

/** @typedef {Omit<Connection, 'secret_enc'|'oauth_enc'|'oauth_state'>} ConnectionPublic */
/** @typedef {Omit<Channel, 'secret_enc'|'install_state'|'verify'> & {verify:{expires_at:string, attempts:number, target:string}|null}} ChannelPublic */
/** @typedef {Omit<Computer, 'secret_enc'|'pairing'>} ComputerPublic */
/** @typedef {Omit<Approval, 'input_enc'>} ApprovalPublic */
/** @typedef {Omit<AuthToken, 'token_hash'>} AuthTokenPublic */
/** @typedef {Omit<PageShare, 'token_hash'>} PageSharePublic */
/** @typedef {Omit<SigninRequest, 'form_token_hash'>} SigninRequestPublic */

export {};
