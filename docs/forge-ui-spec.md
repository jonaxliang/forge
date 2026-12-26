# Forge Global UI Component & Interaction Specification — Obsidian & Ember

> **Design Identity**: *Forge Obsidian & Ember (Apple Pro Edition)* — Precision AI work orchestration control plane. Anodized dark-graphite surfaces, frosted glass chrome, specular top bevels, tabular telemetry, and a single vibrant International Orange (`#ff6b1a`) brand accent.
>
> **Canonical Package**: `packages/ui` (`@forge/ui`, `@forge/ui/tokens.css`, `@forge/ui/components.css`)

---

## 1. Design Lineage: Learning from GitHub Projects & Forge's Improvements

Forge benchmarks best-in-class open-source design systems and AI agent workbenches on GitHub, adopting their structural discipline while solving their weak points for multi-agent orchestration:

| Reference Project | What Forge Adopts | How Forge Improves Upon It |
| :--- | :--- | :--- |
| **GitHub Primer** (`primer/react`) | Strict button hierarchy (max 1 Primary CTA per region), `FormControl` label/helper/validation binding, `ActionList` vs `NavList` separation, accessible `Dialog` (`role="dialog"`, close button, `Escape`, focus return). | Primer Dark is flat and developer-generic. Forge adds **machined anodized depth** (top specular bevels `inset 0 1px 0 rgba(255,255,255,0.09)`), **square tactile `IconButton` keycaps**, and a **2px glowing Ember calibration bar** on active segmented controls. |
| **OpenCode / LibreChat** | Bottom-anchored Composer pill triggers, provider-grouped model switchers, keyboard-first task dispatch (`Enter` / `⌘+Enter`). | Chat UIs assume 1 model per thread. Forge's **`ExecutorBadge`** (`[CLI]`, `[API]`, `[CHAIN]`, `[SYNC]`) and **Model Switcher `ForgeDialog`** natively orchestrate Single, Sequential Handoff (`1 → 2`), and Parallel Synthesis (`1 ∥ 2 → Synthesize`) without remote inline layout jumps. |
| **OpenHands / Roo-Code (Cline)** | Inline command/tool execution traces, isolated Git worktree diff inspection, human-in-the-loop approval controls. | CLI wrappers often dump identical error logs in both the chat stream and bottom status bar. Forge separates **Turn Diagnostics (`DiagnosticCallout`)** from the **Workbench Receipt (`ExecutionReceipt`)**, deduplicating errors while surfacing structured telemetry (`Harness · Elapsed · Retries · Worktree`). |

---

## 2. Dual-Mode Information Architecture

Forge exposes **two first-class operating modes** from the persistent top frosted-glass bar:

1. **Task Mode (`任务模式`, `/tasks`)**
   - Only directly dispatched Tasks (`mode: "direct"`) appear in session history, search, and queue actions. Their execution runs stay in the conversation.
   - The composer exposes solo, sequential handoff, and parallel collaboration. Agent focus follows each model when reordered. The first parallel agent synthesizes the proposals. Paired review reserves the second agent for review.
   - **Left Session Sidebar**: `+ 新建任务` CTA, search input, full-width `SegmentedControl` (`全部 / 进行中 / 已完成`), and `ForgeList` groups for attention, running, completed and cancelled tasks. Counts reflect the current search and filter.
   - On narrow screens, an empty task list shows the two entry actions side by side and keeps the composer within reach. Search and filters appear when the project has tasks.
   - The model picker opens collaboration options on demand. Each multi-agent turn has its own overview, agent outputs, and synthesis when available. Selecting an output keeps the follow-up addressed to the team.
   - **Workspace Context Bar**: `30px` controls align the directory picker, Git branch, and `变更` split-diff toggle. Emphasize the final folder name and hide the parent path on narrow screens. Keep the full path in the directory trigger hint.
   - The Git changes list, diff header, and project manager also prioritize the final name, clipping the start of the parent path as needed. The hint shows the full path.
   - **Centered New Task Composer / Active Execution Thread**: Prompt capsule, strategy & model pickers, multi-agent timeline, deduplicated `DiagnosticCallout` + `ExecutionReceipt`, and bottom follow-up Composer.
2. **Workflow Mode (`工作流模式`, `/main`)**
   - The mode switch keeps an Ember tint on Task Mode across both views. The bottom indicator marks the current mode.
   - The secondary navigation groups Overview, Requirements, Artifacts, and Templates. Each page keeps Workflow Mode selected. Project creation stays in the current mode, and Settings is global.
   - The board, counts, attention inbox, and batch actions cover Requirement-driven Tasks (`mode: "workflow"`, including legacy Tasks without a mode). Requirement clarification stays in the inbox.
   - **Attention Inbox** (conditional) -> **4-Stage Pipeline Header** -> **KPI Metric Ribbon** -> **Requirements & Kanban Task Board** driven by `.wf` DAG templates and Exit Criteria.

---

## 3. Canonical Design Tokens (`packages/ui/src/tokens.css`)

### 3.1 Anodized Graphite Surface Hierarchy

| Token | Value | Role |
| :--- | :--- | :--- |
| `--forge-bg-canvas` | `#09090b` / `#14151b` | App background canvas (paired with subtle warm ember radial ambient) |
| `--forge-surface-inset` | `#101013` / `#171922` | Recessed tracks, form inputs, terminal code blocks, segmented tracks |
| `--forge-surface-base` | `#121216` / `#1c1e27` | Primary panels, sidebars, drawers, execution receipts |
| `--forge-surface-raised` | `#1e1e23` / `#252834` | Interactive buttons, cards, badges, dialog surfaces |
| `--forge-surface-hover` | `#29292e` / `#2e3242` | Hover elevation on interactive controls |
| `--forge-surface-glass` | `rgba(27, 27, 31, 0.78)` | Translucent top bar, popovers, and modal chrome (`backdrop-filter: blur(24px)`) |

### 3.2 Borders, Specular Bevels & Corner Scale

- **Hairline Borders**: `--forge-border-subtle` (`rgba(255,255,255,0.10)`), `--forge-border-default` (`rgba(255,255,255,0.14–0.18)`), `--forge-border-strong` (`rgba(255,255,255,0.28)`).
- **Machined Top Edge**: `--forge-specular-top: inset 0 1px 0 rgba(255, 255, 255, 0.09)` separates dark surfaces without heavy drop shadows.
- **Strict Corner Radius Scale** (never mix arbitrary radii on the same row):
  - `7px–8px`: Compact badges (`StatusBadge`), `xs` buttons, inline mono tags (`[CLI]`, `[API]`).
  - `9px–10px` (`--forge-radius-control`): Standard buttons (`ForgeButton`), square `IconButton`s, form inputs, `ExecutorBadge` chips.
  - `12px–13px` (`--forge-radius-card`): Segmented tracks, node cards, `ExecutionReceipt`, popover menus.
  - `16px` (`--forge-radius-panel`): Workspace panels, bottom chat composer capsule.
  - `20px` (`--forge-radius-shell`): Top navigation bar, `ForgeDialog` modal panels.

### 3.3 Semantic Color Budget

- **Forge Ember Orange (`#ff6b1a`)**: Reserved strictly for primary actions (`variant="ember"`), active mode calibration ticks, focus rings (`--forge-accent-ring`), and selected model/strategy states. Never use purple/blue AI gradients.
- **System State Tones**:
  - `success` (`#30d158`): Completed runs, passed checks, ready/online Harness beacons.
  - `info` (`#64d2ff`): Active `running` execution and pulsing beacons.
  - `warning` (`#ffd60a`): Pending human acceptance (`pending_acceptance`), review gates, blocked warnings.
  - `danger` (`#ff453a`): Failed runs, CLI/API errors, destructive actions.
  - `neutral` (`#c2c6d4`): Queued/idle states, unconfigured beacons, secondary metadata.

---

## 4. Global UI Component Specifications (`@forge/ui`)

All new UI features MUST compose `@forge/ui` primitives rather than styling raw `<button>`, `<fieldset>`, or ad-hoc CSS classes. Global tag selectors must never override `@forge/ui` geometry.

### 4.1 Buttons & Square Icon Keycaps (`ForgeButton`, `IconButton`)

Choose the control by what the user expects to happen. Keep the same verb and visual treatment for the same action across pages.

| Intent | Component | Examples and limits |
| --- | --- | --- |
| Advance the current task | `ForgeButton variant="ember"` | Run, save or accept. Use at most one orange action per group. A group of peers can have none. |
| Offer another action | `ForgeButton` (default `secondary`) | Edit, reset, cancel, queue, preview and explicit Auto-Loop authorization. Keep a visible surface even at rest. |
| Start a destructive flow | `variant="danger"` | Delete or discard. Use the secondary surface with a red verb. Explain the affected object and consequences before committing. |
| Commit a destructive action | `variant="danger-confirm"` | Confirm deletion, rollback or reset. Use a solid red surface and a specific verb alongside a neutral cancel action. Omit orange in this group. |
| Navigate or disclose details | `variant="ghost"` | A separate board shortcut, navigation item or disclosure. Keep text commands in a mixed action row visibly bounded. |
| Download from an action row | `ForgeButtonLink` | Export a workflow. Keep native link and download behavior with the same size as adjacent actions. |
| Change a selection | `SegmentedControl` or a secondary toggle | Use segments for exclusive choices. Pair a single toggle's active state with `aria-pressed`. Reserve `aria-expanded` for disclosures. |
| Describe state or category | `StatusBadge` | Read-only text on a flat tinted surface. Use `showBeacon={false}` for scope, type, counts and static metadata. No focus, hover or click affordance. |
| Select a rich item | `variant="custom"` | Composite rows, menu items, radio cards or embedded pickers that need direct child layout. Preserve keyboard focus, selection semantics and a visible hover state. |

**Requirement example**. In Overview, order the available actions as Run, Auto-Loop, Edit, Reset and Delete. All share the same height, radius and type scale. Reset opens confirmation. Only the final reset uses the solid red treatment. Preserve the same treatment in the Requirements list.

**Local adjustments**. Set spacing, placement, wrapping and available width on the container. Use a single size per row, with 6–10px gaps. Wrap whole actions before wrapping a long label. Allow extra height for translations at 320px. Keep the verb visible. Define surface, border, radius, focus and pressed states in the shared component. Hover and keyboard focus must preserve geometry. Disabled controls keep their place and explain unavailable actions where needed.

**Minimum heights**
   - `xs` (`26px`): Dense inline table/checkpoint/diagnostic actions (`重试`, `恢复`).
   - `sm` (`30px`): Sub-toolbars, workspace context bar (`变更`), thread header actions, receipt footer actions. Every control inside a `44–50px` toolbar MUST share the `30px` (`sm`) height.
   - `md` (`36px`): Top navigation bar, form submit/cancel buttons, `ForgeDialog` footer actions.

**Square Icon Keycaps (`IconButton`)**
   - Used for icon-only triggers (`···` 更多操作, `⚙` 设置, `✕` 关闭弹窗).
   - **Geometry Lock**: `size="sm"` = `32×32px`, `size="md"` = `36×36px`, `padding: 0`, `flex-shrink: 0`. Child `<svg>` is locked to `16×16px` with `flex-shrink: 0` so sibling layout or global `.button-secondary` padding can **never** crush an icon into a dot.
   - **Accessibility**: `aria-label` is required at the TypeScript type level.

### 4.2 Segmented Controls (`SegmentedControl`)

- **Visual Signature**: Recessed obsidian track (`rgba(7, 7, 10, 0.62)` + inner shadow) + elevated active keycap + **centered `14×2px` glowing Ember calibration bar** along the bottom edge of the active segment.
- **Usage**: Switching between `2–5` mutually exclusive modes or filters (`任务模式 | 工作流模式`, `全部 | 进行中 | 已完成`, `单模型 | 接力协作 | 并行对比`, `桌面 | 手机`).
- **Semantics**: Use `selectionAttr="aria-current"` when segments navigate top-level views, and `selectionAttr="aria-pressed"` (default) when toggling view filters or form state.

### 4.3 Harness Identity & Status Telemetry (`ExecutorBadge`, `StatusBeacon`, `StatusBadge`)

- **`StatusBeacon`**: Dual-ring instrument LED (outer tinted bezel + glowing inner core). `pulse={true}` emits a smooth radar ring **only** while work is actively `running` (respecting `prefers-reduced-motion`). Replaces all flat raw CSS status dots.
- **`StatusBadge`**: `22px` height, `7px` squircle radius, pairing a `StatusBeacon` with `11.5px` `650`-weight status copy (`失败`, `执行中`, `待验收`, `已完成`) so status is distinguishable by both icon pulse/ring and color.
- **`ExecutorBadge`**: Displays **StatusBeacon + Monospace Protocol Tag (`CLI` / `API` / `CHAIN` / `SYNC`) + Clean Model Label (+ optional `▾` chevron)**.
  - Strip redundant prose prefixes (`Local CLI · `, `Model API · `) when `ExecutorBadge` already renders the `[CLI]` / `[API]` tag.
  - `appearance="chip"` (`30px` / `36px`) for interactive triggers (top bar, thread header, bottom composer); `appearance="inline"` (`showBeacon={false}`) for compact list rows.

### 4.4 Lists & Action Menus (`ForgeList`, `ForgeListItem`, Popover Menu)

- **Session / Navigation Lists (`ForgeList` + `ForgeListItem`)**:
  - Maximum 2 lines per item (Row 1: `StatusBeacon` + truncated `600`-weight title; Row 2: inline `ExecutorBadge` + right-aligned `StatusBadge` or timestamp).
  - **Zero Layout Shift**: Hover and selection MUST NOT scale or translate (`transform: none`). Selected items display a subtle surface highlight + **left `2.5px` Ember active indicator bar**.
  - Keyboard accessible (`tabIndex={0}`, `Enter` / `Space` to select).
- **Structured Record Lists (Requirements, Templates, Model Configs, Git Files)**:
  - **Anti-Nesting Law**: Maximum two container layers (`Canvas -> Panel -> Hairline-divided Row`). Do not put bordered cards inside bordered cards when a `1px` top border (`--forge-border-subtle`) separates records cleanly.
- **Anchored Action Menus (`Popover Menu`)**:
  - Used for `2–5` immediate single-click commands (`···` -> `切换模型`, `重新运行`, `删除对话`).
  - Anchored `6px` from trigger edge, `min-width: 156px`, `8px` item radius, danger items separated and colored crimson (`#ff6961`).

### 4.5 Inputs, Form Fields & Composer (`ForgeField`, Inputs, `Composer`)

1. **Standard Form Controls (`ForgeField` + `<input>` / `<select>` / `<textarea>`)**:
   - **Explicit Label Above**: Every input must use `ForgeField` (or `<label>`) with a visible `12.5px` `600`-weight label above the field. Never use `placeholder` as the only label.
   - **Dimensions & Surface**: Single-line `<input>` and `<select>` use `36px` height (`30px` in compact toolbars), `10px` radius, recessed `--forge-surface-inset` fill, and `1px solid var(--forge-border-default)`.
   - **Focus & Validation**: `:focus-visible` transitions border to `--forge-accent` with `0 0 0 3px var(--forge-accent-ring)`. Validation errors bind via `aria-invalid="true"` + `ForgeField` `error` text in `--forge-danger-fg`.
2. **Search Inputs**:
   - `type="search"`, recessed `#07070999`, `34px` height, concise placeholder (`搜索任务、模型或状态`), instant client-side filtering with actionable empty state (`没有匹配的任务，请更换关键词或清空搜索`).
3. **Task & Chat Composer Capsule**:
   - **Unified Focus Container**: The outer `.codex-chat-composer-box` / `.codex-composer-card` owns the border, `16px–20px` radius, and `:focus-within` Ember glow; the inner `<textarea>` is borderless and auto-grows (`44px` -> `160px`).
   - **Bottom Control Bar**: Left side holds `30px` context/model triggers (`ExecutorBadge showChevron`); right side holds keyboard hint (`⌘ ↵`) and primary send/run or stop button.
4. **Form Dialog Visual Hierarchy (`.forge-dialog-form`)**:
   - **Dialog Shell & Proportions**: Use `ForgeDialog` (`size="sm"` for confirmations, `size="md"` for 1–4 field creation/edit forms, `size="lg"` for multi-section builders and model configs) with a top-right `✕` `IconButton` and a dedicated `footer`. Never render creation/edit forms in oversized legacy modal shells with boxy text `关闭` buttons, nested bordered panels, or full-width orange submit bars inside the form body.
   - **Non-Redundant Header**: `description` must clarify defaults, scope, or impact; never restate `title` (e.g. `新建项目` + `创建项目`).
   - **3-Tier Body Hierarchy** (never stack required, optional, and passive metadata with equal visual weight):
     - **Tier 1 — Primary Focus (`.forge-form-primary`)**: Place the core required field first (e.g. Project name, Requirement goal, Workflow name/source, Rule name) with a brighter primary label, `42px` hero `<input>` or `>= 112px` `<textarea>`, and concise `.forge-form-primary-help`. Never put optional fields or storage scope above the primary intent field.
     - **Tier 2 — Secondary / Optional Block (`.forge-form-secondary`)**: Group optional, secondary, or scheduling/permission controls inside a recessed panel with `.forge-form-section-head` (`.forge-form-section-title` + `.forge-form-section-tag` such as `可选 · 留空自动生成`), quieter `12px` muted labels, and 2-column `.forge-form-grid` (collapsing to 1 column at `<= 560px`) for peer controls. Use `.forge-form-secondary--context` for read-only reference context (e.g. clarification questions) and `.forge-form-row-list` / `.forge-form-row-item` for structured key-to-control mappings (e.g. per-node executors). Keep `SegmentedControl` self-sized (`align-self: flex-start`) rather than stretching an empty track across the panel.
     - **Tier 3 — Passive Footnote (`.forge-form-footnote`) & Summary Strip (`.forge-form-summary-strip`)**: Demote passive explanatory notes (e.g. SQLite storage summary) to a borderless muted line with an icon instead of a bordered box competing with inputs.
   - **Footer Contract**: Right-align `取消` (or `保存草稿`) and at most one `ember` primary submit button (`form={formId}`) inside `ForgeDialog` `footer`. When a left-side utility action is needed (e.g. `测试连接`), use `.forge-dialog__footer-split`. Guard parent dialog `onClose` while a nested sub-dialog (e.g. `WorkspaceDirectoryDialog`) is open so `Escape` closes only the topmost overlay.

### 4.6 Prompts, Alerts, Diagnostics & Execution Receipts (`ForgeAlert`, `DiagnosticCallout`, `ExecutionReceipt`)

Forge enforces a **4-Tier Feedback Hierarchy** so alerts never overlap or repeat:

| Tier | Component | When to Use | Rules |
| :--- | :--- | :--- | :--- |
| **1. Passive State** | `StatusBeacon` + `StatusBadge` | Live run/task status in headers, lists, cards. | Never use toast popups for normal state transitions streamed via SSE. |
| **2. Contextual Banner** | `ForgeAlert` (`info` / `success` / `warning` / `danger`) | Form validation, saved defaults, missing workspace path, settings feedback. | Place immediately adjacent to the form or toolbar that triggered it; include optional dismiss or action button. |
| **3. Turn Diagnostic** | `DiagnosticCallout` | CLI exit failures, API errors, or review gate failures inside an execution turn. | Left `3px` semantic rail + header + recessed monospace `<pre>` payload + inline `xs` `重试` action. |
| **4. Workbench Receipt** | `TaskReview` | Latest run in a task thread. | Successful single-node quick runs show a muted disclosure inside the reply. Other successful runs use a separate disclosure row. Expand once for metrics and routing. Omit zero retries. Keep the full `ExecutionReceipt` visible for live runs, failures, queued instructions, checks, previews and workspace actions. Avoid repeating errors from `DiagnosticCallout`. |

### 4.7 Forge Cat

Use the [black cat and hammer](../apps/forge/web/public/brand/forge.svg) for identity. Keep the original mark at rest in the navigation bar. `MascotCue` uses the square SVG icons below for status and guidance.

`ForgeCatCompanion` uses a [transparent sprite sheet](../apps/forge/web/public/brand/forge-companion.webp) for the task composer and first Requirement. Keep the paws aligned with the top edge of the composer and the greeting button clear of the input. Each expression occupies one square in the same 3 × 3 grid so changing expressions keeps the illustration in place.

| Ready | Listening | Idea | Forging |
| --- | --- | --- | --- |
| ![ready](../apps/forge/web/public/brand/forge-ready.svg) | ![listen](../apps/forge/web/public/brand/forge-listen.svg) | ![idea](../apps/forge/web/public/brand/forge-idea.svg) | ![forging](../apps/forge/web/public/brand/forge-forging.svg) |
| **Review** | **Accepted** | **No matches** | **Idle** |
| ![review](../apps/forge/web/public/brand/forge-review.svg) | ![celebrate](../apps/forge/web/public/brand/forge-celebrate.svg) | ![search](../apps/forge/web/public/brand/forge-search.svg) | ![sleep](../apps/forge/web/public/brand/forge-sleep.svg) |
| **Purr** | **Wink** | **Love** | |
| ![purr](../apps/forge/web/public/brand/forge-purr.svg) | ![wink](../apps/forge/web/public/brand/forge-wink.svg) | ![love](../apps/forge/web/public/brand/forge-love.svg) | |

- Keep the status text visible. Use `success` for a successful run and reserve `celebrate` for accepted work. Use `review` when the decomposition result is ready to inspect.
- Keep the companion clear of actionable controls. Click, Enter and Space cycle through greetings and return to the current expression after 1.8 seconds. Reduced motion keeps the expressions and removes the movement.

---

## 5. Global Interaction Logic & Spatial Anchoring Laws

### 5.1 Law of Spatial Proximity ("绝不跨区远程弹出")

> **Hard Rule**: Interacting with a trigger MUST NEVER silently open, expand, or mutate an inline panel in a distant region of the viewport.

- **Anti-Pattern (Forbidden)**: Clicking the `[ ● CLI · Codex CLI ▾ ]` pill inside the **bottom** chat composer and expanding an inline bar underneath the **top** thread header (`700px` away). Users lose visual continuity, miss that anything opened, or experience jarring scroll/layout shifts.
- **Required Pattern**: Choose the overlay surface strictly from the **Overlay Decision Matrix** below.

### 5.2 Overlay Decision Matrix (`Popover` vs `ForgeDialog` vs `Side Panel` vs `Inline Accordion`)

| Pattern | Trigger Relationship | Use Cases in Forge | Dismissal & Commit Contract |
| :--- | :--- | :--- | :--- |
| **1. Anchored Popover Menu** | Anchored `6px` from the trigger button; flips within viewport bounds. | `···` thread actions (`切换模型`, `重新运行`, `删除对话`), branch quick-menu, New Task execution strategy. | `2–5` immediate 1-click actions. Closes on item click, outside pointer down, or `Escape`. |
| **2. Modal Dialog (`ForgeDialog`)** | Centered frosted backdrop overlay (`role="dialog"`, `aria-modal="true"`). Works identically regardless of which trigger opened it. | **Switching Task Models & Collaboration Mode** (from bottom `Codex CLI ▾` pill OR top `··· -> 切换模型`), New Task models and settings (`更多设置`), workspace directory selection, project automation editors, New/Manage Project, Import/Build Workflow, Destructive Confirmations. | Explicit header + `✕` `IconButton` + draft state + footer (`取消` + primary `保存/确认`). Clicking backdrop or pressing `Escape` cancels without mutating state and **restores focus to the trigger**. |
| **3. Split Side Panel** | Persistent docked column beside main stage (`border-left`). | `变更` (`GitChangesPanel`) side-by-side diff & commit inspector. | Toggled via `aria-pressed` toolbar button (`变更`) or panel `✕` close; preserves chat scroll position. |
| **4. Local Inline Disclosure** | Expands **immediately below** (`0–8px`) its own trigger row inside the same card. | `ExecutionTraceSection` (`已执行 N 个步骤`), `checks` stdout/stderr `<details>`. | Expands in-place beneath its summary bar. |

### 5.3 Keyboard, Focus & Async State Contracts

1. **Focus Management**:
   - Opening `ForgeDialog` moves focus inside the dialog panel and locks background scroll.
   - Closing `ForgeDialog` (via `Escape`, backdrop click, `✕`, or Save) restores keyboard focus to the exact trigger element (`returnFocus`).
2. **Keyboard Shortcuts**:
   - `Enter` (without `Shift`, non-IME): Sends message in single-turn chat composer.
   - `Shift + Enter`: Inserts newline in chat composer.
   - `⌘/Ctrl + Enter`: Submits multi-line New Task composer or modal forms.
   - `Escape`: Dismisses topmost open popover or `ForgeDialog`.
3. **Optimistic Stability & Async Guards**:
   - Buttons executing async requests disable in-place with clear progress copy (`保存中…`, `启动中…`) while preserving `min-height` and button order.
   - Never use `window.alert`; use `ForgeAlert` for recoverable errors and `ForgeDialog` (or explicit confirm) for destructive actions.

---

## 6. Pre-Delivery Verification Checklist

- **Zero White Glare**: Every `<select>`, `<option>`, `<input>`, `<pre>`, modal, and badge renders on dark surfaces (`color-scheme: dark`).
- **Optical Alignment**. Check sibling text controls at the same size, including hover, focus and disabled states. Compare computed heights, radii and borders at desktop and 320px in English and Chinese. Verify that square `IconButton`s measure `32×32` or `36×36` with unclipped `16×16` SVGs.
- **No Duplicate Telemetry**: Error messages, project summaries, and eyebrows appear once in their canonical component.
- **Form Dialog Hierarchy**: Every creation/edit dialog uses `ForgeDialog` with a dedicated `footer`, puts the required primary input first (`.forge-form-primary`), subordinates optional/advanced fields in `.forge-form-secondary`, and keeps passive notes as `.forge-form-footnote` (no flat plain-form stacks or full-width in-body orange submit bars).
- **Responsive Collapse**: Split layouts collapse cleanly at `<= 960px` and remain operable down to `320px` width.
