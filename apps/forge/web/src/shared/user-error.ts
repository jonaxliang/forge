import type { Locale } from "../i18n";

const guidance: [RegExp, string, string][] = [
  [/^Workspace changed\. Edit and authorize/, "项目目录已变更，请重新编辑并授权。", "Workspace changed. Edit and authorize the automation again."],
  [/^Check the model and project workspace/, "请检查模型配置和项目工作目录。", "Check the model and project workspace."],
  [/^Local CLI failed\. Check login/, "本地 CLI 执行失败，请检查登录状态、工具和目录权限。", "Local CLI failed. Check login, tools and workspace access."],
  [/^Model request failed\. Check model/, "模型请求失败，请检查模型设置和网络。", "Model request failed. Check model settings and connectivity."],
  [/^No valid report\./, "未生成有效报告，请检查数据源访问权限和模型输出。", "No valid report. Check source access and model output."],
  [/^Choose Codex or Claude Code/, "请选择 Codex 或 Claude Code，并绑定项目目录。", "Choose Codex or Claude Code and a project workspace."],
  [/^Server stopped during execution/, "服务在执行期间停止，请检查后再重试。", "Server stopped during execution. Check before retrying."],
  [/^(failed to fetch|fetch failed|load failed|NetworkError when attempting to fetch resource\.?)$/i,
    "连接中断。请检查网络和 Forge 服务，刷新页面确认操作结果。",
    "Connection lost. Check your network and Forge server, then refresh to confirm the result."],
  [/^Unauthorized$| failed with status 401$/,
    "身份验证失败。请检查 Forge 访问凭据后重试。",
    "Check your Forge credentials and try again."],
  [/^Project already exists(:|$)/i,
    "已有同名项目，请换一个名称。", "Choose a different Project name. This one is already in use."],
  [/^(Selected )?Project (was )?not found(:|$)/i,
    "找不到该项目，请刷新后重新选择项目。", "Project not found. Refresh and select a Project again."],
  [/^Task not found$/,
    "找不到该任务，请刷新任务列表。", "Task not found. Refresh the Task list."],
  [/^Requirement not found$/,
    "找不到该需求，请刷新需求列表。", "Requirement not found. Refresh the Requirement list."],
  [/^(Selected )?Workflow file (was )?not found$/i,
    "找不到工作流文件，请重新选择或导入 .wf 文件。", "Select another Workflow File or import a .wf file."],
  [/^Model configuration (was not found|is required before .+)$/,
    "请在模型设置中添加或重新选择可用模型。", "Add or reselect a model in model settings."],
  [/^Model API key is required for this provider$/,
    "此服务商需要 API Key，请填写后再测试连接。", "Enter an API key for this provider, then test the connection."],
  [/^Project workspace directory is not configured$|^Configure an existing absolute project workspace directory before running\.$/,
    "请为项目选择一个已存在的工作目录，或填写其绝对路径。", "Select an existing Project directory or enter its absolute path."],
  [/^Project workspace directory is not a Git repository$|^Select the repository root for isolated execution\.$/,
    "请将项目工作目录设为 Git 仓库根目录。", "Set the Project workspace to the root of a Git repository."],
  [/^Changes updated\. Refresh the diff first\.$/,
    "文件已变化，请刷新并重新查看差异。", "Files changed. Refresh and review the diff again."],
  [/^Conflicting local changes\. Resolve them before applying\.$/,
    "本地改动有冲突，请先解决冲突再应用。", "Resolve the conflicting local changes before applying."],
  [/^(Task is already running|Already running)$/,
    "任务正在运行，请在任务详情中查看进度。", "Task already running. Open the Task to see progress."],
  [/^Stop execution first\.$/,
    "任务仍在运行，请先停止执行。", "Stop the running Task first."],
  [/^Remove the isolated worktree first\.$/,
    "请先检查并移除任务的隔离工作区。", "Review and remove the isolated worktree first."],
  [/^Stop running tasks and remove isolated worktrees first\.$/,
    "请先停止运行中的任务，检查并移除隔离工作区。", "Stop running Tasks, then review and remove isolated worktrees."],
  [/^(Code changed since verification|Project changed)\./,
    "代码有变化，请重新验证后再验收。", "Code changed. Run verification again before acceptance."],
  [/^Resolve pending instructions first\.$/,
    "请先处理任务中待执行的指令。", "Resolve pending Task instructions first."],
  [/^Task is not pending acceptance$/,
    "当前任务不在待验收状态，请刷新查看最新进度。", "Task is not awaiting acceptance. Refresh to check progress."],
  [/^Workflow Run (is no longer active|not found)$/,
    "找不到进行中的工作流运行记录，请刷新查看最新状态。", "No active Workflow Run found. Refresh to check its status."],
  [/^(Cron trigger requires a valid|Invalid) 5-field cronExpression$/,
    "请输入五段式 Cron 表达式，例如 0 9 * * *（每天 9 点）。", "Enter five cron fields, e.g. 0 9 * * * for 9 AM daily."],
  [/^Trigger is disabled$/,
    "请先启用触发器再运行。", "Enable the trigger before running it."],
  [/^Invalid .+ payload$/,
    "提交的内容格式有误，请检查必填项和输入格式。", "Check required fields and input formats, then try again."]
];

export function userError(error: unknown, locale: Locale, fallback?: string) {
  const message = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  const match = guidance.find(([pattern]) => pattern.test(message));
  if (match) return locale === "zh" ? match[1] : match[2];
  if (fallback && /^(Direct task|Task|Project|Git|Model|Local CLI|Execution settings|Workspace discovery|Trigger|Publisher|Workflow|Requirement|Decomposition result|Skill|Auto-Loop)\b[\w -]* failed( with status \d+)?$/.test(message)) return fallback;
  return message || fallback || (locale === "zh" ? "操作失败，请刷新后重试。" : "Refresh and try again.");
}
