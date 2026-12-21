import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: import.meta.dirname });

async function check(filePath, code, expected) {
  const [result] = await eslint.lintText(code, { filePath });
  assert.deepEqual(result.messages.map(item => item.ruleId), expected);
}

test("UI and SDK cannot depend on application internals", async () => {
  await check("packages/ui/src/example.ts", 'import "@forge/db"', ["no-restricted-imports"]);
  await check("packages/sdk/src/example.ts", 'import "@forge/forge"', ["no-restricted-imports"]);
  await check("packages/sdk/src/example.ts", 'import "../../db/src/index.js"', ["forge/workspace-imports"]);
  await check("packages/sdk/src/example.ts", 'import "@forge/core"', []);
});

test("shared code stays independent and features use public entries", async () => {
  const web = "apps/forge/web/src/";
  const file = web + "features/tasks/parts/example.tsx";
  await check(web + "shared/example.ts", 'export * from "../features/tasks"', ["forge/web-layers"]);
  await check(file, 'import("../../settings/executors")', ["forge/web-layers"]);
  await check(file, 'import "../../settings"', []);
  await check(file, 'import "../board"', []);
});

test("Web controls and system prompts use Forge UI", async () => {
  const file = "apps/forge/web/src/features/tasks/example.tsx";
  for (const tag of ["button", "input", "select", "textarea", "form", "progress", "details", "summary"]) {
    await check(file, `export const Example = () => <${tag} />`, ["no-restricted-syntax"]);
  }
  await check(file, 'export const Hint = () => <span title="Help" />', ["no-restricted-syntax"]);
  await check(file, 'window.confirm("Continue?")', ["no-restricted-syntax"]);
  await check(file, 'export const Example = () => <ForgeButton data-forge-hint="Help" />', []);
});
