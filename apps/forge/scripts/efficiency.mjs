import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { getLocalCliPreset, goalStrategy } from "@forge/core";
import { createApp } from "../dist/app.js";
import { executeLocalCliPrompt } from "../dist/execution/local-cli-runner.js";

const [mode = "smoke", arg, caseId] = process.argv.slice(2);
const compareStrategy = mode === "dsh";
const model = compareStrategy ? undefined : arg;
const filter = compareStrategy ? arg ?? "read-count,copy-week,code-count" : caseId;
if (!["smoke", "codex", "claude", "dsh"].includes(mode) ||
    (!compareStrategy && mode !== "smoke" && !/^[\w.][\w./:-]*$/.test(model ?? ""))) {
  throw new Error("Usage: efficiency.mjs smoke | (codex|claude) MODEL [case-id] | dsh [case-ids] [--on-first|--three-way]");
}
const presetId = mode === "smoke" ? "codex" : mode;
const load = path => readFile(new URL(path, import.meta.url), "utf8");
const locale = await load("../web/src/i18n/en-US.ts");
const images = await load("../../../packages/core/src/task-images.ts");
const evaluator = await load("../../../packages/core/src/workflow/exit-evaluator.ts");
const cases = [];
function edit(id, source, before, after, goal) {
  if (!source.includes(before)) throw new Error("Outdated fixture " + id);
  cases.push({ id, source, expected: source.replaceAll(before, after),
    goal: goal + " in target.ts. Preserve all other bytes. Do not create files." });
}

for (const [key, next] of Object.entries({
  project: "Workspace project", week: "Past week", month: "Past month", trend: "Daily activity",
  ranking: "Projects by usage", status: "Task status", missing: "Not reported", work: "Activity",
  usage: "Token count", noUsage: "No usage available."
})) {
  const line = locale.split("  analytics: {")[1].split("\n  },")[0].split("\n")
    .find(row => row.startsWith("    " + key + ": "));
  edit("copy-" + key, locale, line, line.replace(/".*"/, JSON.stringify(next)),
    "Change only the analytics." + key + " wording to " + JSON.stringify(next));
}
for (const [id, source, before, after, description] of [
  ["count", images, "taskImageLimit = 4", "taskImageLimit = 6", "the image count limit at 6"],
  ["bytes", images, "5 * 1024", "8 * 1024", "the image limit at 8 MiB, retaining the multiplication expression"],
  ["format", images, '"image/webp"', '"image/webp", "image/avif"', "AVIF support by appending its MIME type"],
  ["stdout", evaluator, "result.stdout, 2000", "result.stdout, 500", "a 500 character evaluator stdout limit"],
  ["stderr", evaluator, "result.stderr, 2000", "result.stderr, 700", "a 700 character evaluator stderr limit"],
  ["output", evaluator, "input.output, 12000", "input.output, 9000", "a 9000 character nodeOutput limit"],
  ["raw", evaluator, "rawText.trim(), 1000", "rawText.trim(), 800", "an 800 character limit on every rawText fallback"],
  ["retry-out", evaluator, "check.stdout.trim(), 1200", "check.stdout.trim(), 900", "a 900 character retry stdout limit"],
  ["retry-err", evaluator, "check.stderr.trim(), 1200", "check.stderr.trim(), 600", "a 600 character retry stderr limit"],
  ["retry", evaluator, "1200)", "750)", "a 750 character limit on both retry streams"]
]) edit("code-" + id, source, before, after, "Implement " + description);

for (const [id, source, question, answer] of [
  ["count", images, "maximum image count", "4"],
  ["size", images, "maximum image size in MiB", "5"],
  ["format", images, "last supported MIME type", "image/webp"],
  ["ref", images, "function name that builds an image placeholder", "taskImageRef"],
  ["parse", images, "function name that extracts image ids", "parseTaskImages"],
  ["output", evaluator, "nodeOutput character limit", "12000"],
  ["retry", evaluator, "retry stderr character limit", "1200"],
  ["stdout", evaluator, "evaluator stdout character limit", "2000"],
  ["summary", evaluator, "minimum summary length", "1"],
  ["raw", evaluator, "rawText fallback character limit", "1000"]
]) cases.push({ id: "read-" + id, source, expected: source, answer,
  goal: "Read-only. Inspect target.ts and return only the " + question + ", no formatting." });

async function run(item, arm) {
  const cwd = await mkdtemp(join(tmpdir(), "forge-bench-"));
  const path = join(cwd, "target.ts");
  const check = async () => (await readdir(cwd)).join() === "target.ts" &&
    (await readFile(path, "utf8")) === item.expected;
  const calls = [];
  async function invoke(input) {
    const review = input.systemPrompt?.includes("Workflow Evaluator");
    calls.push(null);
    const index = calls.length - 1;
    if (mode === "smoke") {
      if (!review && !item.answer) await writeFile(path, item.expected);
      return { stdout: review ? '{"passed":true,"summary":"fixture"}' : item.answer ?? "done",
        stderr: "", args: [], command: "fixture", exitCode: 0, durationMs: 0, sessionId: null, trace: [] };
    }
    const result = await executeLocalCliPrompt({ ...input, model, presetId, cwd,
      permissionMode: "default", streamJson: true, timeoutMs: 120000,
      extraArgs: compareStrategy && (item.answer || review) ? getLocalCliPreset("dsh").readOnlyArgs
        : input.extraArgs || (compareStrategy ? "--permission-mode workspace-write --approval-policy never" : presetId === "codex"
        ? input.sessionId ? '-c sandbox_mode="workspace-write"' : "--sandbox workspace-write"
        : "--allowedTools Read,Edit") });
    calls[index] = result.trace.find(entry => entry.usage)?.usage;
    return result;
  }
  let app;
  let passed = false;
  let output;
  let strategy = compareStrategy ? undefined : goalStrategy(item.goal, item.answer ? "" : "compare");
  await writeFile(path, item.source);
  let start = performance.now();
  let elapsedMs;
  try {
    if (arm === "native") {
      output = (await invoke({ prompt: item.goal,
        extraArgs: item.answer ? getLocalCliPreset(presetId).readOnlyArgs : undefined })).stdout;
    } else {
      app = createApp({
        localCliExecutor: invoke,
        verifyCommandRunner: async () => {
          const ok = await check();
          return [{ command: "compare", passed: ok, stdout: "", stderr: ok ? "" : "Unexpected file contents",
            exitCode: ok ? 0 : 1, durationMs: 0 }];
        }
      });
      async function request(route, body, method = "POST") {
        const response = await app.request("/api/" + route, body && { method, body: JSON.stringify(body) });
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      }
      if (compareStrategy) await request("execution-settings", { dynamicStrategy: arm === "on" }, "PATCH");
      const project = await request("projects", { name: "TEST-测试项目", workspacePath: cwd });
      start = performance.now();
      const { task } = await request("tasks", { projectId: project.id, title: item.id, body: item.goal,
        executorType: "local-cli", localCliPreset: presetId, collaborationMode: "smart", strategy,
        verifyCommands: item.answer ? [] : ["compare"] });
      strategy = task.execution.strategy;
      const route = "tasks/" + task.id;
      await request(route + "/run", {});
      for (;;) {
        const [run] = (await request(route + "/workflow-runs")).workflowRuns;
        if (run.workflowRun.status !== "running") {
          if (run.workflowRun.status === "succeeded") output = run.nodeRuns.at(-1).output;
          break;
        }
        if (performance.now() - start > 750000) {
          await request(route + "/workflow-runs/" + run.workflowRun.id + "/cancel", {});
          break;
        }
        await delay(10);
      }
    }
    passed = typeof output === "string" && (!item.answer || output.trim() === item.answer) && await check();
  } catch (error) {
    if (mode === "smoke" || !calls.length) throw error;
    console.error("Benchmark failed", item.id, arm);
  } finally {
    elapsedMs = Math.round(performance.now() - start);
    app?.closeInstances();
    await rm(cwd, { recursive: true, force: true });
  }
  const sum = key => calls.length && calls.every(call => Number.isFinite(call?.[key]))
    ? calls.reduce((total, call) => total + call[key], 0) : null;
  return { id: item.id, arm, strategy: arm === "native" ? undefined : strategy, passed, calls: calls.length,
    elapsedMs, tokens: sum("total"), costUsd: sum("costUsd") };
}

const arms = compareStrategy ? ["off", "on"] : ["native", "forge"];
if (compareStrategy && caseId === "--three-way") arms.unshift("native");
if (compareStrategy && caseId === "--on-first") arms.reverse();
const selected = filter ? filter.split(",").map(id => {
  const item = cases.find(entry => entry.id === id);
  if (!item) throw new Error("Unknown benchmark case " + id);
  return item;
}) : cases;
if (!selected.length) throw new Error("Unknown benchmark case");
const reports = [];
for (const [i, item] of selected.entries()) {
  const order = arms.length === 3 ? [...arms.slice(i % 3), ...arms.slice(0, i % 3)]
    : i % 2 ? [...arms].reverse() : arms;
  for (const arm of order) {
    const row = await run(item, arm);
    reports.push(row);
    console.log(JSON.stringify({ mode, model, ...row }));
  }
}
for (const arm of arms) {
  const rows = reports.filter(row => row.arm === arm);
  const passed = rows.filter(row => row.passed).length;
  const perPass = key => passed && rows.every(row => row[key] !== null)
    ? rows.reduce((n, row) => n + row[key], 0) / passed : null;
  console.log(JSON.stringify({ mode, model, arm, cases: rows.length, passed,
    tokensPerPass: perPass("tokens"), usdPerPass: perPass("costUsd"), msPerPass: perPass("elapsedMs") }));
}
if (mode === "smoke" && reports.some(row => !row.passed)) process.exitCode = 1;
