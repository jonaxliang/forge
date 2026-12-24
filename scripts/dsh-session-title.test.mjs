import assert from "node:assert/strict";
import { test } from "node:test";
import { apply } from "../apps/forge/scripts/dsh/session-title.mjs";

test("dsh names only the new root session after dispatch and preserves existing titles", async () => {
  const original = process.env.FORGE_DSH_SESSION_TITLE;
  try {
    for (const [title, existing] of [["Forge · task", null], ["Forge · task", "Manual"], ["", null]]) {
      process.env.FORGE_DSH_SESSION_TITLE = title;
      let listener;
      const session = { header: {} };
      const calls = [];
      apply({
        on(event, callback) {
          assert.equal(event, "session/event");
          listener = callback;
        },
        get: () => ({ get: () => existing, rename: (target, value) => calls.push([target, value]) })
      });
      listener?.({ header: { origin: "subagent" } });
      listener?.(session);
      listener?.(session);
      assert.equal(calls.length, 0);
      await Promise.resolve();
      assert.deepEqual(calls, title && !existing ? [[session, title]] : []);
    }
  } finally {
    if (original === undefined) delete process.env.FORGE_DSH_SESSION_TITLE;
    else process.env.FORGE_DSH_SESSION_TITLE = original;
  }
});
