// The names of all live-stream events.

/** Every live-stream event name. The UI, the server and the tests import this list; nothing else spells an event name. */
export const EVENTS = Object.freeze({
  AGENT_STATE: 'agent.state', // {state, state_reason}
  RUN_STARTED: 'run.started', // {run_id, kind, conversation_id, task_id}
  RUN_STATUS: 'run.status', // {run_id, status, iterations, waiting_on?:{type,id}}
  RUN_DONE: 'run.done', // {run_id, status, usage}
  MESSAGE_START: 'message.start', // {conversation_id, message_id, role, via}
  MESSAGE_DELTA: 'message.delta', // transient {conversation_id, message_id, text}
  MESSAGE_BLOCK: 'message.block', // {conversation_id, message_id, block:{type:'tool_use'|'server_tool_use'|'sources', ...}}
  MESSAGE_DONE: 'message.done', // {conversation_id, message:Message}
  CONVERSATION_UPDATED: 'conversation.updated', // {conversation:Conversation}
  MESSAGE_QUEUED: 'message.queued', // {conversation_id, message:Message}   owner text buffered until the running step ends
  APPROVAL_CREATED: 'approval.created', // {approval:Approval}
  APPROVAL_DECIDED: 'approval.decided', // {approval_id, status, decision_scope, answer}
  TASK_UPDATED: 'task.updated', // {task:Task}
  SCHEDULE_UPDATED: 'schedule.updated', // {schedule:Schedule}
  FOLLOWUP_UPDATED: 'followup.updated', // {followup:Followup}
  MEMORY_UPDATED: 'memory.updated', // {memory:Memory, op:'save'|'forget'}
  SUGGESTION_CREATED: 'suggestion.created', // {suggestion:Suggestion}
  NOTIFICATION_CREATED: 'notification.created', // {notification:Notification}
  ACTIVITY_APPENDED: 'activity.appended', // {entry:ActivityEntry}
  COMPUTER_UPDATED: 'computer.updated', // {computer:Computer}
  COMPUTER_SCREEN: 'computer.screen', // transient {computer_id, conversation_id (null: nobody's), file_id, url, title, at}; never emitted while control='owner' or a sign-in request is 'filling'
  COMPUTER_CONTROL: 'computer.control', // {computer_id, control:'agent'|'owner'}
  SIGNIN_REQUESTED: 'signin.requested', // {request:SigninRequest}
  SIGNIN_UPDATED: 'signin.updated', // {request:SigninRequest}
  MEETING_UPDATED: 'meeting.updated', // {meeting:Meeting}
  MEETING_SEGMENT: 'meeting.segment', // transient {meeting_id, segment:MeetingSegment}
  PAGE_UPDATED: 'page.updated', // {page_id, version, by}
  PAGE_COMMENT: 'page.comment', // {comment:PageComment}
  CONNECTION_UPDATED: 'connection.updated', // {connection:ConnectionPublic}
  CHANNEL_UPDATED: 'channel.updated', // {channel:ChannelPublic}
  SETTINGS_UPDATED: 'settings.updated', // {settings:Settings}
  USAGE_UPDATED: 'usage.updated', // {usage:UsageDay}
  ADAPTERS_STATUS: 'adapters.status', // {adapters:AdapterStatus[]}
});
/** @typedef {typeof EVENTS[keyof typeof EVENTS]} EventName */
/** @typedef {{seq:number, type:EventName, data:object, at:string, transient:boolean}} KapkaEvent */
/** Transient events are not stored past `retention.transient_events_minutes` and are skipped on replay. */
export const TRANSIENT = new Set([EVENTS.MESSAGE_DELTA, EVENTS.COMPUTER_SCREEN, EVENTS.MEETING_SEGMENT]);
