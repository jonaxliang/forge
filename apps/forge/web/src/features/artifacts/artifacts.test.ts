import type { Requirement, Task, WorkflowRunWithNodes } from "@forge/sdk";
import { expect, it } from "vitest";
import { getProjectArtifacts } from "./artifacts";

it("reads each task's requirement once and orders final successful outputs by recency", () => {
  const createdAt = "2026-01-01";
  const base = { createdAt, updatedAt: createdAt, projectId: "p", body: "", deletedAt: null };
  const projectRequirements = ["a", "b", "empty"].map((id): Requirement => ({
    ...base, id, title: id, workflowFileId: "wf", status: "tasks_generated", errorMessage: null
  }));
  let reads = 0;
  function task(id: string, requirementId: string, dependsOn: string[] = []): Task {
    return {
      ...base, id, title: id, dependsOn, sourceItemId: id, status: "completed",
      executorType: "local-cli", executorLabel: "CLI",
      get requirementId() {
        reads++;
        return requirementId;
      }
    };
  }
  function run(taskId: string, updatedAt: string, status: "succeeded" | "failed"): WorkflowRunWithNodes {
    const id = taskId + updatedAt;
    return {
      workflowRun: { id, taskId, createdAt, updatedAt, status, workflowFileId: "wf", executorAssignments: {} },
      nodeRuns: [{
        id, workflowRunId: id, nodeId: "write", createdAt, updatedAt, status, output: id,
        dependsOn: [], errorMessage: null, sortOrder: 0
      }]
    };
  }

  const projectTasks = [task("final", "a", ["draft"]), task("one", "b"), task("draft", "a"), task("two", "b")];
  const artifacts = getProjectArtifacts({
    projectRequirements, projectTasks, workflowFiles: [],
    workflowRunsByTaskId: {
      final: [run("final", "2026-01-03", "failed"), run("final", "2026-01-01", "succeeded")],
      two: [run("two", "2026-01-02", "succeeded")]
    }
  });

  expect(artifacts.map(({ requirementId, taskId, output }) => [requirementId, taskId, output])).toEqual([
    ["b", "two", "two2026-01-02"],
    ["a", "final", "final2026-01-01"]
  ]);
  expect(reads).toBe(projectTasks.length);
});
