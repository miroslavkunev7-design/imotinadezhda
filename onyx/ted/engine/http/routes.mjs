// All addresses for the owner, for the widget, for the program on the owner's computer, and the sign-in itself.
import { register as agent } from './handlers/agent.mjs';
import { register as approvalsActivity } from './handlers/approvals-activity.mjs';
import { register as channels } from './handlers/channels.mjs';
import { register as chat } from './handlers/chat.mjs';
import { register as computers } from './handlers/computers.mjs';
import { register as connections } from './handlers/connections.mjs';
import { register as filesPages } from './handlers/files-pages.mjs';
import { register as meetings } from './handlers/meetings.mjs';
import { register as memoryRules } from './handlers/memory-rules.mjs';
import { register as meta } from './handlers/meta.mjs';
import { register as notificationsSkills } from './handlers/notifications-skills.mjs';
import { register as schedules } from './handlers/schedules.mjs';
import { register as signin } from './handlers/signin.mjs';
import { register as tasks } from './handlers/tasks.mjs';

/** @param {ReturnType<typeof import('./router.mjs').createRouter>} router */
export function registerRoutes(router) {
  for (const register of [meta, agent, chat, tasks, schedules, memoryRules, approvalsActivity, connections, channels, filesPages, meetings, computers, signin, notificationsSkills]) register(router);
}
