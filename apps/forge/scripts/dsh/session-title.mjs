export const name = "forge-session-title";

export function apply(ctx) {
  const title = process.env.FORGE_DSH_SESSION_TITLE;
  if (!title) return;
  let started = false;
  ctx.on("session/event", session => {
    if (started || session.header.origin === "subagent" || session.header.parentSession) return;
    started = true;
    // Appending a title synchronously would re-enter the session event dispatcher.
    queueMicrotask(() => {
      const titles = ctx.get("sessionTitle");
      if (titles && !titles.get(session)) titles.rename(session, title);
    });
  });
}
