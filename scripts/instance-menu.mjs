import { stripVTControlCharacters, styleText } from "node:util";

const dim = text => styleText("gray", text);
const accent = text => styleText("cyan", text);
const bold = text => styleText("bold", text);
const states = {
  healthy: ["green", "● 运行中"], stopped: ["gray", "○ 已停止"],
  occupied: ["yellow", "● 端口占用"], unhealthy: ["red", "● 异常"],
  unsupported: ["yellow", "暂不支持托管"], error: ["red", "检查失败"]
};

const segments = new Intl.Segmenter("zh", { granularity: "grapheme" });
function cells(text) {
  let size = 0;
  for (const { segment } of segments.segment(stripVTControlCharacters(text))) {
    size += /[\p{Script=Han}\p{Script=Hangul}\p{Script=Kana}\p{Script=Hira}\p{Emoji_Presentation}\u3000-\u303f\uff01-\uff60]/u.test(segment) ? 2 : 1;
  }
  return size;
}

function spread(left, right, width) {
  const space = width - cells(left) - cells(right);
  return left + (space < 2 ? "\n" : " ".repeat(space)) + right;
}

function commands(actions, width) {
  const lines = [];
  let line = "";
  for (const [key, label] of actions) {
    const entry = accent("[" + key + "]") + " " + label;
    if (line && cells(line) + 3 + cells(entry) > width) {
      lines.push(line);
      line = "";
    }
    line += (line ? "   " : "") + entry;
  }
  return [...lines, line].join("\n");
}

function frame(title, summary, columns) {
  const width = Math.min(columns - 1, 100);
  const rule = dim("─".repeat(Math.max(1, width)));
  const header = spread(accent(bold("▰ FORGE")) + dim("  /  ") + bold(title), summary, width);
  return { width, rule, header };
}

export function renderInstances(rows, defaultId, columns = 80) {
  const running = rows.filter(({ info }) => info.status === "healthy").length;
  const { header, rule, width } = frame("服务管理", bold(running + " / " + rows.length) + " 运行中", columns);
  const lines = [header, rule];
  const nameWidth = Math.max(...rows.map(({ item }, i) => Math.max(
    String(i + 1).length + 5 + cells(item.name),
    6 + cells(item.id) + (item.id === defaultId ? 7 : 0)
  )));
  const versionWidth = Math.max(12, ...rows.map(({ info }) => cells(info.revision ?? "")));
  const addressWidth = Math.max(24, ...rows.map(({ item, info }) => 9 + cells(info.workspace ?? item.workspace)));
  const statusWidth = Math.max(10, ...rows.map(({ info }) => cells(states[info.status][1]) + 2));
  const widths = [nameWidth, statusWidth, addressWidth, versionWidth + 2];
  const extra = width - widths.reduce((n, w) => n + w, 8 + String(rows.length).length);
  const wide = extra >= 0;
  for (let i = 0; i < extra; i++) widths[i % widths.length]++;
  const table = (...fields) => fields.map((field, i) =>
    field + " ".repeat(Math.max(0, (widths[i] ?? 0) - cells(field)))).join("").trimEnd();
  if (wide) lines.push(dim(table("    服务", "状态", "访问地址", "版本", "快捷键")));
  for (const [i, { item, info }] of rows.entries()) {
    const [color, state] = states[info.status];
    const label = styleText(color, state);
    const name = accent("[" + (i + 1) + "]") + " " + bold(item.name);
    const id = item.id + (item.id === defaultId ? " · 默认" : "");
    const port = info.port ?? item.port;
    const url = "http://localhost:" + port;
    const mode = info.watch ? "源码监听"
      : item.runtime === "managed" ? (info.driver === "detached" ? "独立托管" : "系统托管")
      : "后台运行";
    const shortcut = info.status === "healthy" && !info.watch ? accent("[r" + (i + 1) + "]") + " 重启" : "";
    const policy = item.runtime === "background" ? "重建源码" : item.restartPolicy === "installed" ? "当前版本" : "最新提交";
    const workspace = "工作区 " + (info.workspace ?? item.workspace);
    const pid = info.pid && info.pid !== "-" ? "PID " + info.pid : "";
    const revision = info.revision ?? "—";
    lines.push("");
    if (wide) {
      lines.push(table(name, label, url, revision, shortcut));
      lines.push(dim(table("    " + id, mode, workspace, pid, shortcut ? policy : "")));
    } else {
      lines.push(spread(name + "  " + label, shortcut, width));
      const detail = shortcut ? policy : mode;
      lines.push(spread(url, dim(detail), width));
      lines.push(dim(spread(shortcut ? id + " · " + mode : id, [revision, pid].filter(Boolean).join(" · "), width)));
      if (workspace !== "工作区 default") lines.push(dim(workspace));
    }
    if (port !== item.port) lines.push(styleText("yellow", "    配置端口 " + item.port));
    if (info.error) lines.push(styleText("red", "    " + info.error));
  }
  lines.push("", rule, commands([["a", "新增实例"], ["c", "编辑配置"], ["d", "环境诊断"], ["回车", "刷新"], ["q", "退出"]], width));
  return "\n" + lines.join("\n");
}

export function renderFailure(item, action, info, reason) {
  const label = { start: "启动", share: "共享迁移", restart: "重启", upgrade: "升级", rollback: "回退" }[action];
  const current = info.status === "healthy"
    ? "当前运行版本 " + (info.revision ?? "未知") + " · PID " + info.pid
    : "当前状态 " + states[info.status][1] + "，无法确认运行版本";
  const hint = /^Wait for (work|running tasks)/.test(reason)
    ? "请等待任务和工作流结束后重试。"
    : reason.includes("./forge.sh stop main")
      ? "建议顺序  ./forge.sh stop main && ./forge.sh start " + item.id + " && ./forge.sh start main"
      : "查看日志  ./forge.sh logs " + item.id;
  return [
    styleText("red", bold("【" + label + "失败】" + item.name + " (" + item.id + " · " + (info.port ?? item.port) + ")")),
    "原因  " + reason,
    styleText("yellow", current),
    hint
  ].join("\n");
}

export function renderActions(item, columns = 80) {
  const daemon = item.runtime === "managed";
  const installed = item.restartPolicy === "installed";
  const { header, rule, width } = frame(item.name, dim(item.id + " · " + (daemon ? "系统托管" : "后台运行")), columns);
  return ["", header, rule,
    commands([["1", "启动"], ["2", "停止"], ["3", daemon ? (installed ? "重启当前版本" : "按最新提交重启") : "重新构建并重启"], ["4", "日志"]], width),
    commands([...(daemon ? [["5", "升级到本地 HEAD"], ["6", "回退"]] : [["5", "前台监听"]]), ["e", "导出诊断日志"], ["c", "编辑配置"], ["0", "返回"]], width),
    dim(!daemon ? "重启会重新构建当前源码，包含未提交的改动。" : installed
      ? "重启保留当前版本，升级会构建本地最新提交。"
      : "重启跟随本地 HEAD，提交未变时复用已安装版本。")
  ].join("\n");
}
