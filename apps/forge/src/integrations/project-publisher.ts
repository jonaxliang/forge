import type { PublisherEvent, ProjectRepository, PublisherRepository } from "@forge/db";
import { getErrorMessage } from "../shared/errors.js";
import { dispatchPublisher, type PublishFetcher } from "./publishers.js";

export function createProjectPublisher(
  projects: ProjectRepository,
  publishers: PublisherRepository,
  publishFetcher?: PublishFetcher
) {
  return async function dispatchProjectPublishers(input: {
    branchSlug?: string;
    details?: string;
    event: PublisherEvent;
    projectId: string | null;
    summary: string;
    title: string;
  }) {
    if (!input.projectId) {
      return;
    }

    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === input.projectId
    );
    const matchedPublishers = (await publishers.listPublishers(input.projectId)).filter(
      publisher => input.event !== "automation.notification" || publisher.kind !== "github-pr"
    ).filter(
      (publisher) => publisher.enabled && publisher.events.includes(input.event)
    );

    for (const publisher of matchedPublishers) {
      try {
        const result = await dispatchPublisher(
          publisher,
          {
            branchSlug: input.branchSlug,
            details: input.details,
            event: input.event,
            projectId: input.projectId,
            projectName: project?.name,
            summary: input.summary,
            title: input.title,
            workspacePath: project?.workspacePath ?? null
          },
          { fetchImpl: publishFetcher }
        );
        await publishers.recordPublishResult({
          id: publisher.id,
          lastError: null,
          lastResult: result.result
        });
      } catch (error) {
        await publishers.recordPublishResult({
          id: publisher.id,
          lastError: getErrorMessage(error),
          lastResult: null
        });
      }
    }
  };
}
