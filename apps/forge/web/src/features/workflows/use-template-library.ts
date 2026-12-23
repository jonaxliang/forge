import { useState } from "react";
import type { WorkflowFile, WorkflowFileMetadata } from "@forge/sdk";
import type { StatusMessage } from "../../shared/components/Feedback";
import { useWorkflowBuilder } from "./WorkflowTemplateForms";
import { defaultWorkflowTemplates } from "./default-workflow-templates";
import {
  isTaskWorkflowTemplate,
  getVisibleWorkflowTemplates,
  isDuplicateDefaultWorkflowTemplate
} from "./templates";

export function useTemplateLibrary(
  initialWorkflowFiles: WorkflowFileMetadata[],
  initialPreviewWorkflowId: string,
  initialEditingWorkflowId: string
) {
  const workflowBuilder = useWorkflowBuilder();
  const [copySource, setCopySource] = useState("");
  const [selectedPreviewWorkflowId, setSelectedPreviewWorkflowId] = useState(
    initialPreviewWorkflowId
  );
  const [workflowPreview, setWorkflowPreview] = useState<WorkflowFile | null>(
    null
  );
  const [workflowFiles, setWorkflowFiles] =
    useState<WorkflowFileMetadata[]>(initialWorkflowFiles);
  const [editedWorkflowNames, setEditedWorkflowNames] = useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      initialWorkflowFiles.map((workflowFile) => [
        workflowFile.id,
        workflowFile.name
      ])
    )
  );
  const [editingWorkflowId, setEditingWorkflowId] = useState(
    initialEditingWorkflowId
  );
  const [workflowImportStatus, setWorkflowImportStatus] =
    useState<StatusMessage>({
      kind: "status",
      key: "workflowIdle"
    });

  const visibleStoredWorkflowTemplates = getVisibleWorkflowTemplates(
    workflowFiles
  ).filter((workflowFile) => !isDuplicateDefaultWorkflowTemplate(workflowFile));
  const visibleWorkflowTemplateCount =
    defaultWorkflowTemplates.length + visibleStoredWorkflowTemplates.length;

  const visibleWorkflowNodeCount =
    defaultWorkflowTemplates.reduce(
      (total, template) => total + template.workflow.nodes.length,
      0
    ) +
    visibleStoredWorkflowTemplates.reduce(
      (total, workflowFile) => total + workflowFile.nodeCount,
      0
    );
  const taskWorkflowFiles = workflowFiles.filter(isTaskWorkflowTemplate);

  return {
    copySource, setCopySource, workflowBuilder, workflowFiles, setWorkflowFiles, workflowPreview, setWorkflowPreview,
    selectedPreviewWorkflowId, setSelectedPreviewWorkflowId, editedWorkflowNames,
    setEditedWorkflowNames, editingWorkflowId, setEditingWorkflowId, workflowImportStatus,
    setWorkflowImportStatus, visibleStoredWorkflowTemplates, visibleWorkflowTemplateCount,
    visibleWorkflowNodeCount, taskWorkflowFiles
  };
}
