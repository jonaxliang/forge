<div align="center">
  <img src="./apps/forge/web/public/brand/forge.svg" alt="Forge 标志" width="88" />
  <h1>Forge</h1>
  <p>给 Forge 一个目标，回来验收结果。</p>
  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">中文</a>
  </p>
</div>

Forge 是一个早期阶段的自托管 AI 工作交付平台。它的编排控制平面记录项目、需求、任务、
任务工作流、节点执行、产物和验收决策。Forge Server 调用模型 API，或在服务端
所在机器上运行 Agent CLI。

当前实现使用 SQLite。项目记录、工作流定义、任务工作流输出和执行配置都保存在
Forge Server。云端产物存储和其他 SQL 数据库后端尚未实现。API、
存储结构和 UI 细节仍可能变化。

![Forge 中文首页](./docs/assets/forge-control-room-zh-CN.png)

![Forge 中文产物页](./docs/assets/forge-artifacts-zh-CN.png)

## 产品方向

我们希望减少用户盯着 Agent 工作的时间。以权限管理需求为例，验收时应该能直接看出
实现了哪些角色、哪些权限检查已通过、哪些场景还需要人做决定。

当前有四项 P0 目标：

1. **从目标到执行**。用一句话描述需求，沿用项目默认配置，只追问影响交付的关键信息。
2. **自动验证与修复**。将失败证据交给 Agent，在重试次数和预算内修复并复验。
3. **按需求验收**。对照验收条件查看产物、验证证据和缺口，决定通过或返工。
4. **无人值守执行**。中断后从安全的位置继续，遇到阻塞或需要决策时提醒用户。

我们用人工投入时间、干预次数、首次验收通过率和每次合格交付的成本衡量进展。
以上是产品目标，当前已支持的操作见下文。

隔离任务待验收时，点击任务顶部的「应用到项目并完成」即可查看差异，确认后将修改写入项目并完成任务。
此操作不会自动提交 Git。「仅标记为已完成」会把修改留在独立目录，之后仍可点击顶部的「应用到项目」。
串行任务失败后，有保存执行计划的任务可选「从失败步骤继续」。已成功的步骤不会重跑，
原有验证命令和本轮剩余预算仍然生效。重试前请确认失败步骤是否已经发送消息或发布内容。
「从头重新执行」会开启新一轮。未保存计划的任务超时后仍可用「检查已有改动并重试」开启新一轮。

新建需求默认使用智能工作流，也可以选择预定义工作流。两种方式都保留最终人工验收。
已保存的需求可点「启动需求」，默认先生成方案供你查看和编辑，也可以选择直接执行。
点「确认并执行」会先保存方案修改。保存失败时会保留草稿，暂停启动。
需求列表按创建时间从新到旧排列，编辑旧需求不会改变它的位置。
验收时，点「预览产物」可查看前序任务的输出，点文件名可查看最终产物。
按 Esc 可从预览返回验收窗口。验收提交失败时，窗口会保留并显示错误。
对旧需求选择并确认「启动全自动 Loop」会授权 Forge
自动验收执行成功的任务并关闭需求。必须由人把关的步骤应配置人工评审节点。

服务重启时，运行中的 Auto-Loop 可以从已保存的拆解结果或任务间隙继续。
如果拆解中断或模型提出澄清问题，先检查并补充需求，再重新启动 Auto-Loop。
需求完成通知按任务列出有验证记录的节点数和运行 ID。记录数量只表示验证覆盖范围，
具体检查内容和结果请查看对应的节点执行。

## 从源码运行

环境要求：

- Node.js 22+
- pnpm 9+

在 macOS 和 Linux 上，推荐从仓库根目录使用管理脚本（需 Git 和 `lsof`）。

```bash
pnpm install
./forge.sh doctor
./forge.sh start
```

打开 `http://localhost:8666`。Web 控制台和 API 使用同一个端口，健康检查地址为
`http://localhost:8666/api/health`。

## 管理 Forge 实例

直接运行 `./forge.sh` 打开交互菜单。输入编号进入实例菜单，或输入 `r1` 直接重启列表中的第一个实例。
重启、升级或回退失败时，菜单会在输入提示上方显示失败原因和重新检查后的实例状态。即使服务仍在运行，也请核对当前版本。
重启本地源码实例会重新构建当前工作区。重启托管实例默认跟随本地 Git HEAD。仓库根目录的
[`forge.instances.json`](forge.instances.json) 提供两个默认实例。
正式服务 `main`（8666）构建当前源码并在后台运行。开发服务 `dev`（18666）
由 macOS launchd 或 Linux systemd 用户服务托管独立发布版（无 systemd 时回退为独立后台进程），重建正式服务期间仍可管理开发任务。
首次从本地库迁移前，请先等待任务完成并停止原实例。

```sh
./forge.sh status                 # 查看全部实例
./forge.sh start                  # 启动默认实例，初始为 main
./forge.sh restart main           # 只重建并重启 main
./forge.sh logs main              # 最近 100 行日志
./forge.sh stop main
./forge.sh start main --watch     # 前台监听，按 Ctrl+C 退出
./forge.sh start dev
./forge.sh restart dev            # 默认跟随当前分支最新提交，提交未变则复用
./forge.sh restart dev --restart-policy installed  # 仅本次复用已安装版本
./forge.sh upgrade dev            # 从 HEAD 构建新版本
./forge.sh rollback dev           # 回退到上一版程序
./forge.sh doctor                 # 环境诊断
```

### 个人配置

首次修改会在仓库根目录生成完整的 `forge.instances.local.json`，Git 会忽略它。
本地文件优先，备份后移走即可恢复仓库默认配置。修改端口、工作区或运行方式前，先停止受影响的实例。

```sh
./forge.sh instance list
./forge.sh instance add preview --port 28666 --workspace sandbox
./forge.sh instance edit preview --name 预览服务 --port 29666
./forge.sh instance add stable --runtime managed --port 38666
./forge.sh instance edit stable --restart-policy installed
./forge.sh instance default preview
./forge.sh instance default main
./forge.sh instance remove preview
./forge.sh config edit            # 使用 VISUAL、EDITOR 或 vi
./forge.sh config validate
```

实例和工作区 ID 以小写字母开头，可含小写字母、数字和短横线，最长 48 个字符。
端口范围为 1024–65535，不能重复。支持 `local/background`（默认）和
`release/managed` 两种组合（仍兼容 `--runtime launchd` / `systemd`）。托管实例首次从 Git HEAD 构建，不包含未提交的改动，
之后启动复用已安装版本。每个托管服务独立登录自启、异常重启，停止后取消自启。
托管实例的 `restartPolicy` 默认为 `head`，适用于菜单和命令行的手动重启。
本地提交变更时，脚本先构建，成功后再切换。不会自动拉取远端代码或包含未提交改动。
设为 `installed` 可固定使用已安装版本。回退后若要保留旧版，请在下次重启前设置此选项。
`upgrade` 始终从 HEAD 重新构建。
升级或回退前请备份数据库并确认版本兼容，回退不会撤销数据库迁移。

新实例的日志和发布状态分别保存在 `.forge/instances/<id>/`。移除注册会保留文件和数据。
保留 ID `dev` 继续使用原有托管标识、安装目录和默认工作区。
兼容 `./forge.sh bootstrap <操作>`、`pnpm bootstrap:<操作>` 和 `--daemon`。
`./forge.sh dev` 仍启动 `main` 的前台监听。临时覆盖本地端口时，各命令应传入相同的
`--port` 或 `PORT`。脚本仅管理本机回环服务，停止前会核对进程身份和运行中的任务、工作流。
版本尾缀 `-dirty` 表示构建时有未提交改动。

实例默认共享 `default` 数据库。相同的自定义工作区 ID 共享当前仓库下的
`.forge/workspaces/<id>/workspace.sqlite`。工作区只隔离 SQLite 数据，
本地源码实例仍共用构建产物，服务配置和 Skills 也可能共用。

### 共享工作区

迁移后，使用 `default` 的实例通过 `~/.forge/workspace.sqlite` 访问同一份项目、模型、Agent 配置、Skills、工作流快照、需求、任务、执行历史和产物。
浏览器偏好按端口分别保存。各进程通过数据库旁的 `.instances` 文件记录心跳、执行锁和变更通知。
定时调度由其中一个进程负责，退出后其他进程可接手。正在执行的任务由启动它的进程控制，
在其他端口尝试重复执行或取消会返回 409 并提示所属端口。停止前只检查目标进程的工作。

从旧版独立库或 API 转发模式迁移时，先等待任务结束并备份数据，然后执行

```sh
./forge.sh stop main
./forge.sh share dev
./forge.sh start main
```

`share` 用当前工作区源码（含未提交的源码改动）构建首次共享版本。
已共享的数据库会原地复用。首次从独立库迁移时，用正式库的 SQLite 快照创建 `~/.forge/bootstrap/data/workspace.sqlite`，保留两份原库。
开发服务中存在无法匹配的项目、任务或模型等数据时会中止，请先核对两边的数据。迁移后请刷新两个页面并重新选择项目。
常规升级只使用支持共享的已提交版本。回退仅适用于已安装的共享版本。

重建 8666 会更新本地前后端。共享数据的版本必须兼容，验证数据库迁移或有副作用的改动请使用独立数据库和空闲端口，例如
`PORT=28666 FORGE_SQLITE_PATH="$(mktemp -d)/test.sqlite" ./forge.sh dev`。
不要把测试进程指向共享库或旧库。

## 当前流程

```text
需求
  -> 拆解结果
  -> 任务
  -> 任务工作流
  -> 节点执行
  -> 产物
  -> 评审 / 重试 / 验收
```

当前版本支持：

- 创建和选择项目；
- 创建需求并生成可编辑的拆解结果；
- 从已确认的拆解结果生成任务；
- 导入任务范围的 `.wf` 工作流模板源文件；
- 启动任务工作流并查看节点执行；
- 查看执行输出和产物；
- 重试节点，并验收任务或需求产物；
- 配置模型提供方和本地 Agent 绑定。

工作流引擎基于 DAG，并使用节点内重试。当前模型不支持任意循环、`goto` 或运行时
生成节点。

## 成本与质量

在直接任务中选择智能分配，配置多个模型和验证命令。样本充足时，Forge 会参考同项目
同类任务的首次验证通过率和每次验证通过消耗的 Token 选择执行模型。展开「模型分配与用量」
查看依据。计算口径、适用范围和示例见[配置任务协作](docs/task-collaboration.md)。

## 验收与发布

从「待我处理」进入直接任务或工作流审核。关联任务全部执行完毕后，按需求统一
查看各任务的最新运行与验证记录。验收时保存对应的运行和节点版本。停止 Auto-Loop
后，进行中的任务交由人工验收。没有验证命令和人工审核的独立模型 API 任务最多
两个并行。动态执行策略默认关闭。在「设置 → 模型配置 → 执行护栏与动态策略」开启后，
新任务可按目标预览策略，智能分配也可参考历史验证结果选择模型。

GitHub PR 规则仅支持「直接任务验收通过」事件。旧规则需要重新创建。请从
origin 跟踪的目标分支启动隔离工作树，关闭本地快照。Forge 只发布已验证的
工作树版本，保留项目当前分支和本地暂存区。

## 项目工作目录

新建项目时可指定任务链接中的项目 ID（`shortId`），留空自动生成。自定义 ID 区分大小写，以英文字母或数字开头，可包含连字符，最长 64 个字符。
工作目录留空或在任务页确认「使用默认目录」时，Forge 在服务端按项目名新建目录，例如 `~/.forge/workspaces/Demo`。若名称已占用，则依次尝试 `Demo-2`、`Demo-3`，保留原有文件。要使用 Git 功能，请选择已有仓库。
在「浏览文件夹」中点「新建文件夹」并确认会立即创建目录，保存后才会绑定到项目。
选择器在当前浏览器记住最近保存的 5 个路径。
清空记录或解除绑定会保留本地文件。API 创建或更新项目时可传入 `createWorkspace: true` 创建新目录。

## 任务模式

新建任务优先使用已保存的任务模型配置，其次选择与项目默认执行器匹配的可用模型。
可按任务编号、标题、任务描述、模型或状态搜索。批量执行只处理当前结果中的待执行任务。
创建任务后会清空搜索和筛选条件，方便直接查看新会话。

在空白输入框选择「项目巡检」，调整范围后用支持只读的本机 CLI 执行。任务清单会在本会话内追踪
`- [P0] 缺少边界检查` 形式的问题。可从「对比清单」选取同项目的历史任务，仅复制问题记录。
勾选问题或输入「都优化吧」确认实施范围后再允许写入。
普通单人任务可以为本轮实施另选执行器。将约定保存到清单，后续换模型也会带上。
选择「只读复查」对照当前工作区检查进度。模型报告的结果仍需查看证据并单独验收。

Antigravity CLI（agy）支持流式结果和符合条件的快速任务续聊。其 plan 模式可写文件，
巡检请使用 Codex 等支持只读的执行器。

## 任务图片

新建任务或追问时，可以粘贴图片或点击「添加图片」。每条消息最多 4 张，支持 PNG、JPEG 和 WebP，每张最多 5 MiB。发送时图片按项目保存在 SQLite 中。执行和评审会收到最近的最多 4 张图片，恢复原生 CLI 会话时只补发本轮图片。

Forge 通过模型 API 或 TRAE CLI、Codex CLI、Claude Code、Pi、OpenCode 的原生附件功能传图。其他 CLI 在提示词中收到临时文件路径，进程结束后清理文件。识图需要模型支持视觉，使用路径时还需要工具能读取该文件。

## 自动化任务

进入任务模式，在项目侧栏选择「自动化任务」。填写持续目标、检查间隔和提醒策略。
例如，每 360 分钟检查一次项目依赖的更新，仅在有新发现或执行失败时提醒。
保存后等待第一个间隔，也可以点「立即执行」。Forge Server 需要保持运行，
错过多个周期时只补跑一次。同一个自动化任务不会并发运行。

默认只读，建议保留在执行历史中。可以忽略建议，或将其转成普通任务或带工作流模板的需求。
选择「仅汇报」可跳过决策。模型 API 只能处理文本，读取项目文件或联网检索需要
绑定工作目录，并选择具有相应能力的 Codex 或 Claude Code。
自动修改文件需明确授权。服务在写入期间中断时会暂停计划，请检查工作区后再恢复。

侧栏显示未读提醒。要推送到飞书，请在「设置 → 项目自动化」中为接收方勾选
「自动化任务提醒」。报告可能包含项目内容。删除自动化任务会同时删除执行历史。

## 设置

在 `/settings?section=model` 管理模型、单节点超时和工作流总时长上限。
在「设置 → 扩展库」(`/settings?section=skills`) 通过链接或 ZIP 导入 Skill，或查看从项目工作区
`.forge/skills`、`.agents/skills`、`.claude/skills` 自动发现的只读仓库内置 Skill。智能工作流规划与
声明了 `uses: ["skill:..."]` 的 Workflow Node 会按「仓库内置 > 项目 > 全局」优先级解析并注入 Skill。
显示和复制的来源地址会省略用户名、密码、查询参数和片段，从来源更新时仍使用原链接。
在 MCP 和 Plugin 分页可按项目新增、编辑和删除地址与描述。登记不会安装软件、
连接服务或修改 CLI 配置。删除 Skill 或模型配置前需要确认。刷新页面或使用浏览器
前进、后退时会恢复对应的设置分区。

## 连接 Agent

在 Web 控制台配置模型或本地 CLI。使用本地执行时，请在运行 Forge Server 的
机器上安装 Agent CLI，并确保服务进程可以访问它。跨机器执行的 Bridge 仍在规划中。

可选工具 `forgecli` 用于发现本机可执行文件和管理本地 Agent 注册表。注册表与
Web 控制台的执行配置相互独立。

```bash
pnpm build:forgecli
apps/forgecli/dist/index.js doctor
apps/forgecli/dist/index.js agent discover
apps/forgecli/dist/index.js agent add codex --preset codex
apps/forgecli/dist/index.js agent list
```

注册表默认保存在 `~/.config/forgecli/state.json`。可通过 `FORGECLI_HOME` 指定
存放 `state.json` 的目录。

## 从需求到工作流

在工作流模式打开「需求 → 新建需求」，输入目标即可开始。可保存草稿，或勾选「执行前先看方案」查看任务与依赖，再点「确认并执行」。暂停后续调度会保留运行中的任务。

- **智能工作流**由模型从分析、调研、实施、写作、验证和评审中选择步骤。当前同一需求的任务共用一套步骤，任务正文分别记录目标和验收条件。上游成功后自动推进下游。
- **预定义工作流**在创建时固定模板内容，保留节点、依赖和人工审核点。模型按此流程规划任务。
- **沉淀为模板**在需求列表中对已验收的智能工作流使用。只保留通用任务步骤，不复制任务正文、跨任务依赖、产物和授权。保存范围与新建、导入模板一致。

## 工作流模板

Forge 把 `.wf` 文件导入为工作流模板。工作流模板源文件可以声明节点、输入、输出、
依赖、Skill、产物、Agent 角色、验收条件、重试说明和可选人工评审。

新建、导入、另存为和从智能工作流沉淀模板时，都可以选「保存范围」。模板库可按范围筛选，新建需求时的预定义工作流也按范围分组。

| 范围 | 定义位置 | 使用方式 |
| --- | --- | --- |
| 当前项目（默认） | `<项目目录>/.forge/workflows/*.wf` | 随项目目录共享，可纳入 Git。绑定同一目录的项目会读到相同文件 |
| 全局 | `~/.forge/workflows/*.wf` | 同一系统用户的所有项目可用。服务端设置 `FORGE_WORKFLOWS_ROOT` 可覆盖默认目录 |
| 系统内置 | `apps/forge/workflows/*.wf` | 随 Web 构建发布，只读，可另存为项目或全局模板 |

首次启动时，Forge 将 SQLite 中的旧任务模板一次性迁为 `.wf` 文件，有项目归属的放到项目目录，其他放到全局目录。已停用的需求级定义保存在相应目录的 `archive/` 下，不参与执行。迁移会更新触发器引用，停用指向归档定义的触发器。旧记录作为只读快照保留，供已有需求和运行使用。重复启动不会重新创建已经删除的模板。

项目未绑定本地目录时默认选全局。已绑定的目录失效时保存会失败，不会自动改变范围。直接修改或添加 `.wf` 后刷新页面即可读取。建议声明 `scope: task` 和 `version: "1.1"`。导入、另存为和重命名会规范化为缩进的 JSON（兼容 YAML），不保留原始注释和排版。界面重命名只改显示名称，保留文件名以维持引用。手动移动文件前请检查引用它的自动化配置。模板可包含验证命令，使用外部模板前请检查来源和内容。

执行快照仍保存在 SQLite 的 `workflow_files.definition`，共享默认库为 `~/.forge/workspace.sqlite`。选择预定义模板创建需求时会固定版本，修改文件不影响已有快照。智能工作流仅在显式保存模板时生成文件。共享同一数据库的实例应一起升级。

「模板」页提供代码编写、缺陷修复、调研写作、创意写作、方案对比和发布说明六套系统模板。
点击「预览」后选择节点，可以查看前置节点、输入输出、评审方式、重试次数和验收条件。
步骤之间的 ∥ 表示可以并行。例如，方案对比模板会分别评估功能和成本，再汇总为选型建议。

解析、校验、DAG 规划和工作流状态转换位于
`packages/core`。

## 仓库结构

[系统架构](ARCHITECTURE.md) · [贡献指南](CONTRIBUTING.md) · [文档导航](docs/README.md)

| 路径 | 说明 |
| --- | --- |
| `apps/forge` | Forge Web 控制台和 API Server |
| `apps/forgecli` | 本地 Agent 发现、注册和诊断 |
| `packages/core` | `.wf` 解析、DAG 规划、输出规整和工作流领域逻辑 |
| `packages/db` | SQLite 和 Drizzle 数据访问 |
| `packages/sdk` | TypeScript 客户端 SDK |
| `packages/ui` | 共享 React UI 组件 |
| `docs/adr` | 架构决策记录 |

## 数据和配置

未启用共享时，源码版默认使用以下 SQLite 数据库。

```text
apps/forge/.forge/forge.sqlite
```

| 配置 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | API 和打包后 Web Server 的端口 | `8666` |
| `FORGE_HOST` | Server 监听地址 | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | Server token；未配置时生成在 `~/.forge/auth-token` | 自动生成 |
| `FORGE_WEB_ASSETS_ROOT` | 构建后 Web 资产目录 | 打包后的应用资产 |
| `FORGE_SQLITE_PATH` | SQLite 数据库文件路径 | `apps/forge/.forge/forge.sqlite` |

非 loopback 监听必须使用 Server token。远端部署还应在可信反向代理层配置 TLS 和
额外网络访问控制。

模型 API Key 以未加密文本保存在 Forge Server 的 SQLite 数据库中；保存后，设置
接口不会返回 Key 内容。请保护数据库、数据库备份、运行 Forge 的系统账号和生成的
产物。

部署安全边界和私密漏洞报告流程见 [SECURITY.md](./SECURITY.md)。

## 当前限制

- SQLite 是当前唯一实现的数据库后端。
- 产物和任务工作流输出由 Forge Server 保存；云端产物存储尚未实现。
- API 和持久化数据结构尚未稳定。
- Agent 连接方式覆盖和验收条件行为仍在演进。

## 开发检查

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm lint
```

聚焦检查：

```bash
pnpm --filter @forge/forge exec vitest run tests/integration web/src/App.test.tsx
pnpm --filter @forge/db exec vitest run src/repositories/project-repository.test.ts
pnpm --filter @forge/sdk exec vitest run src/api/api-paths.test.ts
pnpm --filter @forge/forge typecheck
```

浏览器测试使用最新构建产物。每个 Playwright 版本只需安装一次 Chromium。

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

## 许可证

Forge 使用 [Apache License 2.0](./LICENSE)。
