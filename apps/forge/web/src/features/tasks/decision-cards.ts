import { z } from "zod";

export type DecisionOption = {
  key: string;
  label: string;
  description?: string;
  recommended: boolean;
};

export type DecisionQuestion = {
  id: string;
  index: number;
  title: string;
  context?: string;
  multiSelect: boolean;
  options: DecisionOption[];
};

export type ParsedDecisionPrompt = {
  source: "protocol" | "markdown";
  questions: DecisionQuestion[];
};

export type DecisionSelectionMap = Record<string, string[]>;
export type DecisionNoteMap = Record<string, string>;

const protocolOptionSchema = z.object({
  key: z.string().trim().min(1).max(24),
  label: z.string().trim().min(1).max(200),
  description: z.string().trim().max(600).optional(),
  recommended: z.boolean().optional().default(false)
});

const protocolQuestionSchema = z.object({
  id: z.string().trim().min(1).max(40).optional(),
  title: z.string().trim().min(1).max(300),
  context: z.string().trim().max(400).optional(),
  multiSelect: z.boolean().optional().default(false),
  options: z.array(protocolOptionSchema).min(2).max(8)
});

const protocolPayloadSchema = z.object({
  questions: z.array(protocolQuestionSchema).min(1).max(10)
});

const RECOMMENDED_RE = /(?:^|[\s,，、/·(（])(?:默认推荐|强烈推荐|推荐|建议|recommended|preferred)(?:$|[\s,，、/·)）:：])/i;
const MULTI_SELECT_RE = /(?:可多选|多选|任选多项|select\s+all|multi[- ]?select|multiple\s+options?)/i;
const QUESTION_CUE_RE = /[?？]\s*$|(?:请选择|请确认|需.*拍板|拍板|取舍|你希望|你更倾向|倾向|选择哪种|选哪|采用哪种|如何处理|是否允许|是否应|which\s+option|please\s+choose|would\s+you\s+prefer|how\s+should\s+we)/i;

const PLAN_INDEX_MAP: Record<string, number> = {
  "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6,
  "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6,
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6
};

function stripInlineFormatting(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\*+|\*+$/g, "")
    .trim();
}

function splitMetaHint(metaRaw: string): { recommended: boolean; summary: string } {
  const cleaned = stripInlineFormatting(metaRaw);
  const recommended = RECOMMENDED_RE.test(cleaned);
  const summary = cleaned
    .replace(/(?:默认推荐|强烈推荐|推荐|建议|recommended|preferred)/gi, "")
    .replace(/^[\s,，、·:：/—–-]+|[\s,，、·:：/—–-]+$/g, "")
    .trim();
  return { recommended, summary };
}

function parseOptionLine(line: string): DecisionOption | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Strip optional list bullet prefix
  const withoutBullet = trimmed.replace(/^[-*+]\s+/, "");

  // Case 1: Letter option A..H (e.g. **A（推荐，实力 + 收集 + 周期榜）**：..., **B**：..., A. ...)
  const letterMatch =
    /^(?:\*\*|__)?([A-H])(?:\*\*|__)?(?:\s*[（(]([^）)\n]{1,80})[）)])?(?:\*\*|__)?(?:\s*[:：.、)\-—–]\s*(.*))?$/.exec(
      withoutBullet
    );

  if (letterMatch) {
    const key = letterMatch[1]!;
    const metaRaw = letterMatch[2] ?? "";
    const restRaw = (letterMatch[3] ?? "").trim();
    const hasDelimiter = /[:：.、)\-—–]/.test(withoutBullet.slice(key.length));
    if (!metaRaw && !hasDelimiter) return null;
    if (!metaRaw && !restRaw) return null;

    // Avoid matching regular capitalized words or single-letter abbreviations in prose like "A. Einstein"
    if (!trimmed.startsWith("-") && !trimmed.startsWith("*") && !trimmed.startsWith("+") && !withoutBullet.startsWith("**") && !withoutBullet.startsWith("__") && !metaRaw) {
      if (!/^[A-H]\s*[:：)\-—–]/.test(withoutBullet)) return null;
    }

    const { recommended, summary } = splitMetaHint(metaRaw);
    const cleanedRest = stripInlineFormatting(restRaw);
    const restRecommended = !recommended && /^(?:[（(]?\s*(?:推荐|建议|recommended)\s*[）)]?\s*[:：\-—–]?\s*)/i.test(cleanedRest);
    const bodyText = restRecommended
      ? cleanedRest.replace(/^(?:[（(]?\s*(?:推荐|建议|recommended)\s*[）)]?\s*[:：\-—–]?\s*)/i, "").trim()
      : cleanedRest;

    if (summary) {
      return {
        key,
        label: summary,
        description: bodyText || undefined,
        recommended: recommended || restRecommended
      };
    }

    if (!bodyText) return null;
    return {
      key,
      label: bodyText,
      recommended: recommended || restRecommended
    };
  }

  // Case 2: Named scheme option (e.g. **方案一（推荐）**：..., 方案 A：..., Option 1: ...)
  const schemeMatch =
    /^(?:\*\*|__)?((?:方案|选项|Option)\s*[A-F1-6一二三四五六])(?:\*\*|__)?(?:\s*[（(]([^）)\n]{1,80})[）)])?(?:\*\*|__)?\s*[:：.、\-—–]\s*(.+)$/i.exec(
      withoutBullet
    );

  if (schemeMatch) {
    const rawKey = schemeMatch[1]!.replace(/\s+/g, " ").trim();
    const metaRaw = schemeMatch[2] ?? "";
    const bodyText = stripInlineFormatting(schemeMatch[3] ?? "");
    if (!bodyText) return null;
    const { recommended, summary } = splitMetaHint(metaRaw);
    return {
      key: rawKey,
      label: summary || bodyText,
      description: summary ? bodyText : undefined,
      recommended
    };
  }

  return null;
}

function hasConsistentOptionKeys(options: DecisionOption[]): boolean {
  if (options.length < 2 || options.length > 6) return false;
  const keys = options.map((opt) => opt.key.toUpperCase());
  if (new Set(keys).size !== keys.length) return false;

  // Letter sequence starting at A: A, B, [C, ...]
  if (keys.every((key) => /^[A-H]$/.test(key))) {
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i]!.charCodeAt(0) !== 65 + i) return false;
    }
    return true;
  }

  // Scheme sequence: 方案一/方案二, 方案1/方案2, Option 1/Option 2, 方案A/方案B
  const schemeIndices: number[] = [];
  for (const opt of options) {
    const m = /^(?:方案|选项|Option)\s*([A-F1-6一二三四五六])$/i.exec(opt.key);
    if (!m) return false;
    const idx = PLAN_INDEX_MAP[m[1]!.toUpperCase()];
    if (!idx) return false;
    schemeIndices.push(idx);
  }
  for (let i = 0; i < schemeIndices.length; i += 1) {
    if (schemeIndices[i] !== i + 1) return false;
  }
  return true;
}

function parseProtocolBlock(source: string): ParsedDecisionPrompt | null {
  const match = /```forge-decisions\s*\n([\s\S]*?)```/m.exec(source);
  if (!match) return null;
  try {
    const raw = JSON.parse(match[1]!);
    const parsed = protocolPayloadSchema.safeParse(raw);
    if (!parsed.success) return null;
    return {
      source: "protocol",
      questions: parsed.data.questions.map((q, idx) => ({
        id: q.id || `q${idx + 1}`,
        index: idx + 1,
        title: q.title,
        context: q.context,
        multiSelect: q.multiSelect,
        options: q.options.map((opt) => ({
          key: opt.key,
          label: opt.label,
          description: opt.description,
          recommended: opt.recommended
        }))
      }))
    };
  } catch {
    return null;
  }
}

function isQuestionHeaderLine(line: string): { title: string; numbered: boolean } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Ordered list item: 1. **Title** or 1) Title
  const olMatch = /^(\d+)[.)、]\s+(.+)$/.exec(trimmed);
  if (olMatch) {
    const title = stripInlineFormatting(olMatch[2]!);
    if (title.length >= 2 && title.length <= 240) {
      return { title, numbered: true };
    }
  }

  // Heading: ### 1. Title or #### Question
  const headingMatch = /^#{2,4}\s+(?:\d+[.)、]\s*)?(.+)$/.exec(trimmed);
  if (headingMatch) {
    const title = stripInlineFormatting(headingMatch[1]!);
    if (title.length >= 2 && title.length <= 240) {
      return { title, numbered: false };
    }
  }

  // Standalone bold question line: **1. ...?** or **...？**
  const boldMatch = /^\*\*(?:\d+[.)、]\s*)?([^*]+)\*\*[:：]?$/.exec(trimmed);
  if (boldMatch) {
    const title = stripInlineFormatting(boldMatch[1]!);
    if (title.length >= 2 && title.length <= 240) {
      return { title, numbered: false };
    }
  }

  return null;
}

function parseMarkdownDecisions(source: string): ParsedDecisionPrompt | null {
  const rawLines = source.replace(/\r\n/g, "\n").split("\n");
  // Strip fenced code blocks line-by-line so code examples never trigger false positives
  const lines: string[] = [];
  let inFence = false;
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      lines.push("");
      continue;
    }
    lines.push(inFence ? "" : line);
  }

  type Candidate = {
    title: string;
    context?: string;
    options: DecisionOption[];
    numbered: boolean;
  };

  const candidates: Candidate[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Attempt 1: Question header followed by option lines (with optional 1-2 context lines)
    const header = isQuestionHeaderLine(line);
    if (header && !parseOptionLine(line)) {
      const options: DecisionOption[] = [];
      const contextLines: string[] = [];
      let j = i + 1;
      let nonOptionStreak = 0;

      while (j < lines.length) {
        const nextLine = lines[j]!;
        const nextTrimmed = nextLine.trim();
        if (!nextTrimmed) {
          j += 1;
          continue;
        }
        const opt = parseOptionLine(nextLine);
        if (opt) {
          options.push(opt);
          nonOptionStreak = 0;
          j += 1;
          continue;
        }
        // Stop when encountering another question header, heading, or horizontal rule
        if (
          options.length > 0 ||
          isQuestionHeaderLine(nextLine) ||
          /^#{1,4}\s+/.test(nextTrimmed) ||
          /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed)
        ) {
          break;
        }
        // Allow up to 2 short context bullets/lines between question title and options
        nonOptionStreak += 1;
        if (nonOptionStreak > 2) break;
        const cleanContext = stripInlineFormatting(nextTrimmed.replace(/^[-*+]\s+/, ""));
        if (cleanContext) contextLines.push(cleanContext);
        j += 1;
      }

      if (hasConsistentOptionKeys(options)) {
        candidates.push({
          title: header.title,
          context: contextLines.length > 0 ? contextLines.join(" ") : undefined,
          options,
          numbered: header.numbered
        });
        i = j;
        continue;
      }
    }

    // Attempt 2: Direct option group preceded by a question-like paragraph line
    const firstOpt = parseOptionLine(line);
    if (firstOpt) {
      const options: DecisionOption[] = [firstOpt];
      let j = i + 1;
      while (j < lines.length) {
        const nextTrimmed = lines[j]!.trim();
        if (!nextTrimmed) {
          // Only peek past a single blank line if the next non-blank line is also an option
          if (j + 1 < lines.length && parseOptionLine(lines[j + 1]!)) {
            j += 1;
            continue;
          }
          break;
        }
        const nextOpt = parseOptionLine(lines[j]!);
        if (!nextOpt) break;
        options.push(nextOpt);
        j += 1;
      }

      if (hasConsistentOptionKeys(options)) {
        // Look back up to 2 non-empty lines for a question prompt
        let promptLine = "";
        for (let k = i - 1; k >= Math.max(0, i - 3); k -= 1) {
          const prev = lines[k]!.trim();
          if (!prev) continue;
          promptLine = stripInlineFormatting(prev.replace(/^#{1,4}\s+/, "").replace(/^[-*+]\s+/, ""));
          break;
        }
        if (promptLine && QUESTION_CUE_RE.test(promptLine)) {
          candidates.push({
            title: promptLine,
            options,
            numbered: false
          });
          i = j;
          continue;
        }
      }
    }

    i += 1;
  }

  if (candidates.length === 0) return null;

  // Extra guard for single unnumbered block: must look like an actual decision/question
  if (candidates.length === 1) {
    const only = candidates[0]!;
    const hasRec = only.options.some((opt) => opt.recommended);
    const hasCue =
      QUESTION_CUE_RE.test(only.title) ||
      (only.context ? QUESTION_CUE_RE.test(only.context) : false);
    if (!hasCue && !hasRec) return null;
  }

  return {
    source: "markdown",
    questions: candidates.map((candidate, idx) => ({
      id: `q${idx + 1}`,
      index: idx + 1,
      title: candidate.title,
      context: candidate.context,
      multiSelect:
        MULTI_SELECT_RE.test(candidate.title) ||
        (candidate.context ? MULTI_SELECT_RE.test(candidate.context) : false),
      options: candidate.options
    }))
  };
}

export function parseDecisionPrompt(content: string): ParsedDecisionPrompt | null {
  if (!content.trim()) return null;
  return parseProtocolBlock(content) ?? parseMarkdownDecisions(content);
}

export function buildRecommendedSelections(
  questions: DecisionQuestion[]
): DecisionSelectionMap {
  const next: DecisionSelectionMap = {};
  for (const question of questions) {
    const rec = question.options.filter((opt) => opt.recommended);
    if (rec.length > 0) {
      next[question.id] = question.multiSelect
        ? rec.map((opt) => opt.key)
        : [rec[0]!.key];
    }
  }
  return next;
}

export function toggleDecisionOption(
  current: DecisionSelectionMap,
  question: Pick<DecisionQuestion, "id" | "multiSelect">,
  key: string
): DecisionSelectionMap {
  const prev = current[question.id] ?? [];
  if (question.multiSelect) {
    const next = prev.includes(key)
      ? prev.filter((item) => item !== key)
      : [...prev, key];
    return { ...current, [question.id]: next };
  }
  return {
    ...current,
    [question.id]: prev[0] === key ? [] : [key]
  };
}

export function countAnsweredQuestions(
  questions: DecisionQuestion[],
  selections: DecisionSelectionMap,
  customNotes: DecisionNoteMap
): number {
  let answered = 0;
  for (const q of questions) {
    const chosen = selections[q.id] ?? [];
    const note = customNotes[q.id]?.trim() ?? "";
    if (chosen.length > 0 || note.length > 0) {
      answered += 1;
    }
  }
  return answered;
}

function summarizeOption(option: DecisionOption): string {
  const shortLabel =
    option.label.length > 36 ? `${option.label.slice(0, 36).trim()}…` : option.label;
  return option.description
    ? `${option.key}（${shortLabel}）`
    : `${option.key}（${shortLabel}）`;
}

function summarizeOptionEn(option: DecisionOption): string {
  const shortLabel =
    option.label.length > 44 ? `${option.label.slice(0, 44).trim()}…` : option.label;
  return `${option.key} (${shortLabel})`;
}

export function formatDecisionReply(
  questions: DecisionQuestion[],
  selections: DecisionSelectionMap,
  customNotes: DecisionNoteMap,
  locale: "zh" | "en"
): string {
  const isZh = locale === "zh";
  const lines: string[] = [];

  for (const question of questions) {
    const chosenKeys = selections[question.id] ?? [];
    const note = customNotes[question.id]?.trim() ?? "";
    if (chosenKeys.length === 0 && !note) continue;

    const chosenOptions = chosenKeys
      .map((key) => question.options.find((opt) => opt.key === key))
      .filter((opt): opt is DecisionOption => Boolean(opt));

    const parts: string[] = [];
    if (chosenOptions.length > 0) {
      parts.push(
        chosenOptions
          .map((opt) => (isZh ? summarizeOption(opt) : summarizeOptionEn(opt)))
          .join(isZh ? "、" : ", ")
      );
    }
    if (note) {
      parts.push(
        chosenOptions.length > 0
          ? isZh
            ? `补充：${note}`
            : `Note: ${note}`
          : note
      );
    }

    const prefix = questions.length > 1 ? `${question.index}. ${question.title}：` : `${question.title}：`;
    const enPrefix = questions.length > 1 ? `${question.index}. ${question.title}: ` : `${question.title}: `;
    lines.push(
      isZh
        ? `${prefix}选 ${parts.join("；")}`
        : `${enPrefix}${parts.join("; ")}`
    );
  }

  if (lines.length === 0) return "";
  if (lines.length === 1) {
    return isZh ? `确认方案：${lines[0]}` : `Confirmed choice: ${lines[0]}`;
  }
  return isZh
    ? `确认以下选择，请继续：\n${lines.join("\n")}`
    : `Confirmed choices, please proceed:\n${lines.join("\n")}`;
}
