import Database from "better-sqlite3";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createWorkflowRunRepository } from "./repositories/workflow-run-repository.js";
import type {
  DatabaseStatus,
  DecompositionResultRepository,
  ExtensionRegistrationRepository,
  ExecutionSettingsRepository,
  ProjectRepository,
  PublisherRepository,
  RequirementRepository,
  SkillRepository,
  TaskRepository,
  TriggerRepository,
  WorkflowFileRepository,
  WorkflowRunRepository
} from "./contracts.js";
import { createProjectRepository, createWorkflowFileRepository, createSkillRepository } from "./repositories/project-repository.js";
import { createExtensionRegistrationRepository } from "./repositories/extension-registration-repository.js";
import { createExecutionSettingsRepository } from "./repositories/execution-settings-repository.js";
import { createRequirementRepository, createDecompositionResultRepository } from "./repositories/requirement-repository.js";
import { createTaskRepository } from "./repositories/task-repository.js";
import { createTriggerRepository, createPublisherRepository } from "./repositories/integration-repository.js";

import { createAutomationRepository } from "./repositories/automation-repository.js";
export * from "./domain.js";
export { createInstanceCoordinator, type InstanceCoordinator } from "./instance-coordinator.js";
export * from "./model-providers.js";
export type * from "./contracts.js";
export { retireWorkflowTemplates } from "./repositories/workflow-migration.js";
export { TaskGenerationConflictError } from "./repositories/task-repository.js";

export function createDatabaseStatus(): DatabaseStatus {
  return {
    configured: false,
    dialect: "unconfigured"
  };
}

export function createInMemoryExecutionRepositories() {
  const sqlite = new Database(":memory:");
  return {
    requirements: createRequirementRepository(sqlite),
    tasks: createTaskRepository(sqlite),
    workflowRuns: createWorkflowRunRepository(sqlite)
  };
}

export function createInMemoryProjectRepository(): ProjectRepository {
  return createProjectRepository(new Database(":memory:"));
}

export function createInMemoryWorkflowFileRepository(): WorkflowFileRepository {
  return createWorkflowFileRepository(new Database(":memory:"));
}

export function createInMemorySkillRepository(): SkillRepository {
  return createSkillRepository(new Database(":memory:"));
}

export function createInMemoryExtensionRegistrationRepository(): ExtensionRegistrationRepository {
  return createExtensionRegistrationRepository(new Database(":memory:"));
}

export function createInMemoryExecutionSettingsRepository(): ExecutionSettingsRepository {
  return createExecutionSettingsRepository(new Database(":memory:"));
}

export function createInMemoryRequirementRepository(): RequirementRepository {
  return createRequirementRepository(new Database(":memory:"));
}

export function createInMemoryDecompositionResultRepository(): DecompositionResultRepository {
  return createDecompositionResultRepository(new Database(":memory:"));
}

export function createInMemoryTaskRepository(): TaskRepository {
  return createTaskRepository(new Database(":memory:"));
}

export function createInMemoryWorkflowRunRepository(): WorkflowRunRepository {
  return createWorkflowRunRepository(new Database(":memory:"));
}

export function createInMemoryTriggerRepository(): TriggerRepository {
  return createTriggerRepository(new Database(":memory:"));
}

export function createInMemoryPublisherRepository(): PublisherRepository {
  return createPublisherRepository(new Database(":memory:"));
}

export function createSqliteProjectRepository(
  filename = ".forge/forge.sqlite"
): ProjectRepository {
  return createProjectRepository(openSqliteDatabase(filename));
}

export function createSqliteWorkflowFileRepository(
  filename = ".forge/forge.sqlite"
): WorkflowFileRepository {
  return createWorkflowFileRepository(openSqliteDatabase(filename));
}

export function createSqliteSkillRepository(
  filename = ".forge/forge.sqlite"
): SkillRepository {
  return createSkillRepository(openSqliteDatabase(filename));
}

export function createSqliteExtensionRegistrationRepository(
  filename = ".forge/forge.sqlite"
): ExtensionRegistrationRepository {
  return createExtensionRegistrationRepository(openSqliteDatabase(filename));
}

export function createSqliteExecutionSettingsRepository(
  filename = ".forge/forge.sqlite"
): ExecutionSettingsRepository {
  return createExecutionSettingsRepository(openSqliteDatabase(filename));
}

export function createSqliteRequirementRepository(
  filename = ".forge/forge.sqlite"
): RequirementRepository {
  return createRequirementRepository(openSqliteDatabase(filename));
}

export function createSqliteDecompositionResultRepository(
  filename = ".forge/forge.sqlite"
): DecompositionResultRepository {
  return createDecompositionResultRepository(openSqliteDatabase(filename));
}

export function createSqliteTaskRepository(
  filename = ".forge/forge.sqlite"
): TaskRepository {
  return createTaskRepository(openSqliteDatabase(filename));
}

export function createSqliteWorkflowRunRepository(
  filename = ".forge/forge.sqlite"
): WorkflowRunRepository {
  return createWorkflowRunRepository(openSqliteDatabase(filename));
}

export function createSqliteAutomationRepository(filename = ":memory:") {
  return createAutomationRepository(filename === ":memory:" ? new Database(filename) : openSqliteDatabase(filename));
}

export function createSqliteTriggerRepository(
  filename = ".forge/forge.sqlite"
): TriggerRepository {
  return createTriggerRepository(openSqliteDatabase(filename));
}

export function createSqlitePublisherRepository(
  filename = ".forge/forge.sqlite"
): PublisherRepository {
  return createPublisherRepository(openSqliteDatabase(filename));
}

function openSqliteDatabase(filename: string) {
  mkdirSync(dirname(filename), { recursive: true });
  const sqlite = new Database(filename);

  chmodSync(filename, 0o600);

  return sqlite;
}
