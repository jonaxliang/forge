import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { createExecutionSettingsRepository } from "./execution-settings-repository.js";
import {
  createInMemoryExecutionSettingsRepository,
  createInMemoryProjectRepository,
  createInMemoryPublisherRepository,
  createInMemoryRequirementRepository,
  createInMemoryTriggerRepository,
  createInMemoryWorkflowRunRepository
} from "../index.js";

describe("P0/P2 database repositories and fields", () => {
  it("defaults dynamic strategy off for fresh and upgraded settings and persists either choice", async () => {
    const sqlite = new Database(":memory:");
    const repo = () => createExecutionSettingsRepository(sqlite);
    expect((await repo().getExecutionSettings()).dynamicStrategy).toBe(false);
    await repo().updateExecutionSettings({ nodeTimeoutSeconds: 450 });
    sqlite.exec("ALTER TABLE execution_settings DROP COLUMN dynamic_strategy");
    expect(await repo().getExecutionSettings()).toMatchObject({ dynamicStrategy: false, nodeTimeoutSeconds: 450 });
    await repo().updateExecutionSettings({ dynamicStrategy: true });
    expect((await repo().updateExecutionSettings({ nodeTimeoutSeconds: 300 })).dynamicStrategy).toBe(true);
    await repo().updateExecutionSettings({ dynamicStrategy: false });
    expect((await repo().getExecutionSettings()).dynamicStrategy).toBe(false);
    sqlite.close();
  });

  it("persists local CLI execution settings and guardrails", async () => {
    const repo = createInMemoryExecutionSettingsRepository();
    const updated = await repo.updateExecutionSettings({
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "claude",
      localCliModel: "claude-sonnet-4",
      localCliPermissionMode: "auto-approve",
      nodeTimeoutSeconds: 420,
      maxWorkflowDurationSeconds: 1800
    });

    expect(updated.defaultExecutorType).toBe("local-cli");
    expect(updated.defaultLocalCliPreset).toBe("claude");
    expect(updated.localCliModel).toBe("claude-sonnet-4");
    expect(updated.nodeTimeoutSeconds).toBe(420);
    expect(updated.maxWorkflowDurationSeconds).toBe(1800);
  });

  it("supports unified CRUD for CLI and API Key model configurations", async () => {
    const repo = createInMemoryExecutionSettingsRepository();

    const { executionSettings: afterApi, modelConfig: apiConfig } =
      await repo.createModelConfig({
        kind: "model-api",
        modelApiKey: "sk-deepseek-secret",
        modelBaseUrl: "https://api.deepseek.com",
        modelName: "deepseek-chat",
        modelProvider: "deepseek",
        name: "DeepSeek Chat"
      });

    expect(afterApi.modelConfigs).toHaveLength(1);
    expect(afterApi.defaultModelConfigId).toBe(apiConfig.id);
    expect(afterApi.defaultExecutorType).toBe("model-api");
    expect(afterApi.modelProvider).toBe("deepseek");
    expect(afterApi.modelApiKey).toBe("sk-deepseek-secret");

    const { executionSettings: afterCli, modelConfig: cliConfig } =
      await repo.createModelConfig({
        kind: "local-cli",
        localCliModel: "claude-sonnet-4",
        localCliPermissionMode: "auto-approve",
        localCliPreset: "claude",
        name: "Claude Code",
        setAsDefault: true
      });

    expect(afterCli.modelConfigs).toHaveLength(2);
    expect(afterCli.defaultModelConfigId).toBe(cliConfig.id);
    expect(afterCli.defaultExecutorType).toBe("local-cli");
    expect(afterCli.defaultLocalCliPreset).toBe("claude");
    expect(afterCli.localCliModel).toBe("claude-sonnet-4");

    // Updating API config without new key preserves stored key when baseUrl is unchanged
    const { modelConfig: updatedApi } = await repo.updateModelConfig({
      id: apiConfig.id,
      modelName: "deepseek-reasoner",
      name: "DeepSeek Reasoner"
    });
    expect(updatedApi.name).toBe("DeepSeek Reasoner");
    expect(updatedApi.modelName).toBe("deepseek-reasoner");
    expect(updatedApi.modelApiKey).toBe("sk-deepseek-secret");

    // Switching default back to API syncs legacy fields
    const switched = await repo.setDefaultModelConfig(apiConfig.id);
    expect(switched.defaultModelConfigId).toBe(apiConfig.id);
    expect(switched.defaultExecutorType).toBe("model-api");
    expect(switched.modelName).toBe("deepseek-reasoner");
    expect(switched.modelApiKey).toBe("sk-deepseek-secret");

    // Deleting current default falls back to remaining config
    const afterDelete = await repo.deleteModelConfig(apiConfig.id);
    expect(afterDelete.modelConfigs).toHaveLength(1);
    expect(afterDelete.defaultModelConfigId).toBe(cliConfig.id);
    expect(afterDelete.defaultExecutorType).toBe("local-cli");
  });

  it("persists project workspacePath, defaultLocalCliPreset, and autonomyMode", async () => {
    const repo = createInMemoryProjectRepository();
    const project = await repo.createProject({
      name: "Loop Repo",
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      workspacePath: "/tmp/loop-repo",
      autonomyMode: "auto"
    });

    expect(project.defaultLocalCliPreset).toBe("codex");
    expect(project.workspacePath).toBe("/tmp/loop-repo");
    expect(project.autonomyMode).toBe("auto");

    const updated = await repo.updateProject({
      id: project.id,
      workspacePath: "/tmp/loop-repo-2",
      autonomyMode: "manual"
    });

    expect(updated.workspacePath).toBe("/tmp/loop-repo-2");
    expect(updated.autonomyMode).toBe("manual");
  });

  it("persists requirement autoLoop, loopStatus, and nodeRun verification fields", async () => {
    const reqRepo = createInMemoryRequirementRepository();
    const req = await reqRepo.createRequirement({
      title: "Auto Loop Req",
      body: "Run automatically",
      workflowFileId: "wff_1",
      autoLoop: true,
      triggerSource: "github",
      externalRef: "owner/repo#42"
    });

    expect(req.autoLoop).toBe(true);
    expect(req.loopStatus).toBe("idle");
    expect(req.triggerSource).toBe("github");
    expect(req.externalRef).toBe("owner/repo#42");

    const runningReq = await reqRepo.updateRequirementLoop({
      id: req.id,
      loopStatus: "running"
    });
    expect(runningReq.loopStatus).toBe("running");

    const runRepo = createInMemoryWorkflowRunRepository();
    const run = await runRepo.createWorkflowRun({
      taskId: "tsk_1",
      workflowFileId: "wff_1"
    });
    const nodeRun = await runRepo.createNodeRun({
      workflowRunId: run.id,
      nodeId: "implement",
      dependsOn: [],
      status: "queued",
      sortOrder: 0
    });
    const updatedNode = await runRepo.updateNodeRunStatus({
      id: nodeRun.id,
      status: "reviewing",
      attemptCount: 2,
      verificationOutput: '{"passed":true}',
      reviewFeedback: "Check edge cases"
    });

    expect(updatedNode.attemptCount).toBe(2);
    expect(updatedNode.verificationOutput).toBe('{"passed":true}');
    expect(updatedNode.reviewFeedback).toBe("Check edge cases");
  });

  it("supports CRUD for project triggers and publishers", async () => {
    const triggerRepo = createInMemoryTriggerRepository();
    const trigger = await triggerRepo.createTrigger({
      projectId: "proj_1",
      name: "Nightly Cron",
      kind: "cron",
      cronExpression: "0 2 * * *",
      workflowFileId: "wff_1",
      autoLoop: true
    });

    expect(trigger.secret).toMatch(/^ftrg_/);
    const fired = await triggerRepo.markTriggerFired(trigger.id);
    expect(fired.lastTriggeredAt).not.toBeNull();
    expect((await triggerRepo.listTriggers("proj_1")).length).toBe(1);

    const pubRepo = createInMemoryPublisherRepository();
    const pub = await pubRepo.createPublisher({
      projectId: "proj_1",
      name: "Feishu Alerts",
      kind: "feishu-webhook",
      events: ["requirement.completed", "node.reviewing"],
      config: { webhookUrl: "https://example.com/hook" }
    });

    const recorded = await pubRepo.recordPublishResult({
      id: pub.id,
      lastResult: "HTTP 200"
    });
    expect(recorded.lastResult).toBe("HTTP 200");
    expect((await pubRepo.listPublishers("proj_1")).length).toBe(1);
  });
});
