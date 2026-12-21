import type {
  NodeRun, Requirement, Task, WorkflowRun
} from "@forge/db";

export type RealtimeEvent =
  | { type: "instance.changed" }
  | { type: "workspace.updated" }
  | { type: "automation.updated"; projectId: string }
  | {
      task: Task;
      type: "task.created" | "task.updated" | "task.restored";
    }
  | {
      type: "task.deleted";
      taskId: string;
    }
  | {
      taskIds: string[];
      type: "tasks.deleted";
      requirementId: string;
    }
  | {
      requirement: Requirement;
      type: "requirement.updated";
    }
  | {
      type: "workflowRun.created" | "workflowRun.updated";
      workflowRun: WorkflowRun;
    }
  | {
      nodeRun: NodeRun;
      type: "nodeRun.created" | "nodeRun.updated";
      workflowRun: WorkflowRun | null;
    };

type RealtimeEventListener = (event: RealtimeEvent) => void;

function encodeSseEvent(event: RealtimeEvent) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export function createRealtimeEventHub(onPublish?: RealtimeEventListener) {
  const listeners = new Set<RealtimeEventListener>();

  return {
    createStream(signal?: AbortSignal) {
      let cleanup = () => {};

      return new ReadableStream<Uint8Array>({
        cancel() {
          cleanup();
        },
        start(controller) {
          const encoder = new TextEncoder();
          let closed = false;
          const write = (message: string) => {
            if (!closed) {
              controller.enqueue(encoder.encode(message));
            }
          };
          const listener: RealtimeEventListener = (event) => {
            write(encodeSseEvent(event));
          };
          const heartbeat = setInterval(() => {
            write(`: heartbeat ${Date.now()}\n\n`);
          }, 15000);

          cleanup = () => {
            if (closed) {
              return;
            }

            closed = true;
            clearInterval(heartbeat);
            listeners.delete(listener);
            signal?.removeEventListener("abort", cleanup);
          };

          listeners.add(listener);
          signal?.addEventListener("abort", cleanup, { once: true });
          write(": connected\n\n");
        }
      });
    },
    publish(event: RealtimeEvent) {
      if (event.type !== "instance.changed") onPublish?.(event);
      for (const listener of listeners) {
        listener(event);
      }
    }
  };
}
