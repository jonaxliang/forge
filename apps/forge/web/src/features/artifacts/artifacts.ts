import { normalizeArtifactOutput } from "@forge/core";
import type { Requirement, Task, WorkflowFile, WorkflowFileMetadata, WorkflowNodeOutput, WorkflowRunWithNodes } from "@forge/sdk";
import { getRequirementFinalTask, groupTasksByRequirement } from "../tasks";
import {
  getOrderedNodeRuns,
  getOrderedWorkflowRuns,
  getWorkflowOutputLabel,
  parseWorkflowDefinition
} from "../workflows";

export type ArtifactPreviewDialogState = {
  content: string;
  format: string;
  label: string;
  requirementTitle?: string;
  taskTitle?: string;
  updatedAt?: string;
} | null;

export type ArtifactPreviewContent =
  | { kind: "empty" }
  | { kind: "markdown" }
  | { kind: "code" }
  | { kind: "text" }
  | { kind: "image"; src: string }
  | { kind: "unsupported"; canShowText: boolean };

const markdownFormats = new Set(["markdown", "md"]);
const markdownExtensions = new Set(["md", "markdown"]);
const imageFormats = new Set(["image", "png", "jpg", "jpeg", "gif", "webp", "svg"]);
const imageExtensions = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);
const binaryFormats = new Set([
  "binary",
  "pdf",
  "zip",
  "tar",
  "gz",
  "docx",
  "xlsx",
  "pptx",
  "archive",
  "audio",
  "video"
]);
const binaryExtensions = new Set([
  "pdf",
  "zip",
  "tar",
  "gz",
  "tgz",
  "docx",
  "xlsx",
  "pptx",
  "bin",
  "exe",
  "dmg",
  "mp3",
  "mp4",
  "mov",
  "wav",
  "webm",
  "avi",
  "woff",
  "woff2",
  "ttf",
  "otf"
]);
const codeFormats = new Set([
  "code",
  "patch",
  "diff",
  "json",
  "jsonc",
  "yaml",
  "yml",
  "toml",
  "ini",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "less",
  "js",
  "javascript",
  "jsx",
  "ts",
  "typescript",
  "tsx",
  "py",
  "python",
  "go",
  "rs",
  "rust",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "rb",
  "php",
  "sh",
  "bash",
  "zsh",
  "sql",
  "graphql",
  "gql",
  "csv",
  "tsv",
  "log"
]);
const codeExtensions = new Set([
  "code",
  "patch",
  "diff",
  "json",
  "jsonc",
  "yaml",
  "yml",
  "toml",
  "ini",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "less",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "tsx",
  "py",
  "go",
  "rs",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "rb",
  "php",
  "sh",
  "bash",
  "zsh",
  "sql",
  "graphql",
  "gql",
  "csv",
  "tsv",
  "log"
]);
const defaultExtensions: Record<string, string> = {
  markdown: "md",
  md: "md",
  json: "json",
  patch: "patch",
  diff: "diff",
  yaml: "yaml",
  yml: "yml",
  csv: "csv",
  html: "html",
  htm: "html",
  text: "txt",
  plain: "txt",
  png: "png",
  jpg: "jpg",
  jpeg: "jpeg",
  gif: "gif",
  webp: "webp",
  svg: "svg",
  pdf: "pdf",
  zip: "zip"
};

function normalizeArtifactFormat(format: string) {
  const value = format.trim().toLowerCase();

  if (!value) return "";
  if (value.startsWith("image/")) {
    const subtype = value.slice(6).split("+")[0] ?? "";
    return imageFormats.has(subtype) ? subtype : "image";
  }
  if (value.startsWith("audio/") || value.startsWith("video/")) return "binary";
  if (value === "application/json" || value.endsWith("+json")) return "json";
  if (value === "application/pdf") return "pdf";
  if (value === "application/zip") return "zip";
  if (value === "application/octet-stream") return "binary";
  if (value.startsWith("text/")) return value.slice(5);
  return value;
}

export function getArtifactFileExtension(label: string) {
  const base = label.trim().split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");

  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function getArtifactPreviewKind(format: string, label: string) {
  const normalized = normalizeArtifactFormat(format);
  const extension = getArtifactFileExtension(label);

  if (markdownFormats.has(normalized)) return "markdown" as const;
  if (imageFormats.has(normalized)) return "image" as const;
  if (binaryFormats.has(normalized)) return "binary" as const;
  if (codeFormats.has(normalized)) return "code" as const;
  if (markdownExtensions.has(extension)) return "markdown" as const;
  if (imageExtensions.has(extension)) return "image" as const;
  if (binaryExtensions.has(extension)) return "binary" as const;
  if (codeExtensions.has(extension)) return "code" as const;
  return "text" as const;
}

export function isProbablyBinaryContent(content: string) {
  const sample = content.slice(0, 4096);

  if (!sample) return false;
  if (sample.includes("\u0000")) return true;

  let controlCharacters = 0;

  for (let index = 0; index < sample.length; index += 1) {
    const code = sample.charCodeAt(index);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 27) {
      controlCharacters += 1;
    }
  }

  return controlCharacters > 0 && controlCharacters / sample.length > 0.1;
}

export function containsAsciiControlCharacters(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function getSafeArtifactImageSource(content: string) {
  const value = content.trim();

  if (!value) return null;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(value)) {
    return value;
  }
  if (/^https?:\/\/[^\s"'<>]+$/i.test(value)) return value;
  if (
    /^\/(?!\/)[^\s"'<>\\]*$/.test(value) &&
    !containsAsciiControlCharacters(value)
  ) return value;
  return null;
}

export function getArtifactPreviewContent({
  content,
  format,
  label
}: {
  content: string;
  format: string;
  label: string;
}): ArtifactPreviewContent {
  if (!content.trim()) return { kind: "empty" };

  const kind = getArtifactPreviewKind(format, label);
  const binary = isProbablyBinaryContent(content);

  if (kind === "image") {
    const src = getSafeArtifactImageSource(content);
    return src
      ? { kind: "image", src }
      : { kind: "unsupported", canShowText: !binary };
  }
  if (kind === "binary") {
    return { kind: "unsupported", canShowText: !binary };
  }
  if (binary) {
    return { kind: "unsupported", canShowText: false };
  }
  if (kind === "markdown") return { kind: "markdown" };
  if (kind === "code") return { kind: "code" };
  return { kind: "text" };
}

export function getArtifactDownloadFilename(label: string, format: string) {
  const normalized = normalizeArtifactFormat(format);
  const extension = defaultExtensions[normalized] ?? "";
  const baseName = label.split(/[\\/]/).pop() ?? "";
  let withoutControlCharacters = "";

  for (const character of baseName) {
    const code = character.charCodeAt(0);
    if (code >= 32 && code !== 127) withoutControlCharacters += character;
  }

  const cleaned = withoutControlCharacters
    .replace(/[<>:"|?*]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/g, "")
    .slice(0, 120);

  if (cleaned) {
    return getArtifactFileExtension(cleaned) || !extension
      ? cleaned
      : `${cleaned}.${extension}`;
  }

  return extension ? `artifact.${extension}` : "artifact";
}

export function getArtifactDownloadMimeType(format: string, label: string) {
  const normalized = normalizeArtifactFormat(format) || getArtifactFileExtension(label);

  if (normalized === "markdown" || normalized === "md") return "text/markdown;charset=utf-8";
  if (normalized === "json") return "application/json;charset=utf-8";
  if (normalized === "html" || normalized === "htm") return "text/html;charset=utf-8";
  if (normalized === "csv") return "text/csv;charset=utf-8";
  if (normalized === "png") return "image/png";
  if (normalized === "jpg" || normalized === "jpeg") return "image/jpeg";
  if (normalized === "webp") return "image/webp";
  if (normalized === "gif") return "image/gif";
  if (normalized === "svg") return "image/svg+xml";
  if (normalized === "pdf") return "application/pdf";
  if (normalized === "zip") return "application/zip";
  return "text/plain;charset=utf-8";
}

function createArtifactDownloadBlob(artifact: {
  content: string;
  format: string;
  label: string;
}) {
  if (getArtifactPreviewKind(artifact.format, artifact.label) === "image") {
    const source = getSafeArtifactImageSource(artifact.content);

    if (source?.startsWith("data:")) {
      const [header = "", data = ""] = source.split(",", 2);
      const mimeType = header.slice(5).split(";")[0] || "application/octet-stream";

      try {
        const binary = atob(data.replace(/\s+/g, ""));
        const bytes = new Uint8Array(binary.length);

        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }

        return new Blob([bytes], { type: mimeType });
      } catch {
        // Fall through to saving the original content when decoding fails.
      }
    }
  }

  return new Blob([artifact.content], {
    type: getArtifactDownloadMimeType(artifact.format, artifact.label)
  });
}

export function downloadArtifactContent(artifact: {
  content: string;
  format: string;
  label: string;
}) {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }

  const objectUrl = URL.createObjectURL(createArtifactDownloadBlob(artifact));
  const link = document.createElement("a");

  link.download = getArtifactDownloadFilename(artifact.label, artifact.format);
  link.href = objectUrl;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  return true;
}

function getWorkflowArtifactDescription(
  artifact: WorkflowFile["artifacts"][number] | undefined
) {
  const description = (artifact as { description?: unknown } | undefined)
    ?.description;

  return typeof description === "string" && description.trim()
    ? description.trim()
    : artifact?.path ?? "";
}

function getWorkflowArtifactFormat(
  artifact: WorkflowFile["artifacts"][number] | undefined,
  label: string
) {
  if (artifact?.type) {
    return artifact.type === "markdown" ? "markdown" : artifact.type;
  }

  const extension = label.split(".").at(-1)?.toLowerCase() ?? "";

  if (extension === "md" || extension === "markdown") {
    return "markdown";
  }
  if (extension === "json" || extension === "patch") {
    return extension;
  }

  return "markdown";
}

export function getArtifactFormatDisplayName(format: string) {
  const normalized = normalizeArtifactFormat(format);

  if (normalized === "markdown" || normalized === "md") return "Markdown";
  return (format.trim() || "Artifact").toUpperCase();
}

export function getArtifactFileBadge(format: string, label: string) {
  const kind = getArtifactPreviewKind(format, label);

  if (kind === "markdown") return "MD";
  if (kind === "image") {
    const extension = getArtifactFileExtension(label);
    if (extension && imageExtensions.has(extension)) return extension.toUpperCase();
    const normalized = normalizeArtifactFormat(format);
    return imageExtensions.has(normalized) ? normalized.toUpperCase() : "IMG";
  }

  return getArtifactFormatDisplayName(format);
}

function getWorkflowArtifactLabel({
  artifact,
  artifactId,
  fallback,
  output
}: {
  artifact: WorkflowFile["artifacts"][number] | undefined;
  artifactId: string;
  fallback: string;
  output: WorkflowNodeOutput | string | undefined;
}) {
  if (artifact?.path) {
    return artifact.path;
  }

  if (artifactId) {
    return artifact?.type === "markdown" ? `${artifactId}.md` : `artifact:${artifactId}`;
  }

  return output ? getWorkflowOutputLabel(output) : fallback;
}

type WorkflowRunAcceptanceArtifact = {
  description: string;
  format: string;
  id: string;
  label: string;
  output: string;
};

export function getWorkflowRunAcceptanceArtifact(
  run: WorkflowRunWithNodes,
  workflowFile: WorkflowFileMetadata | undefined
): WorkflowRunAcceptanceArtifact {
  const workflow = workflowFile
    ? parseWorkflowDefinition(workflowFile.definition)
    : null;
  const orderedNodeRuns = getOrderedNodeRuns(run);
  const finalOutputNodeRun =
    [...orderedNodeRuns]
      .reverse()
      .find((nodeRun) => nodeRun.status === "succeeded" && nodeRun.output) ??
    [...orderedNodeRuns].reverse().find((nodeRun) => nodeRun.status === "succeeded") ??
    orderedNodeRuns.at(-1) ??
    null;
  const nodeDefinition = finalOutputNodeRun
    ? workflow?.nodes.find((node) => node.id === finalOutputNodeRun.nodeId)
    : null;
  const primaryOutput = nodeDefinition?.outputs.at(-1);
  const artifactId =
    primaryOutput && typeof primaryOutput !== "string" && "artifact" in primaryOutput
      ? primaryOutput.artifact
      : "";
  const artifact = artifactId
    ? workflow?.artifacts.find((candidate) => candidate.id === artifactId)
    : undefined;
  const label = getWorkflowArtifactLabel({
    artifact,
    artifactId,
    fallback: finalOutputNodeRun?.nodeId ?? workflowFile?.name ?? "",
    output: primaryOutput
  });
  const content =
    typeof finalOutputNodeRun?.output === "string"
      ? normalizeArtifactOutput(finalOutputNodeRun.output)
      : "";

  return {
    description: getWorkflowArtifactDescription(artifact),
    format: getWorkflowArtifactFormat(artifact, label),
    id: `${run.workflowRun.id}:${finalOutputNodeRun?.id ?? "artifact"}`,
    label,
    output: content
  };
}

export function getProjectArtifacts({
  projectRequirements,
  projectTasks,
  workflowFiles,
  workflowRunsByTaskId
}: {
  projectRequirements: Requirement[];
  projectTasks: Task[];
  workflowFiles: WorkflowFileMetadata[];
  workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>;
}) {
  const artifacts: Array<
    WorkflowRunAcceptanceArtifact & {
      requirementId: string;
      requirementTitle: string;
      taskId: string;
      taskTitle: string;
      updatedAt: string;
    }
  > = [];

  if (!projectRequirements.length) return artifacts;

  const tasksByRequirement = groupTasksByRequirement(projectTasks);

  for (const requirement of projectRequirements) {
    const linkedTasks = tasksByRequirement.get(requirement.id);
    if (!linkedTasks) continue;
    const finalTask = getRequirementFinalTask(linkedTasks);
    const finalRun = finalTask
      ? getOrderedWorkflowRuns(workflowRunsByTaskId[finalTask.id] ?? []).find(
          (run) => run.workflowRun.status === "succeeded"
        )
      : undefined;
    const workflowFile = finalRun
      ? workflowFiles.find(
          (candidate) => candidate.id === finalRun.workflowRun.workflowFileId
        )
      : undefined;
    const artifact = finalRun
      ? getWorkflowRunAcceptanceArtifact(finalRun, workflowFile)
      : null;

    if (!finalTask || !finalRun || !artifact || !artifact.output) {
      continue;
    }

    artifacts.push({
      ...artifact,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      taskId: finalTask.id,
      taskTitle: finalTask.title,
      updatedAt: finalRun.workflowRun.updatedAt
    });
  }

  return artifacts.sort(
    (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
  );
}
