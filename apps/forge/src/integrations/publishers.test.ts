import type { ProjectPublisher } from "@forge/db";
import { describe, expect, it, vi } from "vitest";
import { dispatchPublisher } from "./publishers.js";

describe("Publishers", () => {
  it("refuses PRs from completion notifications and unverified acceptances", async () => {
    for (const event of ["task.completed", "requirement.completed", "task.accepted"] as const) {
      await expect(dispatchPublisher({ kind: "github-pr", config: {} } as ProjectPublisher, {
        event, projectId: "p", title: "Test", summary: "", workspacePath: "/does-not-exist"
      })).rejects.toThrow("accepted isolated Task");
    }
  });

  it("dispatches Feishu webhook interactive card", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    const publisher: ProjectPublisher = {
      config: { webhookUrl: "https://open.feishu.cn/open-apis/bot/v2/hook/test" },
      createdAt: "2026-12-16T00:00:00.000Z",
      enabled: true,
      events: ["requirement.completed"],
      id: "pub_1",
      kind: "feishu-webhook",
      lastError: null,
      lastPublishedAt: null,
      lastResult: null,
      name: "Feishu Team",
      projectId: "proj_1",
      updatedAt: "2026-12-16T00:00:00.000Z"
    };

    const result = await dispatchPublisher(
      publisher,
      {
        event: "requirement.completed",
        projectId: "proj_1",
        summary: "All 3 tasks succeeded",
        title: "Add Auth"
      },
      { fetchImpl: fetchMock as unknown as typeof fetch }
    );

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(String(init?.body)).toContain("interactive");
    expect(String(init?.body)).toContain("Add Auth");
  });
});
