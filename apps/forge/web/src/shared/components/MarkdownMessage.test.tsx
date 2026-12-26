import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownMessage } from "./MarkdownMessage";

describe("MarkdownMessage", () => {
  it("preserves ordered list numbering across nested bullet sub-lists", () => {
    const markdown = [
      "1. **First question?**",
      "   - **A**: Option A",
      "   - **B**: Option B",
      "",
      "2. **Second question?**",
      "   - **A**: Option A",
      "   - **B**: Option B",
      "",
      "3. **Third question?**",
      "   - **A**: Option A"
    ].join("\n");

    const html = renderToStaticMarkup(
      <MarkdownMessage content={markdown} locale="zh" />
    );

    const orderedLists = html.match(/<ol class="md-list md-ol"/g) ?? [];
    expect(orderedLists).toHaveLength(1);
    expect(html).toContain('<ul class="md-list md-sublist">');
    expect(html).toContain("First question?");
    expect(html).toContain("Second question?");
    expect(html).toContain("Third question?");
  });

  it("preserves explicit start attribute when ordered lists are split by paragraphs", () => {
    const markdown = [
      "1. Step one",
      "",
      "Intervening note.",
      "",
      "2. Step two"
    ].join("\n");

    const html = renderToStaticMarkup(
      <MarkdownMessage content={markdown} locale="en" />
    );

    expect(html).toContain('<ol class="md-list md-ol" start="2">');
  });

  it("renders file:// links as compact file reference chips instead of raw markdown", () => {
    const markdown =
      "See ([question-me-rating.md](file:///home/jonasliang/work/question-me-rating.md)) for details.";

    const html = renderToStaticMarkup(
      <MarkdownMessage content={markdown} locale="zh" />
    );

    expect(html).toContain('<code class="md-inline-code md-file-ref" data-forge-hint="/home/jonasliang/work/question-me-rating.md">question-me-rating.md</code>');
    expect(html).not.toContain("file:///home/jonasliang");
  });

  it("hides forge-decisions fenced block when hideDecisionBlock is enabled", () => {
    const markdown = [
      "Please choose:",
      "```forge-decisions",
      "{\"questions\":[]}",
      "```"
    ].join("\n");

    const hiddenHtml = renderToStaticMarkup(
      <MarkdownMessage content={markdown} hideDecisionBlock locale="en" />
    );
    expect(hiddenHtml).toContain("Please choose:");
    expect(hiddenHtml).not.toContain("forge-decisions");

    const visibleHtml = renderToStaticMarkup(
      <MarkdownMessage content={markdown} locale="en" />
    );
    expect(visibleHtml).toContain("forge-decisions");
  });
});
