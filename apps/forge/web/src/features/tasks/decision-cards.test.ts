import { describe, expect, it } from "vitest";
import {
  buildRecommendedSelections,
  countAnsweredQuestions,
  formatDecisionReply,
  parseDecisionPrompt,
  toggleDecisionOption
} from "./decision-cards";

const SCREENSHOT_SAMPLE = `## 二、需你拍板的 3 个产品取舍

改动会实质调整现行计分与榜单口径 ([question-me-rating.md](file:///home/jonasliang/.forge/worktrees/task-zYvsR1/docs/wiki/domain/ratings/question-me-rating.md))，确认这 3 点后我就能直接落代码、补测试并做浏览器验收：

1. **全结局收集之后，是否允许“重复破案”继续涨分？**
   - **A（推荐，实力 + 收集 + 周期榜）**：总榜分数由「各案最高精进分 + 无瑕奖励 + 全线索/全结局图鉴分」构成（上限约 900–1000 分，需多周目深度游玩，杜绝无脑挂机刷分）；同时增加「近期榜（如本月/本周破案榜）」，靠周期重置和累计破案/高分刺激老玩家持续回来玩。
   - **B（持续成长型总榜）**：在「精进分 + 图鉴分」之外，每次完整结案额外给递减的侦探资历分。
   - **C（纯上限收集总榜）**：不做周期榜也不给重复通关加分，只靠图鉴与里程碑拉高总分上限。

2. **结局好坏（如钟案救援结果、列车双全/拦人）是否应直接影响单局得分？**
   - 原规范明确写过“分数不代表救援或保全成功”。你希望：
   - **A（推荐）**：单局推理分仍只评调查与推理，但把特殊结局计入排行榜图鉴/成就加分。
   - **B**：直接让好结局单局分数高于坏结局。

3. **历史下线案件《雨港追赃》（80 分）如何处理？**
   - **A（推荐）**：移出当前总分计算，改为排行榜内的「典藏老侦探」纪念标，保证新老玩家上限公平可竞争。
   - **B**：继续保留 80 分计入总分。
`;

describe("parseDecisionPrompt", () => {
  it("extracts multi-question decision lists with recommendations and context", () => {
    const parsed = parseDecisionPrompt(SCREENSHOT_SAMPLE);
    expect(parsed).not.toBeNull();
    expect(parsed!.source).toBe("markdown");
    expect(parsed!.questions).toHaveLength(3);

    const [q1, q2, q3] = parsed!.questions;
    expect(q1!.title).toBe("全结局收集之后，是否允许“重复破案”继续涨分？");
    expect(q1!.options).toHaveLength(3);
    expect(q1!.options[0]).toMatchObject({
      key: "A",
      label: "实力 + 收集 + 周期榜",
      recommended: true
    });
    expect(q1!.options[0]!.description).toContain("总榜分数由");
    expect(q1!.options[1]).toMatchObject({
      key: "B",
      label: "持续成长型总榜",
      recommended: false
    });

    expect(q2!.context).toContain("分数不代表救援或保全成功");
    expect(q2!.options).toHaveLength(2);
    expect(q2!.options[0]!.recommended).toBe(true);
    expect(q2!.options[1]!.recommended).toBe(false);

    expect(q3!.options).toHaveLength(2);
    expect(q3!.options[0]!.recommended).toBe(true);
  });

  it("extracts explicit forge-decisions protocol fenced blocks", () => {
    const content = [
      "Please confirm the rollout approach:",
      "```forge-decisions",
      JSON.stringify({
        questions: [
          {
            id: "rollout",
            title: "How should we deploy?",
            options: [
              { key: "A", label: "Canary 10%", description: "Roll out gradually.", recommended: true },
              { key: "B", label: "Full release", description: "Ship to everyone now." }
            ]
          }
        ]
      }),
      "```"
    ].join("\n");

    const parsed = parseDecisionPrompt(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.source).toBe("protocol");
    expect(parsed!.questions[0]!.id).toBe("rollout");
    expect(parsed!.questions[0]!.options[0]!.recommended).toBe(true);
  });

  it("supports single direct question with Chinese scheme options", () => {
    const content = [
      "你更倾向采用哪种迁移策略？",
      "- **方案一（推荐）**：停机一次性迁移数据表。",
      "- **方案二**：双写灰度迁移，成本较高但零停机。"
    ].join("\n");

    const parsed = parseDecisionPrompt(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.questions).toHaveLength(1);
    expect(parsed!.questions[0]!.options.map((opt) => opt.key)).toEqual(["方案一", "方案二"]);
    expect(parsed!.questions[0]!.options[0]!.recommended).toBe(true);
  });

  it("ignores normal prose, code blocks, and non-decision bullet lists", () => {
    const codeOnly = [
      "Here is a sample quiz template:",
      "```markdown",
      "1. Choose an option?",
      "- A: One",
      "- B: Two",
      "```"
    ].join("\n");
    expect(parseDecisionPrompt(codeOnly)).toBeNull();

    const plainNotes = [
      "Completed the following updates:",
      "1. Updated database migration script.",
      "- Added index on tasks table",
      "- Updated unit tests",
      "2. Verified build passes."
    ].join("\n");
    expect(parseDecisionPrompt(plainNotes)).toBeNull();

    const nonSequentialLetters = [
      "Module overview:",
      "- C: Core runtime",
      "- E: Execution layer"
    ].join("\n");
    expect(parseDecisionPrompt(nonSequentialLetters)).toBeNull();
  });

  it("builds recommended selections, toggles single/multi options, and formats replies", () => {
    const parsed = parseDecisionPrompt(SCREENSHOT_SAMPLE)!;
    const rec = buildRecommendedSelections(parsed.questions);
    expect(rec).toEqual({ q1: ["A"], q2: ["A"], q3: ["A"] });
    expect(countAnsweredQuestions(parsed.questions, rec, {})).toBe(3);

    // Single select switches and unselects
    const switched = toggleDecisionOption(rec, parsed.questions[0]!, "B");
    expect(switched.q1).toEqual(["B"]);
    const cleared = toggleDecisionOption(switched, parsed.questions[0]!, "B");
    expect(cleared.q1).toEqual([]);

    // Multi select toggles independently
    const multi = toggleDecisionOption({}, { id: "m1", multiSelect: true }, "A");
    const multi2 = toggleDecisionOption(multi, { id: "m1", multiSelect: true }, "B");
    expect(multi2.m1).toEqual(["A", "B"]);
    const multi3 = toggleDecisionOption(multi2, { id: "m1", multiSelect: true }, "A");
    expect(multi3.m1).toEqual(["B"]);

    const zhReply = formatDecisionReply(
      parsed.questions,
      { q1: ["A"], q2: ["B"], q3: ["A"] },
      { q2: "仅在困难模式生效" },
      "zh"
    );
    expect(zhReply).toContain("确认以下选择，请继续：");
    expect(zhReply).toContain("1. 全结局收集之后，是否允许“重复破案”继续涨分？：选 A（实力 + 收集 + 周期榜）");
    expect(zhReply).toContain("补充：仅在困难模式生效");
    expect(zhReply).toContain("3. 历史下线案件《雨港追赃》（80 分）如何处理？：选 A");

    const enReply = formatDecisionReply(
      [parsed.questions[0]!],
      { q1: ["A"] },
      {},
      "en"
    );
    expect(enReply).toContain("Confirmed choice:");
    expect(enReply).toContain("A (实力 + 收集 + 周期榜)");
  });
});
