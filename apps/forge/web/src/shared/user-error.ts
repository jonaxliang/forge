import type { Locale } from "../i18n";

const guidance: [RegExp, string, string][] = [
  [/^Invalid handoff/, "请重选接力预设。仅实现成员可写，规划在实现前，评审在实现后。", "Reselect a handoff preset. Only the implementer can write."],
  [/^Unknown Local CLI preset/, "找不到指定的本地工具，请重新选择模型。", "Select an available local CLI."],
  [/^Unsupported CLI reasoning effort/, "此工具尚未接入推理强度设置，请恢复默认值。", "Use the default reasoning effort for this CLI."],
  [/^Image input requires Codex CLI/,
    "上次执行时 Forge 拦截了图片。图片已保存，可点击「重试」重新发送。",
    "Forge blocked the image on the previous run. Select Retry to resend the saved image."],
  [/^Task image unavailable/, "找不到任务图片，请重新添加。", "Task image unavailable. Attach it again."],
  [/^Image upload failed/, "图片上传失败，请检查图片格式、大小和网络后重试。", "Image upload failed. Check the format, file size and connection."],
  [/^Workspace changed\. Edit and authorize/, "项目目录已变更，请重新编辑并授权。", "Workspace changed. Edit and authorize the automation again."],
  [/^Check the model and project workspace/, "请检查模型配置和项目工作目录。", "Check the model and project workspace."],
  [/^Local CLI failed\. Check login/, "本地 CLI 执行失败，请检查登录状态、工具和目录权限。", "Local CLI failed. Check login, tools and workspace access."],
  [/^Model request failed\. Check model/, "模型请求失败，请检查模型设置和网络。", "Model request failed. Check model settings and connectivity."],
  [/^No valid report\./, "未生成有效报告，请检查数据源访问权限和模型输出。", "No valid report. Check source access and model output."],
  [/^Choose a Local CLI with read-only support and a project workspace|^Select a workspace and a Local CLI with read-only support/,
    "请选择支持只读的本地 CLI，并绑定项目目录。",
    "Choose a Local CLI with read-only support and a project workspace."],
  [/^Select a Local CLI with read-only support or a Model API/,
    "请选择支持只读的本地 CLI 或模型 API。",
    "Select a Local CLI with read-only support or a Model API."],
  [/^Server stopped during execution/, "服务在执行期间停止，请检查后再重试。", "Server stopped during execution. Check before retrying."],
  [/^(failed to fetch|fetch failed|load failed|NetworkError when attempting to fetch resource\.?)$/i,
    "连接中断。请检查网络和 Forge 服务，刷新页面确认操作结果。",
    "Connection lost. Check your network and Forge server, then refresh to confirm the result."],
  [/^Unauthorized$| failed with status 401$/,
    "身份验证失败。请检查 Forge 访问凭据后重试。",
    "Check your Forge credentials and try again."],
  [/^Project ID already exists$/i, "项目 ID 已被使用，请换一个。", "This project ID is already in use. Choose another."],
  [/^Project already exists(:|$)/i,
    "已有同名项目，请换一个名称。", "Choose a different Project name. This one is already in use."],
  [/^(Selected )?Project (was )?not found(:|$)/i,
    "找不到该项目，请刷新后重新选择项目。", "Project not found. Refresh and select a Project again."],
  [/^Task not found$/,
    "找不到该任务，请刷新任务列表。", "Task not found. Refresh the Task list."],
  [/^Task configuration changed\. Start a new run\.$/,
    "任务配置已更改，无法沿用原计划。请从头重新执行。", "Task settings changed. Restart from the beginning to use the new settings."],
  [/^No saved execution plan\./,
    "本轮没有保存执行计划，请重新执行任务。", "No saved plan is available. Run the task again."],
  [/^Workflow Run is no longer retryable$/,
    "运行状态已变化，请刷新后查看最新一轮。", "The run changed. Refresh to see the latest result."],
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
  [/^No unapplied changes\.$/,
    "没有可应用的文件改动。", "No file changes to apply."],
  [/^Run again to verify this version\.$/,
    "当前版本尚未通过验证。请重新运行任务并验证后再应用。", "Run the task again to verify this version before applying it."],
  [/^(Task is already running|Already running)$/,
    "任务正在运行，请在任务详情中查看进度。", "Task already running. Open the Task to see progress."],
  [/^Stop execution first\.$/,
    "任务仍在运行，请先停止执行。", "Stop the running Task first."],
  [/^Stop running tasks first\.$/,
    "请先停止正在运行的任务。", "Stop running Tasks first."],
  [/^Wait for execution to finish\.$/,
    "请等待当前执行完成。", "Wait for execution to finish."],
  [/^Task already starting\.$/,
    "任务正在启动中，请稍候。", "Task is already starting."],
  [/^Task has not passed its checks\.$/,
    "任务尚未通过检查或仍有待处理指令，暂无法合入。", "Task has not passed its checks or still has pending instructions."],
  [/^Legacy workspace\. Review and remove it first\.$/,
    "旧版隔离目录未校验，请先在执行摘要中检查并移除。", "Legacy workspace. Review and remove it from the run summary first."],
  [/^Project directory in use\. Wait or choose an isolated worktree\.$/,
    "项目目录正被另一个任务占用，请等待其完成或改用独立目录 (Worktree)。",
    "Project directory is in use by another task. Wait for it to finish or use an isolated worktree."],
  [/^Remove the isolated worktree first\.$/,
    "请先检查并移除任务的隔离工作区。", "Review and remove the isolated worktree first."],
  [/^Stop running tasks and remove isolated worktrees first\.$/,
    "请先停止运行中的任务，检查并移除隔离工作区。", "Stop running Tasks, then review and remove isolated worktrees."],
  [/^Task changed\. Refresh before acceptance\./,
    "任务已变化，请重新核对差异后再完成任务。", "Task changed. Review the latest changes before marking it complete."],
  [/^(Code changed since verification|Project changed)\./,
    "代码有变化，请重新验证后再完成任务。", "Code changed. Run verification again before completing the task."],
  [/^Resolve pending instructions first\.$/,
    "请先处理任务中待执行的指令。", "Resolve pending Task instructions first."],
  [/^Task is not pending acceptance$/,
    "当前任务不在待确认状态，请刷新查看最新进度。", "Task is not awaiting confirmation. Refresh to check progress."],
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
  const conflicts = /^Conflicting local changes: (.+)$/.exec(message);
  if (conflicts) return locale === "zh"
    ? `项目中的这些文件也有改动，未写入任何文件。请先处理冲突，再重新应用。\n${conflicts[1]}`
    : `No files were applied. Resolve local changes in these files and try again.\n${conflicts[1]}`;
  const dirInUse = /^Project directory in use by "(.+)"\. Wait or choose an isolated worktree\.$/.exec(message);
  if (dirInUse) return locale === "zh"
    ? `项目目录正被任务「${dirInUse[1]}」占用，请等待其完成或改用独立目录 (Worktree)。`
    : `Project directory is in use by "${dirInUse[1]}". Wait for it to finish or use an isolated worktree.`;
  const timeout = /^(?:Workflow Node|Local CLI) "([^"]+)" timed out after (\d+)s(?: \(exhausted (\d+) retries\))?$/.exec(message);
  if (timeout) {
    const [, name, seconds, retries] = timeout;
    const attempts = retries === undefined ? "" : locale === "zh" ? `（自动重试 ${retries} 次）` : ` (automatic retries: ${retries})`;
    return locale === "zh"
      ? `${name} 已达到 ${seconds} 秒的执行上限${attempts}。请先检查已有改动，再缩小本轮范围或调高节点超时时间。`
      : `${name} reached its ${seconds}s time limit${attempts}. Check existing changes, then narrow the scope or increase the node timeout.`;
  }
  const match = guidance.find(([pattern]) => pattern.test(message));
  if (match) return locale === "zh" ? match[1] : match[2];
  if (fallback && /^(Direct task|Task|Project|Git|Model|Local CLI|Execution settings|Workspace discovery|Trigger|Publisher|Workflow|Requirement|Decomposition result|Skill|Auto-Loop)\b[\w -]* failed( with status \d+)?$/.test(message)) return fallback;
  return message || fallback || (locale === "zh" ? "操作失败，请刷新后重试。" : "Refresh and try again.");
}
