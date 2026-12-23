import { parseWorkflowFile, readLegacyWorkflowScope, type WorkflowFile } from "@forge/core";
import type { WorkflowFileMetadata, WorkflowFileRepository } from "@forge/db";
import type { Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";

const importWorkflowFileSchema = z.object({
  source: z.string().trim().min(1),
  projectId: z.string().trim().min(1).nullable().optional(),
  templateType: z.enum(["builtin", "custom"]).optional()
});

const updateWorkflowFileSchema = z.object({
  name: z.string().trim().min(1)
});

function deduplicateWorkflowName(baseName: string, existingNames: string[]) {
  const trimmedBaseName = baseName.trim();
  const usedNames = new Set(existingNames.map((name) => name.trim()));

  if (!usedNames.has(trimmedBaseName)) {
    return trimmedBaseName;
  }

  let suffix = 2;
  let candidateName = `${trimmedBaseName} ${suffix}`;

  while (usedNames.has(candidateName)) {
    suffix += 1;
    candidateName = `${trimmedBaseName} ${suffix}`;
  }

  return candidateName;
}

const baseWorkflowTemplateSemanticKeyByName: Record<string, string> = {
  "autonomous research plan": "research-analysis",
  "code implementation": "software-task",
  "creative writing requirement": "creative-writing-task",
  "creative writing task": "creative-writing-task",
  "human approval": "review-approval",
  "research & writing requirement": "research-writing-task",
  "research & writing task": "research-writing-task",
  "research analysis": "research-analysis",
  "software change task": "software-task",
  "travel guide coding test": "travel-guide-coding-test",
  "writing review": "writing-editing",
  "代码编写模板": "software-task",
  "创意写作拆解模板": "creative-writing-task",
  "创意写作模板": "creative-writing-task",
  "调研分析模板": "research-analysis",
  "调研写作拆解模板": "research-writing-task",
  "调研写作模板": "research-writing-task",
  "评审审批模板": "review-approval",
  "写作编辑模板": "writing-editing",
  "旅行攻略模板": "travel-guide-coding-test",
  "旅行指南编写测试模板": "travel-guide-coding-test",
  "自主测试任务完成": "travel-guide-coding-test"
};
const baseWorkflowTemplateDisplayNameBySemanticKey: Record<string, string> = {
  "creative-writing-task": "创意写作模板",
  "research-analysis": "调研分析模板",
  "research-writing-task": "调研写作模板",
  "review-approval": "评审审批模板",
  "software-task": "代码编写模板",
  "travel-guide-coding-test": "旅行攻略模板",
  "writing-editing": "写作编辑模板"
};
const baseWorkflowTemplateSourceBySemanticKey: Record<string, string> = {
  "travel-guide-coding-test": `name: "旅行攻略模板"
version: "1.1"
inputs:
  - id: task
    type: task
    required: true
skills:
  - id: destination-research
    ref: skill:destination-research
  - id: itinerary-design
    ref: skill:itinerary-design
  - id: local-context
    ref: skill:local-context
  - id: editorial-review
    ref: skill:editorial-review
agents:
  - id: researcher
    role: travel-researcher
  - id: planner
    role: itinerary-planner
  - id: editor
    role: travel-editor
artifacts:
  - id: trip-brief
    type: markdown
    path: trip-brief.md
  - id: itinerary
    type: markdown
    path: itinerary.md
  - id: local-notes
    type: markdown
    path: local-notes.md
  - id: guide
    type: markdown
    path: travel-guide.md
nodes:
  - id: clarify-trip
    type: travel-requirement-brief
    description: Extract destination, traveler profile, dates, budget, pace, constraints, and open questions.
    uses:
      - skill:destination-research
    inputs:
      - task
    instruction:
      text: |
        从 Task 中提取旅行攻略需求，至少覆盖目的地、出行天数、出行人群、预算范围、旅行节奏、兴趣偏好、禁忌或限制条件。
        如果信息缺失，列出必须追问的问题；如果信息足够，给出可直接用于规划的旅行需求简报。
    outputs:
      - artifact: trip-brief
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Trip brief captures destination, duration, traveler profile, budget, pace, interests, and constraints.
        - Missing information is called out as explicit questions instead of being silently invented.
      retryInstruction: 补齐旅行需求简报中的目的地、天数、预算、偏好或限制条件。
  - id: design-itinerary
    type: itinerary-design
    dependsOn: clarify-trip
    uses:
      - skill:itinerary-design
    inputs:
      - artifact:trip-brief
    instruction:
      text: |
        基于旅行需求简报设计每日行程。每一天都要包含上午、下午、晚上安排，说明路线顺序、交通方式、预计耗时、餐饮建议和备选方案。
        行程要避免来回折返，强度要匹配旅行节奏，并标出需要提前预约或购票的项目。
    outputs:
      - artifact: itinerary
    exit:
      maxRetries: 2
      review: model
      criteria:
        - Daily itinerary is ordered by geography and time of day.
        - Each day includes transport, estimated duration, meal suggestions, and backup options.
        - Reservation or ticketing needs are visible.
      retryInstruction: 调整每日行程，让路线更顺、时间更可信，并补齐交通、餐饮和备选方案。
  - id: localize-guide
    type: local-travel-notes
    dependsOn: design-itinerary
    uses:
      - skill:local-context
    inputs:
      - artifact:trip-brief
      - artifact:itinerary
    instruction:
      text: |
        为行程补充当地化信息：交通卡或打车建议、住宿区域选择、预算拆分、餐厅和小吃、文化礼仪、安全风险、天气和装备提醒。
        内容必须服务于这份具体行程，不要写泛泛的城市介绍。
    outputs:
      - artifact: local-notes
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Local notes cover transport, lodging areas, budget, food, etiquette, safety, weather, and packing.
        - Advice is specific to the itinerary rather than generic destination copy.
      retryInstruction: 补齐交通、住宿、预算、餐饮、文化礼仪、安全和装备提醒，并删除泛泛介绍。
  - id: polish-guide
    type: travel-guide-draft
    dependsOn:
      - design-itinerary
      - localize-guide
    uses:
      - skill:editorial-review
    inputs:
      - artifact:trip-brief
      - artifact:itinerary
      - artifact:local-notes
    instruction:
      text: |
        输出一份可直接交付给用户的旅行攻略。结构包括：概览、适合人群、行前准备、每日行程、预算与交通、餐饮推荐、风险提醒、可替换方案。
        语气要具体、克制、可执行；不要承诺未经验证的价格或营业时间，无法确定的信息要标注为需二次确认。
    outputs:
      - artifact: guide
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Final guide is organized, actionable, and ready for a traveler to use.
        - Uncertain prices, opening hours, or seasonal details are marked for confirmation.
        - The guide preserves constraints from the trip brief and does not introduce unsupported assumptions.
      retryInstruction: 重写旅行攻略，使结构完整、建议可执行，并标注需要二次确认的信息。
`
};
const baseWorkflowTemplateBySemanticKey = new Map(
  Object.entries(baseWorkflowTemplateSourceBySemanticKey).map(
    ([semanticKey, source]) => [semanticKey, parseWorkflowFile(source)]
  )
);

function normalizeBaseWorkflowTemplateName(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+\d+$/, "");
}

function parseStoredWorkflowDefinition(definition: string): WorkflowFile | null {
  try {
    const parsed = JSON.parse(definition) as WorkflowFile;

    if (
      typeof parsed.name !== "string" ||
      !Array.isArray(parsed.nodes)
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function isLegacyRequirementWorkflowDefinition(definition: string) {
  return readLegacyWorkflowScope(definition) === "requirement";
}

function getBaseWorkflowTemplateSemanticKey(workflowFile: WorkflowFileMetadata) {
  if (workflowFile.projectId || workflowFile.filename) return null;
  const parsedWorkflow = parseStoredWorkflowDefinition(workflowFile.definition);
  const names = [workflowFile.name, parsedWorkflow?.name ?? ""];

  for (const name of names) {
    const key =
      baseWorkflowTemplateSemanticKeyByName[
        normalizeBaseWorkflowTemplateName(name)
      ];

    if (key) {
      return key;
    }
  }

  return "";
}

function selectWorkflowFileToKeep(
  currentWorkflowFile: WorkflowFileMetadata,
  candidateWorkflowFile: WorkflowFileMetadata
) {
  if (candidateWorkflowFile.nodeCount !== currentWorkflowFile.nodeCount) {
    return candidateWorkflowFile.nodeCount > currentWorkflowFile.nodeCount
      ? candidateWorkflowFile
      : currentWorkflowFile;
  }

  return candidateWorkflowFile.createdAt < currentWorkflowFile.createdAt
    ? candidateWorkflowFile
    : currentWorkflowFile;
}

async function deleteDuplicateBaseWorkflowTemplates(
  workflowFiles: WorkflowFileRepository, projectId?: string
) {
  const existingWorkflowFiles = await workflowFiles.listWorkflowFileMetadata(projectId);
  const keptWorkflowFileBySemanticKey = new Map<string, WorkflowFileMetadata>();
  const duplicateWorkflowFileIds = new Set<string>();

  for (const workflowFile of existingWorkflowFiles) {
    const semanticKey = getBaseWorkflowTemplateSemanticKey(workflowFile);

    if (!semanticKey) {
      continue;
    }

    const currentWorkflowFile = keptWorkflowFileBySemanticKey.get(semanticKey);

    if (!currentWorkflowFile) {
      keptWorkflowFileBySemanticKey.set(semanticKey, workflowFile);
      continue;
    }

    const workflowFileToKeep = selectWorkflowFileToKeep(
      currentWorkflowFile,
      workflowFile
    );
    const workflowFileToDelete =
      workflowFileToKeep.id === currentWorkflowFile.id
        ? workflowFile
        : currentWorkflowFile;

    keptWorkflowFileBySemanticKey.set(semanticKey, workflowFileToKeep);
    duplicateWorkflowFileIds.add(workflowFileToDelete.id);
  }

  if (!keptWorkflowFileBySemanticKey.size) return existingWorkflowFiles;

  await Promise.all(
    [...duplicateWorkflowFileIds].map((workflowFileId) =>
      workflowFiles.deleteWorkflowFileMetadata(workflowFileId)
    )
  );

  await Promise.all(
    [...keptWorkflowFileBySemanticKey.entries()].map(
      ([semanticKey, workflowFile]) => {
        const displayName = baseWorkflowTemplateDisplayNameBySemanticKey[semanticKey];
        const workflow = baseWorkflowTemplateBySemanticKey.get(semanticKey);

        if (!displayName) {
          return Promise.resolve();
        }

        if (!workflow && workflowFile.name === displayName) {
          return Promise.resolve();
        }

        return workflowFiles.updateWorkflowFileMetadata({
          ...(workflow
            ? {
                definition: JSON.stringify({ ...workflow, scope: "task" }),
                nodeCount: workflow.nodes.length
              }
            : {}),
          id: workflowFile.id,
          name: displayName
        });
      }
    )
  );

  return (await workflowFiles.listWorkflowFileMetadata(projectId)).map((workflowFile) =>
    getBaseWorkflowTemplateSemanticKey(workflowFile)
      ? { ...workflowFile, templateType: "builtin" as const }
      : workflowFile
  );
}

export function registerWorkflowFileRoutes(api: Hono, workflowFiles: WorkflowFileRepository) {
  api.get("/workflow-files", async (c) => {
    const metadata = await deleteDuplicateBaseWorkflowTemplates(workflowFiles, c.req.query("projectId"));

    return c.json({
      workflowFiles: metadata.filter(
        (workflowFile) =>
          (!workflowFile.projectId || workflowFile.projectId === c.req.query("projectId")) &&
          !isLegacyRequirementWorkflowDefinition(workflowFile.definition)
      )
    });
  });

  api.post("/workflow-files/import", async (c) => {
    const payload = importWorkflowFileSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid workflow import payload" }, 400);
    }

    try {
      if (readLegacyWorkflowScope(payload.data.source) === "requirement") {
        throw new Error("Requirement-scoped Workflow Files are no longer supported");
      }

      const workflowScope = readLegacyWorkflowScope(payload.data.source);
      if (workflowScope !== null && workflowScope !== "task") throw new Error("Unsupported workflow scope");
      const projectId = payload.data.projectId ?? undefined;
      if (projectId && payload.data.templateType === "builtin") throw new Error("Built-in templates are read-only");
      const workflow = parseWorkflowFile(payload.data.source);
      const existingWorkflowFiles = await workflowFiles.listWorkflowFileMetadata(projectId);
      const workflowName = deduplicateWorkflowName(
        workflow.name,
        existingWorkflowFiles.filter(file => (file.projectId ?? undefined) === projectId).map(file => file.name)
      );
      const storedWorkflow = {
        ...workflow,
        scope: "task",
        name: workflowName
      };
      const workflowFile = await workflowFiles.createWorkflowFileMetadata({
        definition: JSON.stringify(storedWorkflow),
        name: storedWorkflow.name,
        nodeCount: storedWorkflow.nodes.length,
        projectId,
        templateType: payload.data.templateType
      });

      return c.json({ workflow: storedWorkflow, workflowFile }, 201);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.patch("/workflow-files/:id", async (c) => {
    const payload = updateWorkflowFileSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid workflow update payload" }, 400);
    }

    try {
      const projectId = c.req.query("projectId");
      const workflowFile = await workflowFiles.getWorkflowFileMetadata(
        c.req.param("id")
      );

      if (!workflowFile || workflowFile.templateType === "snapshot" || (workflowFile.projectId && workflowFile.projectId !== c.req.query("projectId"))) {
        return c.json({ error: "Workflow file was not found" }, 404);
      }

      if (workflowFile.templateType === "builtin") return c.json({ error: "Built-in templates are read-only" }, 403);
      const existingWorkflowFiles = await workflowFiles.listWorkflowFileMetadata(projectId);
      const workflowName = deduplicateWorkflowName(
        payload.data.name,
        existingWorkflowFiles
          .filter(file => file.id !== workflowFile.id && (file.projectId ?? null) === (workflowFile.projectId ?? null))
          .map((existingWorkflowFile) => existingWorkflowFile.name)
      );
      const updatedWorkflowFile = await workflowFiles.updateWorkflowFileMetadata({
        id: workflowFile.id,
        name: workflowName
      });

      return c.json({ workflowFile: updatedWorkflowFile });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });
}
