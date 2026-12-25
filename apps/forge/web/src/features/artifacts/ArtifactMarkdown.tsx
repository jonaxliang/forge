import { ForgeCheckbox } from "@forge/ui";
import type { ReactNode } from "react";
import { containsAsciiControlCharacters } from "./artifacts";

function isSafeRelativeMarkdownUrl(url: string) {
  return (
    url.startsWith("/") &&
    !url.startsWith("//") &&
    !url.includes("\\") &&
    !containsAsciiControlCharacters(url)
  );
}

function isSafeMarkdownUrl(url: string) {
  return (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("mailto:") ||
    isSafeRelativeMarkdownUrl(url) ||
    url.startsWith("#")
  );
}

function isSafeMarkdownImageUrl(url: string) {
  return (
    /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(url) ||
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    isSafeRelativeMarkdownUrl(url)
  );
}

function renderMarkdownInline(text: string, keyPrefix: string) {
  const nodes: ReactNode[] = [];
  const inlinePattern = /(!\[[^\]]*\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = inlinePattern.exec(text))) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const tokenKey = `${keyPrefix}-${match.index}`;

    if (token.startsWith("![")) {
      const imageMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(token);
      const src = imageMatch?.[2]?.trim() ?? "";
      const alt = imageMatch?.[1] ?? "";

      if (isSafeMarkdownImageUrl(src)) {
        nodes.push(
          <img
            alt={alt}
            className="markdown-image"
            key={tokenKey}
            loading="lazy"
            referrerPolicy={src.startsWith("http") ? "no-referrer" : undefined}
            src={src}
          />
        );
      } else {
        nodes.push(alt || token);
      }
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={tokenKey}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(<code key={tokenKey}>{token.slice(1, -1)}</code>);
    } else {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const href = linkMatch?.[2]?.trim() ?? "";

      if (isSafeMarkdownUrl(href)) {
        nodes.push(
          <a
            href={href}
            key={tokenKey}
            rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
            target={href.startsWith("http") ? "_blank" : undefined}
          >
            {linkMatch?.[1] ?? token}
          </a>
        );
      } else {
        nodes.push(linkMatch?.[1] ?? token);
      }
    }

    lastIndex = inlinePattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : text;
}

function parseMarkdownTableRow(line: string) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isMarkdownTableSeparator(line: string | undefined) {
  return Boolean(
    line
      ?.trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .every((cell) => /^:?-{3,}:?$/.test(cell.trim()))
  );
}

export function renderMarkdownPreview(content: string) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmedLine = line.trim();

    if (!trimmedLine) {
      index += 1;
      continue;
    }

    if (trimmedLine.startsWith("```")) {
      const codeLines: string[] = [];
      index += 1;

      while (index < lines.length && !lines[index]?.trim().startsWith("```")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }

      if (index < lines.length) {
        index += 1;
      }

      blocks.push(
        <pre key={`code-${index}`}>
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    if (/^-{3,}$/.test(trimmedLine)) {
      blocks.push(<hr key={`hr-${index}`} />);
      index += 1;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmedLine);

    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];

      if (level === 1) {
        blocks.push(<h1 key={`h1-${index}`}>{renderMarkdownInline(text, `h1-${index}`)}</h1>);
      } else if (level === 2) {
        blocks.push(<h2 key={`h2-${index}`}>{renderMarkdownInline(text, `h2-${index}`)}</h2>);
      } else if (level === 3) {
        blocks.push(<h3 key={`h3-${index}`}>{renderMarkdownInline(text, `h3-${index}`)}</h3>);
      } else {
        blocks.push(<h4 key={`h4-${index}`}>{renderMarkdownInline(text, `h4-${index}`)}</h4>);
      }
      index += 1;
      continue;
    }

    if (trimmedLine.startsWith(">")) {
      const quoteLines: string[] = [];

      while (index < lines.length && lines[index]?.trim().startsWith(">")) {
        quoteLines.push((lines[index] ?? "").trim().replace(/^>\s?/, ""));
        index += 1;
      }

      blocks.push(
        <blockquote key={`blockquote-${index}`}>
          {quoteLines.map((quoteLine, quoteIndex) => (
            <p key={`${quoteIndex}-${quoteLine}`}>
              {renderMarkdownInline(quoteLine, `blockquote-${index}-${quoteIndex}`)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    if (
      trimmedLine.includes("|") &&
      isMarkdownTableSeparator(lines[index + 1])
    ) {
      const headers = parseMarkdownTableRow(trimmedLine);
      const rows: string[][] = [];
      index += 2;

      while (index < lines.length && (lines[index] ?? "").trim().includes("|")) {
        rows.push(parseMarkdownTableRow(lines[index] ?? ""));
        index += 1;
      }

      blocks.push(
        <div className="markdown-table-wrap" key={`table-${index}`}>
          <table>
            <thead>
              <tr>
                {headers.map((header, headerIndex) => (
                  <th key={`${headerIndex}-${header}`}>
                    {renderMarkdownInline(header, `table-head-${index}-${headerIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={`${rowIndex}-${row.join("|")}`}>
                  {row.map((cell, cellIndex) => (
                    <td key={`${cellIndex}-${cell}`}>
                      {renderMarkdownInline(cell, `table-cell-${index}-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^[-*]\s+\[[ x]\]\s+/i.test(trimmedLine)) {
      const items: Array<{ checked: boolean; text: string }> = [];

      while (
        index < lines.length &&
        /^[-*]\s+\[[ x]\]\s+/i.test((lines[index] ?? "").trim())
      ) {
        const taskMatch = /^[-*]\s+\[([ x])\]\s+(.+)$/i.exec(
          (lines[index] ?? "").trim()
        );

        if (taskMatch) {
          items.push({
            checked: taskMatch[1].toLowerCase() === "x",
            text: taskMatch[2]
          });
        }
        index += 1;
      }

      blocks.push(
        <ul className="markdown-task-list" key={`tasks-${index}`}>
          {items.map((item, itemIndex) => (
            <li key={`${itemIndex}-${item.text}`}>
              <ForgeCheckbox checked={item.checked} readOnly />
              <span>{renderMarkdownInline(item.text, `task-${index}-${itemIndex}`)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmedLine)) {
      const items: string[] = [];

      while (index < lines.length && /^[-*]\s+/.test((lines[index] ?? "").trim())) {
        items.push((lines[index] ?? "").trim().replace(/^[-*]\s+/, ""));
        index += 1;
      }

      blocks.push(
        <ul key={`ul-${index}`}>
          {items.map((item, itemIndex) => (
            <li key={`${itemIndex}-${item}`}>
              {renderMarkdownInline(item, `ul-${index}-${itemIndex}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmedLine)) {
      const items: string[] = [];

      while (
        index < lines.length &&
        /^\d+[.)]\s+/.test((lines[index] ?? "").trim())
      ) {
        items.push((lines[index] ?? "").trim().replace(/^\d+[.)]\s+/, ""));
        index += 1;
      }

      blocks.push(
        <ol key={`ol-${index}`}>
          {items.map((item, itemIndex) => (
            <li key={`${itemIndex}-${item}`}>
              {renderMarkdownInline(item, `ol-${index}-${itemIndex}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paragraphLines = [trimmedLine];
    index += 1;

    while (
      index < lines.length &&
      lines[index]?.trim() &&
      !lines[index]?.trim().startsWith("```") &&
      !/^(#{1,4})\s+/.test((lines[index] ?? "").trim()) &&
      !/^[-*]\s+/.test((lines[index] ?? "").trim()) &&
      !/^\d+[.)]\s+/.test((lines[index] ?? "").trim()) &&
      !lines[index]?.trim().startsWith(">") &&
      !(
        (lines[index] ?? "").trim().includes("|") &&
        isMarkdownTableSeparator(lines[index + 1])
      ) &&
      !/^-{3,}$/.test((lines[index] ?? "").trim())
    ) {
      paragraphLines.push((lines[index] ?? "").trim());
      index += 1;
    }

    blocks.push(
      <p key={`p-${index}`}>
        {renderMarkdownInline(paragraphLines.join(" "), `p-${index}`)}
      </p>
    );
  }

  return blocks;
}
