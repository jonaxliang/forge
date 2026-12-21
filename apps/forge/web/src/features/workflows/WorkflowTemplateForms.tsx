import type { Skill } from "@forge/sdk";
import { useState, type ChangeEvent, type FormEvent } from "react";
import type { getMessages } from "../../i18n";
import { createWorkflowSourceFromBuilder, type TemplateBuilderNode } from "./workflow-builder";

type FormProps = {
  t: ReturnType<typeof getMessages>;
  onSubmit: (source: string) => Promise<void>;
};

export function useWorkflowBuilder() {
  const [builderWorkflowName, setBuilderWorkflowName] = useState("");
  const [builderNodes, setBuilderNodes] = useState<TemplateBuilderNode[]>([
    {
      id: "work",
      maxRetries: 1,
      output: "work.md",
      skillRef: "",
      type: "task-work"
    }
  ]);

  function updateBuilderNode(
    index: number,
    update: Partial<TemplateBuilderNode>
  ) {
    setBuilderNodes((currentNodes) =>
      currentNodes.map((node, nodeIndex) =>
        nodeIndex === index ? { ...node, ...update } : node
      )
    );
  }

  function addBuilderNode() {
    setBuilderNodes((currentNodes) => [
      ...currentNodes,
      {
        id: `node-${currentNodes.length + 1}`,
        maxRetries: 1,
        output: `node-${currentNodes.length + 1}.md`,
        skillRef: "",
        type: "task-work"
      }
    ]);
  }

  function removeBuilderNode(index: number) {
    setBuilderNodes((currentNodes) =>
      currentNodes.length <= 1
        ? currentNodes
        : currentNodes.filter((_, nodeIndex) => nodeIndex !== index)
    );
  }

  return {
    builderWorkflowName, setBuilderWorkflowName, builderNodes,
    addBuilderNode, updateBuilderNode, removeBuilderNode
  };
}

export function WorkflowBuilderForm({
  t, onSubmit, builder, skills
}: FormProps & {
  builder: ReturnType<typeof useWorkflowBuilder>;
  skills: Skill[];
}) {
  const {
    builderWorkflowName, setBuilderWorkflowName, builderNodes,
    addBuilderNode, updateBuilderNode, removeBuilderNode
  } = builder;

  function handleCreateWorkflowFromBuilder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSubmit(createWorkflowSourceFromBuilder(builderWorkflowName, builderNodes, skills));
  }

  return (
    <form className="stack-form" onSubmit={handleCreateWorkflowFromBuilder}>
      <label>
        {t.templatePage.builderNameLabel}
        <input
          minLength={1}
          onChange={(event) => setBuilderWorkflowName(event.target.value)}
          required
          value={builderWorkflowName}
        />
        <span className="form-helper template-builder-helper">
          {t.templatePage.builderNameHelp}
        </span>
      </label>
      <div className="template-builder-panel">
        <div className="section-heading-with-action">
          <div>
            <p className="template-builder-title">
              {t.templatePage.builderNodesTitle}
            </p>
            <p>{t.templatePage.createDescription}</p>
          </div>
          <button
            className="button-secondary"
            onClick={addBuilderNode}
            type="button"
          >
            {t.templatePage.addWorkflowNode}
          </button>
        </div>
        <div className="template-builder-node-list">
          {builderNodes.map((node, index) => (
            <article className="template-builder-node" key={index}>
              <div className="template-builder-node-heading">
                <strong>{String(index + 1).padStart(2, "0")}</strong>
                <button
                  className="button-secondary"
                  disabled={builderNodes.length <= 1}
                  onClick={() => removeBuilderNode(index)}
                  type="button"
                >
                  {t.templatePage.removeWorkflowNode}
                </button>
              </div>
              <div className="template-builder-grid">
                <label>
                  {t.templatePage.builderNodeIdLabel}
                  <input
                    minLength={1}
                    onChange={(event) =>
                      updateBuilderNode(index, { id: event.target.value })
                    }
                    required
                    value={node.id}
                  />
                  <span className="form-helper template-builder-helper">
                    {t.templatePage.builderNodeIdHelp}
                  </span>
                </label>
                <label>
                  {t.templatePage.builderNodeTypeLabel}
                  <input
                    minLength={1}
                    onChange={(event) =>
                      updateBuilderNode(index, { type: event.target.value })
                    }
                    required
                    value={node.type}
                  />
                  <span className="form-helper template-builder-helper">
                    {t.templatePage.builderNodeTypeHelp}
                  </span>
                </label>
                <label>
                  {t.templatePage.builderSkillLabel}
                  <select
                    onChange={(event) =>
                      updateBuilderNode(index, { skillRef: event.target.value })
                    }
                    value={node.skillRef}
                  >
                    <option value="">{t.templatePage.builderNoSkill}</option>
                    {skills.map((skill) => (
                      <option key={skill.id} value={skill.ref}>
                        {skill.name}
                      </option>
                    ))}
                  </select>
                  <span className="form-helper template-builder-helper">
                    {t.templatePage.builderSkillHelp}
                  </span>
                </label>
                <label>
                  {t.templatePage.builderOutputLabel}
                  <input
                    minLength={1}
                    onChange={(event) =>
                      updateBuilderNode(index, { output: event.target.value })
                    }
                    required
                    value={node.output}
                  />
                  <span className="form-helper template-builder-helper">
                    {t.templatePage.builderOutputHelp}
                  </span>
                </label>
                <label>
                  {t.templatePage.builderRetriesLabel}
                  <input
                    min={0}
                    onChange={(event) =>
                      updateBuilderNode(index, {
                        maxRetries: Number(event.target.value)
                      })
                    }
                    required
                    type="number"
                    value={node.maxRetries}
                  />
                  <span className="form-helper template-builder-helper">
                    {t.templatePage.builderRetriesHelp}
                  </span>
                </label>
              </div>
            </article>
          ))}
        </div>
      </div>
      <button type="submit">{t.templatePage.createWorkflow}</button>
    </form>
  );
}

export function WorkflowImportForm({ t, onSubmit }: FormProps) {
  const [workflowSource, setWorkflowSource] = useState("");
  const [workflowImportMode, setWorkflowImportMode] =
    useState<"source" | "file">("source");

  async function handleWorkflowFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    setWorkflowImportMode("file");
    setWorkflowSource(await file.text());
  }

  function handleImportWorkflow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSubmit(workflowSource);
  }

  return (
    <form className="stack-form" onSubmit={handleImportWorkflow}>
        <div
          className="template-import-modes template-import-modes-compact"
          aria-label={t.templatePage.importModeLabel}
        >
          <button
            aria-pressed={workflowImportMode === "source"}
            className="button-secondary"
            onClick={() => setWorkflowImportMode("source")}
            type="button"
          >
            {t.templatePage.importModeSource}
          </button>
          <button
            aria-pressed={workflowImportMode === "file"}
            className="button-secondary"
            onClick={() => setWorkflowImportMode("file")}
            type="button"
          >
            {t.templatePage.importModeFile}
          </button>
        </div>
      <label>
        {workflowImportMode === "file"
          ? t.templatePage.fileSourceLabel
          : t.setup.workflowSourceLabel}
        {workflowImportMode === "file" ? (
          <input
            accept=".wf,.yaml,.yml,text/yaml,text/plain"
            data-testid="workflow-file-input"
            onChange={handleWorkflowFileUpload}
            type="file"
          />
        ) : null}
        <textarea
          className="workflow-source-editor"
          data-testid="workflow-source-textarea"
          onChange={(event) => {
            setWorkflowImportMode("source");
            setWorkflowSource(event.target.value);
          }}
          required={workflowImportMode !== "file"}
          spellCheck={false}
          value={workflowSource}
        />
      </label>
      {workflowImportMode === "file" ? (
        <p className="form-helper">{t.templatePage.fileSourceHelp}</p>
      ) : null}
      <button type="submit">{t.setup.importWorkflowTemplate}</button>
    </form>
  );
}
