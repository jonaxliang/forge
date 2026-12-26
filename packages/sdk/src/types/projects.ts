import type { TaskCollaborator, TaskEnvironment, TaskCollaborationMode, TaskStrategy } from "./tasks.js";
import type { ExecutorType } from "./settings.js";

export type ArtifactStorageMode = "local-only" | "cloud";
export type DbStrategy = "sqlite" | "postgres" | "mysql";

export type AutonomyMode = "manual" | "auto";

export type ProjectTaskDefaults = TaskEnvironment & {
  collaborators?: TaskCollaborator[];
  strategy: TaskStrategy;
  isolated: boolean;
  commands: string;
  models: string[];
  mode: TaskCollaborationMode;
};

export type Project = {
  shortId?: string;
  taskDefaults?: ProjectTaskDefaults;
  id: string;
  name: string;
  artifactStorageMode: ArtifactStorageMode;
  dbStrategy: DbStrategy;
  defaultExecutorType: ExecutorType;
  defaultLocalCliPreset?: string | null;
  workspacePath?: string | null;
  autonomyMode?: AutonomyMode;
  createdAt: string;
  updatedAt: string;
};

export type CreateProjectRequest = {
  shortId?: string;
  createWorkspace?: boolean;
  name: string;
  artifactStorageMode: ArtifactStorageMode;
  dbStrategy: DbStrategy;
  defaultExecutorType?: ExecutorType;
  defaultLocalCliPreset?: string | null;
  workspacePath?: string | null;
  autonomyMode?: AutonomyMode;
};

export type UpdateProjectRequest = {
  createWorkspace?: boolean;
  taskDefaults?: ProjectTaskDefaults;
  name?: string;
  defaultExecutorType?: ExecutorType;
  defaultLocalCliPreset?: string | null;
  workspacePath?: string | null;
  autonomyMode?: AutonomyMode;
};

export type SkillOrigin = "uploaded" | "workspace";

export type Skill = {
  id: string;
  projectId: string | null;
  name: string;
  ref: string;
  description: string;
  body: string;
  files: Array<{
    path: string;
    content: string;
  }>;
  origin?: SkillOrigin;
  sourcePath?: string | null;
  sourceConfigured: boolean;
  sourceUrl?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type UploadSkillRequest = {
  projectId?: string | null;
  archive?: {
    name: string;
    contentBase64: string;
  };
  sourceUrl?: string;
};

export type GitChangedFileStatus =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "untracked";

export type GitChangedFile = {
  path: string;
  status: GitChangedFileStatus;
  staged: boolean;
  additions: number;
  deletions: number;
};

export type ProjectGitStatus = {
  workspacePath: string | null;
  exists: boolean;
  isGitRepo: boolean;
  branch: string | null;
  branches?: string[];
  headSha: string | null;
  changedFiles: GitChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
  suggestedVerifyCommands?: string[];
};

export type ProjectGitDiff = {
  path: string | null;
  diff: string;
  truncated: boolean;
};

export type ProjectGitCommitResult = {
  commitSha: string;
  message: string;
  status: ProjectGitStatus;
};

export type WorkspaceFileEntry = {
  name: string;
  path: string;
  kind: "directory" | "file";
  size: number | null;
  hidden: boolean;
  ignored: boolean;
};

export type ProjectWorkspaceFilesListing = {
  workspacePath: string | null;
  exists: boolean;
  path: string;
  parentPath: string | null;
  entries: WorkspaceFileEntry[];
  truncated: boolean;
};

export type WorkspaceFileReadOnlyReason =
  | "binary"
  | "image"
  | "too_large"
  | "git_internal";

export type ProjectWorkspaceFileContent = {
  path: string;
  name: string;
  size: number;
  mtimeMs: number;
  kind: "text" | "image" | "binary";
  mimeType: string;
  content: string | null;
  encoding: "utf8" | "base64" | null;
  truncated: boolean;
  editable: boolean;
  readOnlyReason?: WorkspaceFileReadOnlyReason;
};

export type SaveProjectWorkspaceFileRequest = {
  path: string;
  content: string;
  expectedMtimeMs?: number;
};

export type DiscoveredWorkspaceRepo = {
  name: string;
  path: string;
  displayPath: string;
};

export type WorkspaceDirectoryEntry = {
  name: string;
  path: string;
  displayPath?: string;
  isGitRepo: boolean;
};

export type WorkspaceDiscoveryResult = {
  currentPath: string;
  currentDisplayPath?: string;
  parentPath: string | null;
  isGitRepo: boolean;
  directories: WorkspaceDirectoryEntry[];
  repos: DiscoveredWorkspaceRepo[];
  requestedPath?: string | null;
  requestedDisplayPath?: string | null;
  pathExists?: boolean;
  matchQuery?: string | null;
  suggestedDirectories?: WorkspaceDirectoryEntry[];
};

export type UploadSkillResponse = {
  skill: Skill;
};

export type UpdateSkillFromSourceResponse = {
  skill: Skill;
};

export type ExtensionRegistrationKind = "mcp" | "plugin";

export type ExtensionRegistration = {
  id: string;
  projectId: string;
  kind: ExtensionRegistrationKind;
  name: string;
  url: string;
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateExtensionRegistrationRequest = {
  projectId: string;
  kind: ExtensionRegistrationKind;
  name: string;
  url: string;
  description?: string;
};

export type UpdateExtensionRegistrationRequest = {
  name?: string;
  url?: string;
  description?: string;
};

export type ExtensionRegistrationResponse = {
  extension: ExtensionRegistration;
};

export type ListExtensionsResponse = {
  extensions: ExtensionRegistration[];
};
