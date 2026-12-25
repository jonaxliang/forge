import { parseWorkflowFile } from "@forge/core";
import { describe, expect, it } from "vitest";
import { workflowLayers, workflowStepSummary } from "./workflow-dag-layout";

function workflow(dependencies: Record<string, string[]>) {
  return parseWorkflowFile(JSON.stringify({
    name: "Test",
    version: "1.1",
    nodes: Object.entries(dependencies).map(([id, dependsOn]) => ({
      id, dependsOn, type: "test", exit: { maxRetries: 0 }
    }))
  }));
}

describe("Workflow preview", () => {
  it("groups parallel nodes and orders dependencies before their consumers", () => {
    const file = workflow({ deliver: ["code", "docs"], code: ["plan"], plan: [], docs: ["plan"] });
    expect(workflowStepSummary(file)).toBe("plan → code ∥ docs → deliver");
    expect(workflowStepSummary(file, { plan: "计划", code: "代码", docs: "文档", deliver: "交付" }))
      .toBe("计划 → 代码 ∥ 文档 → 交付");
  });

  it("keeps skip-level dependencies intact and displays each node just once", () => {
    const file = workflow({ a: [], b: [], c: ["b"], d: ["a", "c"] });
    const layers = workflowLayers(file);
    expect(layers.map(layer => layer.map(node => node.id))).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(layers[2][0].dependsOn).toEqual(["a", "c"]);
  });
});
