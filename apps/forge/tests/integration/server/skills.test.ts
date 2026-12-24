import { mkdtemp, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { temporaryDirectories } from "./temporary-directories.js";

function createZipArchiveBase64(files: Array<{ content: string; path: string }>) {
  let offset = 0;
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];

  for (const file of files) {
    const fileName = Buffer.from(file.path);
    const content = Buffer.from(file.content);
    const localHeaderOffset = offset;
    const localHeader = Buffer.alloc(30);

    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(0, 10);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(content.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(fileName.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, fileName, content);
    offset += localHeader.length + fileName.length + content.length;

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(0, 12);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(content.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(fileName.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localHeaderOffset, 42);
    centralParts.push(centralHeader, fileName);
  }

  const centralDirectoryOffset = offset;
  const centralDirectorySize = centralParts.reduce(
    (total, part) => total + part.length,
    0
  );
  const endOfCentralDirectory = Buffer.alloc(22);

  endOfCentralDirectory.writeUInt32LE(0x06054b50, 0);
  endOfCentralDirectory.writeUInt16LE(0, 4);
  endOfCentralDirectory.writeUInt16LE(0, 6);
  endOfCentralDirectory.writeUInt16LE(files.length, 8);
  endOfCentralDirectory.writeUInt16LE(files.length, 10);
  endOfCentralDirectory.writeUInt32LE(centralDirectorySize, 12);
  endOfCentralDirectory.writeUInt32LE(centralDirectoryOffset, 16);
  endOfCentralDirectory.writeUInt16LE(0, 20);

  return Buffer.concat([
    ...localParts,
    ...centralParts,
    endOfCentralDirectory
  ]).toString("base64");
}

describe("Skill API", () => {
  it("uploads and lists Project Skill definitions", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const app = createApp({ skillStorageRoot: storageRoot });

    const response = await app.request("/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: createZipArchiveBase64([
            {
              content:
                "---\nname: code-review\ndescription: Reviews code changes before handoff.\n---\n# Code Review\n\nReview changes for behavioral regressions.",
              path: "SKILL.md"
            }
          ]),
          name: "code-review.zip"
        },
        projectId: "proj_test"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(201);
    const responseBody = await response.json();

    expect(responseBody).toMatchObject({
      skill: {
        body: "# Code Review\n\nReview changes for behavioral regressions.",
        description: "Reviews code changes before handoff.",
        files: [
          {
            path: "SKILL.md"
          }
        ],
        name: "code-review",
        projectId: "proj_test",
        ref: "skill:code-review",
        sourceConfigured: false
      }
    });
    expect(JSON.stringify(responseBody)).not.toContain(storageRoot);
    await expect(
      readFile(join(storageRoot, "proj_test", "code-review", "SKILL.md"), "utf8")
    ).resolves.toContain("Review changes for behavioral regressions.");

    const listResponse = await app.request("/api/skills?projectId=proj_test");

    expect(listResponse.status).toBe(200);
    await expect(listResponse.json()).resolves.toMatchObject({
      skills: [
        {
          name: "code-review",
          projectId: "proj_test",
          ref: "skill:code-review",
          sourceConfigured: false
        }
      ]
    });
  });

  it("lists only system and selected Project Skill definitions", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const app = createApp({ skillStorageRoot: storageRoot });
    const uploadSkill = (name: string, projectId?: string) =>
      app.request("/api/skills", {
        body: JSON.stringify({
          archive: {
            contentBase64: createZipArchiveBase64([
              {
                content: `---\nname: ${name}\ndescription: ${name} description.\n---\n# ${name}`,
                path: "SKILL.md"
              }
            ]),
            name: `${name}.zip`
          },
          ...(projectId ? { projectId } : {})
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      });

    await uploadSkill("system-skill");
    await uploadSkill("project-skill", "proj_test");
    await uploadSkill("other-project-skill", "proj_other");

    const projectListResponse = await app.request("/api/skills?projectId=proj_test");
    const systemListResponse = await app.request("/api/skills");

    expect(projectListResponse.status).toBe(200);
    await expect(projectListResponse.json()).resolves.toMatchObject({
      skills: [
        { name: "system-skill", projectId: null },
        { name: "project-skill", projectId: "proj_test" }
      ]
    });
    await expect(systemListResponse.json()).resolves.toMatchObject({
      skills: [{ name: "system-skill", projectId: null }]
    });
  });

  it("accepts Skill zip archives with a single top-level folder", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const app = createApp({ skillStorageRoot: storageRoot });

    const response = await app.request("/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: createZipArchiveBase64([
            {
              content:
                "---\nname: folder-skill\ndescription: Loaded from a top-level folder.\n---\n# Folder Skill",
              path: "folder-skill/SKILL.md"
            },
            {
              content: "Folder reference.",
              path: "folder-skill/references/checklist.md"
            }
          ]),
          name: "folder-skill.zip"
        },
        projectId: "proj_test"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      skill: {
        files: [
          {
            path: "SKILL.md"
          },
          {
            path: "references/checklist.md"
          }
        ],
        name: "folder-skill",
        ref: "skill:folder-skill"
      }
    });
    await expect(
      readFile(join(storageRoot, "proj_test", "folder-skill", "SKILL.md"), "utf8")
    ).resolves.toContain("Folder Skill");
  });

  it("imports Skills from GitHub directory URLs", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const fetchSkillSource = async (url: string) => {
      expect(url).toBe(
        "https://codeload.github.com/acme/forge-skills/zip/refs/heads/main"
      );

      return new Response(
        Buffer.from(
          createZipArchiveBase64([
            {
              content:
                "---\nname: github-review\ndescription: Loaded from GitHub.\n---\n# GitHub Review",
              path: "forge-skills-main/code-review/SKILL.md"
            },
            {
              content: "Use repository context.",
              path: "forge-skills-main/code-review/references/context.md"
            }
          ]),
          "base64"
        ),
        { status: 200 }
      );
    };
    const app = createApp({ fetchSkillSource, skillStorageRoot: storageRoot });

    const response = await app.request("/api/skills", {
      body: JSON.stringify({
        projectId: "proj_test",
        sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      skill: {
        description: "Loaded from GitHub.",
        files: [
          {
            path: "SKILL.md"
          },
          {
            path: "references/context.md"
          }
        ],
        name: "github-review",
        ref: "skill:github-review",
        sourceConfigured: true
      }
    });
    await expect(
      readFile(join(storageRoot, "proj_test", "github-review", "SKILL.md"), "utf8")
    ).resolves.toContain("GitHub Review");
  });

  it("updates a linked Skill from its saved source URL", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    let fetchCount = 0;
    const fetchSkillSource = async (url: string) => {
      expect(url).toBe(
        "https://codeload.github.com/acme/forge-skills/zip/refs/heads/main"
      );
      fetchCount += 1;

      return new Response(
        Buffer.from(
          createZipArchiveBase64([
            {
              content:
                fetchCount === 1
                  ? "---\nname: github-review\ndescription: Old GitHub Skill.\n---\n# Old GitHub Review"
                  : "---\nname: github-review\ndescription: Updated GitHub Skill.\n---\n# Updated GitHub Review",
              path: "forge-skills-main/code-review/SKILL.md"
            }
          ]),
          "base64"
        ),
        { status: 200 }
      );
    };
    const app = createApp({ fetchSkillSource, skillStorageRoot: storageRoot });

    const uploadResponse = await app.request("/api/skills", {
      body: JSON.stringify({
        projectId: "proj_test",
        sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const uploadBody = await uploadResponse.json() as {
      skill: { id: string };
    };

    const updateResponse = await app.request(
      `/api/skills/${uploadBody.skill.id}/update-from-source`,
      { method: "POST" }
    );

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      skill: {
        body: "# Updated GitHub Review",
        description: "Updated GitHub Skill.",
        name: "github-review",
        ref: "skill:github-review",
        sourceConfigured: true
      }
    });
    await expect(
      readFile(join(storageRoot, "proj_test", "github-review", "SKILL.md"), "utf8")
    ).resolves.toContain("Updated GitHub Review");
  });

  it("redacts credentials, query strings, and fragments from Skill source URLs", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const fetchSkillSource = async () =>
      new Response(
        "---\nname: secure-review\ndescription: Secure review.\n---\n# Secure Review",
        { headers: { "content-type": "text/markdown" }, status: 200 }
      );
    const app = createApp({ fetchSkillSource, skillStorageRoot: storageRoot });

    const response = await app.request("/api/skills", {
      body: JSON.stringify({
        projectId: "proj_test",
        sourceUrl: "https://alice:secret@example.com/skills/review?token=abc#section"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.skill).toMatchObject({
      name: "secure-review",
      ref: "skill:secure-review",
      sourceConfigured: true,
      sourceUrl: "https://example.com/skills/review"
    });
    expect(JSON.stringify(body)).not.toContain("alice");
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(JSON.stringify(body)).not.toContain("token=abc");

    const zipResponse = await app.request("/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: createZipArchiveBase64([
            {
              content: "---\nname: zip-review\ndescription: Zip review.\n---\n# Zip Review",
              path: "SKILL.md"
            }
          ]),
          name: "zip-review.zip"
        },
        projectId: "proj_test"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const zipBody = await zipResponse.json();
    expect(zipBody.skill).toMatchObject({ sourceConfigured: false, sourceUrl: null });
  });

  it("rejects source updates for uploaded zip Skills", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const app = createApp({ skillStorageRoot: storageRoot });

    const uploadResponse = await app.request("/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: createZipArchiveBase64([
            {
              content:
                "---\nname: zip-skill\ndescription: Zip only.\n---\n# Zip Skill",
              path: "SKILL.md"
            }
          ]),
          name: "zip-skill.zip"
        },
        projectId: "proj_test"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const uploadBody = await uploadResponse.json() as {
      skill: { id: string };
    };

    const updateResponse = await app.request(
      `/api/skills/${uploadBody.skill.id}/update-from-source`,
      { method: "POST" }
    );

    expect(updateResponse.status).toBe(400);
    await expect(updateResponse.json()).resolves.toMatchObject({
      error: expect.stringContaining("source URL")
    });
  });

  it("rejects remote Skill sources that do not include a valid SKILL.md", async () => {
    const fetchSkillSource = async () =>
      new Response(
        Buffer.from(
          createZipArchiveBase64([
            {
              content: "# Missing Skill metadata",
              path: "forge-skills-main/README.md"
            }
          ]),
          "base64"
        ),
        { status: 200 }
      );
    const app = createApp({ fetchSkillSource });

    const response = await app.request("/api/skills", {
      body: JSON.stringify({
        projectId: "proj_test",
        sourceUrl: "https://github.com/acme/forge-skills/archive/refs/heads/main.zip"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("SKILL.md")
    });
  });

  it("deletes uploaded Skill definitions", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "forge-skills-"));
    temporaryDirectories.push(storageRoot);
    const app = createApp({ skillStorageRoot: storageRoot });
    const uploadResponse = await app.request("/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: createZipArchiveBase64([
            {
              content:
                "---\nname: verification\ndescription: Verifies task output.\n---\n# Verification",
              path: "SKILL.md"
            }
          ]),
          name: "verification.zip"
        },
        projectId: "proj_test",
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const uploadBody = await uploadResponse.json() as {
      skill: { id: string };
    };

    const deleteResponse = await app.request(
      `/api/skills/${uploadBody.skill.id}`,
      { method: "DELETE" }
    );

    expect(deleteResponse.status).toBe(204);
    await expect(
      stat(join(storageRoot, "proj_test", "verification"))
    ).rejects.toThrow();
    await expect(
      (await app.request("/api/skills?projectId=proj_test")).json()
    ).resolves.toEqual({ skills: [] });
  });

  it("rejects uploads that do not include a valid SKILL.md", async () => {
    const app = createApp();

    const response = await app.request("/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: createZipArchiveBase64([
            { content: "# Missing metadata", path: "README.md" }
          ]),
          name: "invalid-skill.zip"
        },
        projectId: "proj_test"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("SKILL.md")
    });
  });
});
