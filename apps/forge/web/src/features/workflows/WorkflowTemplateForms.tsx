import {
  ForgeButton,
  ForgeFileInput,
  ForgeForm,
  ForgeInput,
  ForgeNumberInput,
  ForgeSelect,
  ForgeTextarea,
  SegmentedControl
} from "@forge/ui";
import type { Project, Skill } from "@forge/sdk";
import { useState, type ChangeEvent, type FormEvent } from "react";
import type { getMessages } from "../../i18n";
import { createWorkflowSourceFromBuilder, type TemplateBuilderNode } from "./workflow-builder";

type FormProps = {
  t: ReturnType<typeof getMessages>;
  project: Project | null;
  formId?: string;
  onSubmit: (source: string, projectId?: string) => Promise<void>;
};

export function WorkflowScope({ t, project, shared, onChange }: Pick<FormProps, "t" | "project"> & {
  shared: boolean; onChange: (shared: boolean) => void;
}) {
  return <div className="forge-form-secondary workflow-save-scope">
    <div className="forge-form-section-head">
      <span className="forge-form-section-title">{t.workbench.scope}</span>
      <span className="forge-form-section-tag">
        {shared ? t.workbench.globalScope : t.workbench.projectScope}
      </span>
    </div>
    <label>
      <ForgeSelect value={shared ? "global" : "project"} aria-label={t.workbench.scope}
        onChange={event => onChange(event.target.value === "global")}>
        <option disabled={!project?.workspacePath} value="project">{t.workbench.projectScope}</option>
        <option value="global">{t.workbench.globalScope}</option>
      </ForgeSelect>
    </label>
    <span className="form-helper">
      {!project
        ? t.workbench.noProjectScope
        : !project.workspacePath
          ? t.workbench.noDirectory
          : null}{" "}
      {shared ? "~/.forge/workflows/" : project?.workspacePath + "/.forge/workflows/"}
    </span>
  </div>;
}

function useWorkflowScope(t: FormProps["t"], project: FormProps["project"]) {
  const [shared, setShared] = useState(!project?.workspacePath);
  return {
    scope: <WorkflowScope project={project} t={t} shared={shared} onChange={setShared} />,
    projectId: shared ? undefined : project?.id
  };
}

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

function selectDistinctSkills(skills: Skill[], projectId?: string | null): Skill[] {
  const rank = (skill: Skill) =>
    skill.origin === "workspace" ? 3 : projectId && skill.projectId === projectId ? 2 : 1;
  const byRef = new Map<string, Skill>();
  for (const skill of skills) {
    const existing = byRef.get(skill.ref);
    if (!existing || rank(skill) > rank(existing)) {
      byRef.set(skill.ref, skill);
    }
  }
  return [...byRef.values()];
}

export function WorkflowBuilderForm({
  t, onSubmit, builder, skills, project, formId
}: FormProps & {
  builder: ReturnType<typeof useWorkflowBuilder>;
  skills: Skill[];
}) {
  const {
    builderWorkflowName, setBuilderWorkflowName, builderNodes,
    addBuilderNode, updateBuilderNode, removeBuilderNode
  } = builder;

  const { scope, projectId } = useWorkflowScope(t, project);
  const selectableSkills = selectDistinctSkills(skills, project?.id);

  function handleCreateWorkflowFromBuilder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSubmit(createWorkflowSourceFromBuilder(builderWorkflowName, builderNodes, selectableSkills), projectId);
  }

  return (
    <ForgeForm id={formId} className="forge-dialog-form" onSubmit={handleCreateWorkflowFromBuilder}>
      <div className="forge-form-primary">
        <label className="forge-form-primary-field">
          {t.templatePage.builderNameLabel}
          <ForgeInput
            autoFocus
            minLength={1}
            onChange={(event) => setBuilderWorkflowName(event.target.value)}
            required
            value={builderWorkflowName}
          />
          <span className="form-helper template-builder-helper">
            {t.templatePage.builderNameHelp}
          </span>
        </label>
      </div>
      <div className="template-builder-panel">
        <div className="section-heading-with-action">
          <div>
            <p className="template-builder-title">
              {t.templatePage.builderNodesTitle}
            </p>
            <p>{t.templatePage.createDescription}</p>
          </div>
          <ForgeButton
            variant="secondary"
            onClick={addBuilderNode}
            type="button"
          >
            {t.templatePage.addWorkflowNode}
          </ForgeButton>
        </div>
        <div className="template-builder-node-list">
          {builderNodes.map((node, index) => (
            <article className="template-builder-node" key={index}>
              <div className="template-builder-node-heading">
                <strong>{String(index + 1).padStart(2, "0")}</strong>
                <ForgeButton
                  variant="secondary"
                  disabled={builderNodes.length <= 1}
                  onClick={() => removeBuilderNode(index)}
                  type="button"
                >
                  {t.templatePage.removeWorkflowNode}
                </ForgeButton>
              </div>
              <div className="template-builder-grid">
                <label>
                  {t.templatePage.builderNodeIdLabel}
                  <ForgeInput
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
                  <ForgeInput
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
                  <ForgeSelect
                    onChange={(event) =>
                      updateBuilderNode(index, { skillRef: event.target.value })
                    }
                    value={node.skillRef}
                  >
                    <option value="">{t.templatePage.builderNoSkill}</option>
                    {selectableSkills.map((skill) => (
                      <option key={skill.id} value={skill.ref}>
                        {skill.name}
                      </option>
                    ))}
                  </ForgeSelect>
                  <span className="form-helper template-builder-helper">
                    {t.templatePage.builderSkillHelp}
                  </span>
                </label>
                <label>
                  {t.templatePage.builderOutputLabel}
                  <ForgeInput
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
                  <ForgeNumberInput
                    min={0}
                    onChange={(event) =>
                      updateBuilderNode(index, {
                        maxRetries: Number(event.target.value)
                      })
                    }
                    required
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
      {scope}
      {!formId ? (
        <ForgeButton variant="ember" type="submit">{t.templatePage.createWorkflow}</ForgeButton>
      ) : null}
    </ForgeForm>
  );
}

export function WorkflowImportForm({ t, onSubmit, project, initialSource, formId }: FormProps & { initialSource: string }) {
  const { scope, projectId } = useWorkflowScope(t, project);
  const [workflowSource, setWorkflowSource] = useState(initialSource);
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
    void onSubmit(workflowSource, projectId);
  }

  return (
    <ForgeForm id={formId} className="forge-dialog-form" onSubmit={handleImportWorkflow}>
      <div className="forge-form-primary">
        <SegmentedControl<"source" | "file">
          aria-label={t.templatePage.importModeLabel}
          value={workflowImportMode}
          onChange={setWorkflowImportMode}
          options={[
            { value: "source", label: t.templatePage.importModeSource },
            { value: "file", label: t.templatePage.importModeFile }
          ]}
        />
        <label className="forge-form-primary-field">
          {workflowImportMode === "file"
            ? t.templatePage.fileSourceLabel
            : t.setup.workflowSourceLabel}
          {workflowImportMode === "file" ? (
            <ForgeFileInput
              accept=".wf,.yaml,.yml,text/yaml,text/plain"
              data-testid="workflow-file-input"
              onChange={handleWorkflowFileUpload}
            />
          ) : null}
          <ForgeTextarea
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
          <p className="forge-form-primary-help">{t.templatePage.fileSourceHelp}</p>
        ) : null}
      </div>
      {scope}
      {!formId ? (
        <ForgeButton variant="ember" type="submit">{t.setup.importWorkflowTemplate}</ForgeButton>
      ) : null}
    </ForgeForm>
  );
}
