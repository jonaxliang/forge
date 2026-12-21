import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { checkIdle } from "./instance.mjs";

test("checks the target instance even when a peer is executing work", async () => {
  let busy = false;
  const server = createServer((request, response) => {
    assert.equal(request.url, "/api/instance");
    response.end(JSON.stringify({ port: server.address().port, busy }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { port } = server.address();
    await assert.doesNotReject(checkIdle(port));
    busy = true;
    await assert.rejects(checkIdle(port), /Wait for work/);
  } finally {
    server.close();
  }
});

for (const [task, run, idle] of [
  ["running", "succeeded", false],
  ["completed", "running", false],
  ["completed", "succeeded", true],
  ["unavailable", "succeeded", false]
]) {
  test(`checks Task ${task} and Workflow Run ${run}`, async () => {
    const server = createServer((request, response) => {
      if (task === "unavailable") response.writeHead(503);
      response.end(JSON.stringify(request.url === "/api/tasks"
        ? { tasks: [{ status: task }] }
        : { workflowRunsByTaskId: { example: [{ workflowRun: { status: run } }] } }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test port");
      const check = checkIdle(address.port);
      if (idle) await assert.doesNotReject(check);
      else await assert.rejects(check);
    } finally {
      server.close();
    }
  });
}
