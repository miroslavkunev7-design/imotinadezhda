// All tools of Kapka in one registry. The only file that imports every group.
import { KapkaError } from '../errors.mjs';
import { tools as app } from './app-tools.mjs';
import { tools as browser } from './browser-tools.mjs';
import { tools as channel } from './channel-tools.mjs';
import { tools as cloud } from './cloud-tools.mjs';
import { tools as crm } from './crm-tools.mjs';
import { tools as document } from './document-tools.mjs';
import { tools as email } from './email-tools.mjs';
import { tools as estate } from './estate-tools.mjs';
import { tools as file } from './file-tools.mjs';
import { tools as local } from './local-tools.mjs';
import { tools as meeting } from './meeting-tools.mjs';
import { tools as memory } from './memory-tools.mjs';
import { tools as owner } from './owner-tools.mjs';
import { tools as page } from './page-tools.mjs';
import { TOOL_NAMES } from './registry.mjs';
import { tools as schedule } from './schedule-tools.mjs';
import { tools as signin } from './signin-tools.mjs';
import { tools as skill } from './skill-tools.mjs';
import { tools as task } from './task-tools.mjs';
import { tools as web } from './web-tools.mjs';

/** @param {import('./registry.mjs').ToolRegistry} registry   an empty one; it must hold exactly TOOL_NAMES afterwards, or the server does not start */
export function registerBuiltinTools(registry) {
  registry.register([owner, memory, task, schedule, web, browser, cloud, local, file, document, estate, crm, app, email, channel, page, meeting, signin, skill].flat());
  const missing = TOOL_NAMES.filter((name) => !registry.get(name));
  const extra = registry.all().map((spec) => spec.name).filter((name) => !TOOL_NAMES.includes(name));
  if (missing.length || extra.length) throw new KapkaError('internal', `the tools are not complete: missing ${missing.join(', ') || '-'}; unknown ${extra.join(', ') || '-'}`);
}
