import { describe, expect, it } from "vitest";
import { parseWorkflowFile } from "../index.js";

describe("workflow-file loop extensions", () => {
  it("parses verifyCommands, timeoutSeconds, and valid upstream retryTargetNodeId", () => {
    const workflow = parseWorkflowFile(`
name: "Auto Loop Software"
version: "1.1"
nodes:
  - id: implement
    type: code
    exit:
      maxRetries: 2
      review: model
      verifyCommands:
        - pnpm test
      timeoutSeconds: 300
  - id: review
    type: review
    dependsOn: implement
    exit:
      maxRetries: 1
      review: model
      retryTargetNodeId: implement
`);

    expect(workflow.nodes[0].exit.verifyCommands).toEqual(["pnpm test"]);
    expect(workflow.nodes[0].exit.timeoutSeconds).toBe(300);
    expect(workflow.nodes[1].exit.retryTargetNodeId).toBe("implement");
  });

  it("rejects non-ancestor retryTargetNodeId", () => {
    expect(() =>
      parseWorkflowFile(`
name: "Bad Loop"
version: "1.1"
nodes:
  - id: step-a
    type: code
    exit:
      maxRetries: 1
      retryTargetNodeId: step-b
  - id: step-b
    type: review
    dependsOn: step-a
    exit:
      maxRetries: 0
`)
    ).toThrow(/must be the node itself or an upstream dependency/);
  });
});
