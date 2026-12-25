import type { Requirement, Task, WorkflowRunWithNodes } from "@forge/sdk";
import { describe, expect, it } from "vitest";
import {
  getArtifactDownloadFilename,
  getArtifactFileBadge,
  getArtifactFormatDisplayName,
  getArtifactPreviewContent,
  getArtifactPreviewKind,
  getProjectArtifacts,
  getSafeArtifactImageSource,
  isProbablyBinaryContent
} from "./artifacts";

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

describe("artifact preview content", () => {
  it("classifies Markdown from the format or a Markdown filename", () => {
    expect(getArtifactPreviewKind("markdown", "brief.md")).toBe("markdown");
    expect(getArtifactPreviewKind("draft", "draft.md")).toBe("markdown");
    expect(getArtifactPreviewKind("report", "verification.md")).toBe("markdown");
    expect(getArtifactPreviewContent({
      content: "# Brief",
      format: "draft",
      label: "draft.md"
    })).toEqual({ kind: "markdown" });
  });

  it("classifies code, plain text and empty content", () => {
    expect(getArtifactPreviewContent({
      content: "{\"ok\":true}",
      format: "json",
      label: "result.json"
    })).toEqual({ kind: "code" });
    expect(getArtifactPreviewContent({
      content: "diff --git a/file b/file",
      format: "patch",
      label: "changes.patch"
    })).toEqual({ kind: "code" });
    expect(getArtifactPreviewContent({
      content: "const answer = 42;",
      format: "custom",
      label: "answer.ts"
    })).toEqual({ kind: "code" });
    expect(getArtifactPreviewContent({
      content: "Plain notes",
      format: "report",
      label: "notes"
    })).toEqual({ kind: "text" });
    expect(getArtifactPreviewContent({
      content: " \n\t ",
      format: "markdown",
      label: "empty.md"
    })).toEqual({ kind: "empty" });
  });

  it("previews only safe image sources", () => {
    expect(getArtifactPreviewContent({
      content: "data:image/png;base64,AAAA",
      format: "png",
      label: "chart.png"
    })).toEqual({ kind: "image", src: "data:image/png;base64,AAAA" });
    expect(getArtifactPreviewContent({
      content: "https://example.com/chart.png",
      format: "image",
      label: "chart.png"
    })).toEqual({ kind: "image", src: "https://example.com/chart.png" });
    expect(getArtifactPreviewContent({
      content: "/previews/chart.png",
      format: "image/png",
      label: "chart.png"
    })).toEqual({ kind: "image", src: "/previews/chart.png" });
    expect(getSafeArtifactImageSource("javascript:alert(1)")).toBeNull();
    expect(getSafeArtifactImageSource("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(getSafeArtifactImageSource("//evil.example/chart.png")).toBeNull();
    expect(getSafeArtifactImageSource("/\\evil.example/chart.png")).toBeNull();
    expect(getSafeArtifactImageSource("/previews/chart.png\u0000")).toBeNull();
    expect(getArtifactPreviewContent({
      content: "javascript:alert(1)",
      format: "png",
      label: "chart.png"
    })).toEqual({ kind: "unsupported", canShowText: true });
  });

  it("marks binary and unsupported content with a text fallback only when readable", () => {
    expect(isProbablyBinaryContent("hello\nworld")).toBe(false);
    expect(isProbablyBinaryContent("\u001b[31mred\u001b[0m")).toBe(false);
    expect(isProbablyBinaryContent("hello\u0000world")).toBe(true);
    expect(getArtifactPreviewContent({
      content: "hello\u0000world",
      format: "pdf",
      label: "report.pdf"
    })).toEqual({ kind: "unsupported", canShowText: false });
    expect(getArtifactPreviewContent({
      content: "plain PDF placeholder",
      format: "pdf",
      label: "report.pdf"
    })).toEqual({ kind: "unsupported", canShowText: true });
    expect(getArtifactPreviewContent({
      content: "binary\u0000payload",
      format: "markdown",
      label: "notes.md"
    })).toEqual({ kind: "unsupported", canShowText: false });
  });
});

describe("artifact download helpers", () => {
  it("keeps safe filenames, strips paths and control characters and adds a fallback extension", () => {
    expect(getArtifactDownloadFilename("final-report.md", "markdown")).toBe("final-report.md");
    expect(getArtifactDownloadFilename("reports/2026/final.md", "markdown")).toBe("final.md");
    expect(getArtifactDownloadFilename("..\\..\\evil?.md", "markdown")).toBe("evil-.md");
    expect(getArtifactDownloadFilename("bad\u0000name.md", "markdown")).toBe("badname.md");
    expect(getArtifactDownloadFilename("最终报告.md", "markdown")).toBe("最终报告.md");
    expect(getArtifactDownloadFilename("brief", "markdown")).toBe("brief.md");
    expect(getArtifactDownloadFilename("", "json")).toBe("artifact.json");
    expect(getArtifactDownloadFilename("...", "json")).toBe("artifact.json");
    expect(getArtifactDownloadFilename("...", "draft")).toBe("artifact");
  });

  it("derives readable badges and display names", () => {
    expect(getArtifactFileBadge("draft", "draft.md")).toBe("MD");
    expect(getArtifactFileBadge("markdown", "notes.txt")).toBe("MD");
    expect(getArtifactFileBadge("json", "data.json")).toBe("JSON");
    expect(getArtifactFileBadge("image/png", "shot.png")).toBe("PNG");
    expect(getArtifactFileBadge("image", "shot")).toBe("IMG");
    expect(getArtifactFormatDisplayName("markdown")).toBe("Markdown");
    expect(getArtifactFormatDisplayName("text/markdown")).toBe("Markdown");
    expect(getArtifactFormatDisplayName("draft")).toBe("DRAFT");
  });
});
