import { createProject, deleteProject, updateProject, type Project } from "@forge/sdk";
import { type FormEvent } from "react";
import { rememberDirectory } from "../features/workspace";
import { getBrowserStorage, saveStoredProjectId } from "./preferences";
import { errorStatus } from "../shared/components/Feedback";
import type { WorkbenchState } from "./useWorkbenchState";
import { readProjectId } from "../features/projects/ProjectIdField";

export function projectActions(
  {
    navigation: { setActiveWorkbenchAction },
    projects: {
      selectedProjectId, setSelectedProjectId, projects, setProjects, projectName, setProjectName,
      projectWorkspacePath, setProjectWorkspacePath, setShowProjectFormWorkspacePicker,
      editedProjectName, setEditedProjectName, setProjectStatus
    },
    settings: { setSkills, setSettingsStatus },
    planning: { setRequirements, setDecompositionResults },
    board: { dispatchTasks }
  }: Pick<WorkbenchState, "navigation" | "projects" | "settings" | "planning" | "board">
) {
  function handleSelectProject(projectId: string) {
    setSelectedProjectId(projectId);
    saveStoredProjectId(getBrowserStorage(), projectId);
  }

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProjectStatus({ kind: "status", key: "creatingProject" });

    try {
      const project = await createProject({
        artifactStorageMode: "local-only",
        dbStrategy: "sqlite",
        name: projectName,
        shortId: readProjectId(event.currentTarget),
        ...(projectWorkspacePath.trim() ? { workspacePath: projectWorkspacePath.trim() } : { createWorkspace: true })
      });
      rememberDirectory(project.workspacePath);

      setProjects((currentProjects) => [...currentProjects, project]);
      handleSelectProject(project.id);
      setProjectName("");
      setProjectWorkspacePath("");
      setShowProjectFormWorkspacePicker(false);
      setActiveWorkbenchAction(null);
      setProjectStatus({
        kind: "named",
        key: "createdProject",
        name: project.name
      });
    } catch (error) {
      setProjectStatus(errorStatus(error, "projectCreationFailed"));
    }
  }

  async function handleSaveProjectName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedProjectId) {
      return;
    }

    setSettingsStatus({ kind: "status", key: "savingSettings" });

    try {
      const updatedProject = await handleRenameProjectById(
        selectedProjectId,
        editedProjectName
      );
      setEditedProjectName(updatedProject.name);
      setSettingsStatus({ kind: "status", key: "settingsSaved" });
    } catch (error) {
      setSettingsStatus(errorStatus(error, "settingsSaveFailed"));
    }
  }

  async function handleCreateProjectByName(
    name: string,
    workspacePath?: string | null,
    shortId?: string
  ): Promise<Project> {
    const project = await createProject({
      artifactStorageMode: "local-only",
      dbStrategy: "sqlite",
      name,
      shortId,
      ...(workspacePath ? { workspacePath } : { createWorkspace: true })
    });
    rememberDirectory(project.workspacePath);

    setProjects((currentProjects) => [...currentProjects, project]);
    handleSelectProject(project.id);
    return project;
  }

  async function handleRenameProjectById(
    projectId: string,
    name: string,
    workspacePath?: string | null,
    createWorkspace = false
  ): Promise<Project> {
    const updatedProject = await updateProject(projectId, {
      name,
      ...(createWorkspace ? { createWorkspace } : { workspacePath })
    });
    if (workspacePath || createWorkspace) rememberDirectory(updatedProject.workspacePath);

    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === updatedProject.id ? updatedProject : project
      )
    );

    if (projectId === selectedProjectId) {
      setEditedProjectName(updatedProject.name);
    }

    return updatedProject;
  }

  async function handleDeleteProjectById(projectId: string): Promise<void> {
    await deleteProject(projectId);

    const remainingProjects = projects.filter((project) => project.id !== projectId);
    setProjects(remainingProjects);
    dispatchTasks({ type: "project.deleted", projectId });
    setRequirements((currentRequirements) =>
      currentRequirements.filter((requirement) => requirement.projectId !== projectId)
    );
    setDecompositionResults((currentResults) =>
      currentResults.filter((result) => result.projectId !== projectId)
    );
    setSkills((currentSkills) =>
      currentSkills.filter((skill) => skill.projectId !== projectId)
    );

    if (selectedProjectId === projectId) {
      const nextProject = remainingProjects[0] ?? null;
      handleSelectProject(nextProject?.id ?? "");
      setEditedProjectName(nextProject?.name ?? "");
    }
  }

  return {
    handleSelectProject, handleCreateProject, handleSaveProjectName, handleRenameProjectById,
    handleCreateProjectByName, handleDeleteProjectById
  };
}
