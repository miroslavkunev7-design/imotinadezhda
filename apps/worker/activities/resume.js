"use strict";
async function resume(ctx) {
  return {
    resumed: true,
    from: ctx.task.checkpoint || null,
    steer: ctx.task.steer || null,
    context: ctx.task.context || []
  };
}
module.exports = { resume };
