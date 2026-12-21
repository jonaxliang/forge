import { ForgeButton } from "@forge/ui";
import { Fragment, type ReactNode, useState } from "react";

type MarkdownMessageProps = {
  content: string;
  locale: "zh" | "en";
  isStreaming?: boolean;
};

type MarkdownBlock =
  | { type: "code"; lang: string; content: string }
  | { type: "heading"; level: number; text: string }
  | { type: "hr" }
  | { type: "blockquote"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "paragraph"; lines: string[] };

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (supports unclosed fence during live streaming!)
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)/);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length && lines[i]!.trim().startsWith("```")) {
        i += 1;
      }
      blocks.push({
        content: codeLines.join("\n"),
        lang,
        type: "code"
      });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        level: headingMatch[1]!.length,
        text: headingMatch[2]!.trim(),
        type: "heading"
      });
      i += 1;
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1]!)
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.trim() && lines[i]!.includes("|")) {
        rows.push(splitTableRow(lines[i]!));
        i += 1;
      }
      blocks.push({ headers, rows, type: "table" });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ lines: quoteLines, type: "blockquote" });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ items, type: "ul" });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push({ items, type: "ol" });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const curr = lines[i]!;
      const currTrim = curr.trim();
      if (
        !currTrim ||
        currTrim.startsWith("```") ||
        /^(#{1,4})\s+/.test(currTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(currTrim) ||
        currTrim.startsWith(">") ||
        /^[-*+]\s+/.test(currTrim) ||
        /^\d+[.)]\s+/.test(currTrim) ||
        (curr.includes("|") &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]!))
      ) {
        break;
      }
      paraLines.push(curr);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ lines: paraLines, type: "paragraph" });
    } else {
      i += 1;
    }
  }

  return blocks;
}

function isSafeHref(href: string): boolean {
  const lower = href.trim().toLowerCase();
  return (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("mailto:")
  );
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);
  let keyCounter = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `md-inline-${keyCounter++}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code className="md-inline-code" key={key}>
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key}>{renderInlineMarkdown(token.slice(2, -2))}</strong>);
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(<del key={key}>{renderInlineMarkdown(token.slice(2, -2))}</del>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key}>{renderInlineMarkdown(token.slice(1, -1))}</em>);
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      if (isSafeHref(href)) {
        nodes.push(
          <a
            className="md-link"
            href={href}
            key={key}
            rel="noopener noreferrer"
            target="_blank"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = tokenRegex.lastIndex;
    match = tokenRegex.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function CodeBlock({
  lang,
  content,
  locale
}: {
  lang: string;
  content: string;
  locale: "zh" | "en";
}) {
  const [copied, setCopied] = useState(false);
  const isZh = locale === "zh";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  }

  return (
    <div className="codex-chat-code-block md-code-block">
      <div className="md-code-header">
        <span className="codex-chat-code-lang">{lang || "code"}</span>
        <ForgeButton variant="custom"
          aria-label={isZh ? "复制代码块" : "Copy code block"}
          className={`md-code-copy-btn${copied ? " is-copied" : ""}`}
          onClick={() => void handleCopy()}
          type="button"
        >
          {copied ? (isZh ? "✓ 已复制" : "✓ Copied") : isZh ? "复制" : "Copy"}
        </ForgeButton>
      </div>
      <pre>
        <code>{content}</code>
      </pre>
    </div>
  );
}

export function MarkdownMessage({
  content,
  locale,
  isStreaming = false
}: MarkdownMessageProps) {
  const blocks = parseMarkdownBlocks(content);

  if (blocks.length === 0) {
    return (
      <p className="codex-chat-text">
        {content}
        {isStreaming ? <span className="md-stream-cursor" aria-hidden="true" /> : null}
      </p>
    );
  }

  return (
    <div className="codex-chat-blocks md-body">
      {blocks.map((block, index) => {
        const isLast = index === blocks.length - 1;
        const cursor =
          isStreaming && isLast ? (
            <span className="md-stream-cursor" aria-hidden="true" />
          ) : null;

        switch (block.type) {
          case "code":
            return (
              <CodeBlock
                content={block.content}
                key={index}
                lang={block.lang}
                locale={locale}
              />
            );
          case "heading": {
            const Tag =
              block.level === 1
                ? "h3"
                : block.level === 2
                  ? "h4"
                  : block.level === 3
                    ? "h5"
                    : "h6";
            return (
              <Tag className={`md-heading md-h${block.level}`} key={index}>
                {renderInlineMarkdown(block.text)}
                {cursor}
              </Tag>
            );
          }
          case "hr":
            return <hr className="md-hr" key={index} />;
          case "blockquote":
            return (
              <blockquote className="md-blockquote" key={index}>
                {block.lines.map((line, idx) => (
                  <p key={idx}>{renderInlineMarkdown(line)}</p>
                ))}
              </blockquote>
            );
          case "ul":
            return (
              <ul className="md-list" key={index}>
                {block.items.map((item, idx) => (
                  <li key={idx}>
                    {renderInlineMarkdown(item)}
                    {idx === block.items.length - 1 ? cursor : null}
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol className="md-list md-ol" key={index}>
                {block.items.map((item, idx) => (
                  <li key={idx}>
                    {renderInlineMarkdown(item)}
                    {idx === block.items.length - 1 ? cursor : null}
                  </li>
                ))}
              </ol>
            );
          case "table":
            return (
              <div className="md-table-wrap" key={index}>
                <table className="md-table">
                  <thead>
                    <tr>
                      {block.headers.map((header, idx) => (
                        <th key={idx}>{renderInlineMarkdown(header)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIdx) => (
                      <tr key={rowIdx}>
                        {block.headers.map((_, colIdx) => (
                          <td key={colIdx}>
                            {renderInlineMarkdown(row[colIdx] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "paragraph":
            return (
              <p className="codex-chat-text md-paragraph" key={index}>
                {block.lines.map((line, lineIdx) => (
                  <Fragment key={lineIdx}>
                    {lineIdx > 0 ? <br /> : null}
                    {renderInlineMarkdown(line)}
                  </Fragment>
                ))}
                {cursor}
              </p>
            );
        }
      })}
    </div>
  );
}
