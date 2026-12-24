import { apiUrl } from "./http.js";
import type {
  CreateExtensionRegistrationRequest,
  ExtensionRegistration,
  ExtensionRegistrationKind,
  ExtensionRegistrationResponse,
  ListExtensionsResponse,
  UpdateExtensionRegistrationRequest
} from "../types/index.js";

export async function listExtensions(
  projectId: string,
  kind?: ExtensionRegistrationKind,
  baseUrl = ""
): Promise<ExtensionRegistration[]> {
  const query = new URLSearchParams({ projectId });
  if (kind) query.set("kind", kind);
  const response = await fetch(apiUrl(baseUrl, `/extensions?${query.toString()}`));

  if (!response.ok) {
    throw new Error(`Extension list failed with status ${response.status}`);
  }

  const body = (await response.json()) as ListExtensionsResponse;
  return body.extensions;
}

export async function createExtension(
  input: CreateExtensionRegistrationRequest,
  baseUrl = ""
): Promise<ExtensionRegistration> {
  const response = await fetch(apiUrl(baseUrl, "/extensions"), {
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Extension registration failed");
  }

  const body = (await response.json()) as ExtensionRegistrationResponse;
  return body.extension;
}

export async function updateExtension(
  id: string,
  input: UpdateExtensionRegistrationRequest,
  baseUrl = ""
): Promise<ExtensionRegistration> {
  const response = await fetch(apiUrl(baseUrl, `/extensions/${id}`), {
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Extension update failed");
  }

  const body = (await response.json()) as ExtensionRegistrationResponse;
  return body.extension;
}

export async function deleteExtension(
  id: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/extensions/${id}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Extension deletion failed");
  }
}
