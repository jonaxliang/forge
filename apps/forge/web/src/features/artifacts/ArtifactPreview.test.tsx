import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getMessages, type Locale } from "../../i18n";
import { ArtifactPreview } from "./ArtifactPreview";
import { renderMarkdownPreview } from "./ArtifactMarkdown";

function renderPreview(
  artifact: {
    content: string;
    format: string;
    label: string;
    requirementTitle?: string;
    taskTitle?: string;
    updatedAt?: string;
  },
  locale: Locale = "en"
) {
  return renderToStaticMarkup(
    <ArtifactPreview
      artifact={artifact}
      onClose={() => undefined}
      t={getMessages(locale)}
    />
  );
}

describe("ArtifactPreview", () => {
  it("leads with the filename and origin metadata and keeps Markdown view controls", () => {
    const markup = renderPreview({
      content: "# Final Report\n\n| Field | Value |\n| --- | --- |\n| Format | Markdown |",
      format: "markdown",
      label: "final-report.md",
      requirementTitle: "Research requirement",
      taskTitle: "Final task",
      updatedAt: "2026-06-14T00:00:00.000Z"
    });

    expect(markup).toContain(
      '<h2 data-forge-hint="final-report.md" id="artifact-preview-dialog-title">final-report.md</h2>'
    );
    expect(markup).toContain('<p class="eyebrow">Markdown</p>');
    expect(markup).toContain("Research requirement");
    expect(markup).toContain("Final task");
    expect(markup).toContain('dateTime="2026-06-14T00:00:00.000Z"');
    expect(markup).toContain("Download");
    expect(markup).toContain("Close");
    expect(markup).toContain('aria-label="Preview view"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Rendered");
    expect(markup).toContain("Raw");
    expect(markup).toContain("<h1>Final Report</h1>");
    expect(markup).toContain("<table>");
    expect(markup).not.toContain("Markdown preview");
  });

  it("renders code and plain text as raw text without Markdown controls", () => {
    const markup = renderPreview({
      content: "{\"ok\":true}",
      format: "json",
      label: "data.json"
    });

    expect(markup).toContain('data-forge-hint="data.json" id="artifact-preview-dialog-title">data.json</h2>');
    expect(markup).toContain('<pre class="artifact-preview-text"><code>');
    expect(markup).toContain("{&quot;ok&quot;:true}");
    expect(markup).not.toContain("Preview view");
    expect(markup).not.toContain("artifact-preview-toolbar");
    expect(markup).toContain("Download");
  });

  it("renders safe images and offers text and download fallbacks for unsafe sources", () => {
    const imageMarkup = renderPreview({
      content: "data:image/png;base64,AAAA",
      format: "png",
      label: "chart.png"
    });

    expect(imageMarkup).toContain('<figure class="artifact-preview-image">');
    expect(imageMarkup).toContain('alt="chart.png"');
    expect(imageMarkup).toContain('src="data:image/png;base64,AAAA"');
    expect(imageMarkup).toContain("Download");

    const unsafeMarkup = renderPreview({
      content: "javascript:alert(1)",
      format: "png",
      label: "chart.png"
    });

    expect(unsafeMarkup).not.toContain("<img");
    expect(unsafeMarkup).toContain("Preview isn");
    expect(unsafeMarkup).toContain("Show text");
    expect(unsafeMarkup).toContain("Download");
  });

  it("shows actionable empty and binary states without broken controls", () => {
    const emptyMarkup = renderPreview({
      content: "   ",
      format: "markdown",
      label: "empty.md"
    });

    expect(emptyMarkup).toContain("No content captured");
    expect(emptyMarkup).toContain("Close the preview and check the Task run");
    expect(emptyMarkup).toContain("Close");
    expect(emptyMarkup).not.toContain(">Download</button>");
    expect(emptyMarkup).not.toContain("Preview view");

    const binaryMarkup = renderPreview({
      content: "payload\u0000bytes",
      format: "pdf",
      label: "report.pdf"
    });

    expect(binaryMarkup).toContain("Preview isn");
    expect(binaryMarkup).toContain("Download the original content to open it in another app.");
    expect(binaryMarkup).not.toContain("Show text");
    expect(binaryMarkup).toContain(">Download</button>");
  });

  it("provides localized controls and states in Chinese", () => {
    const markup = renderPreview({
      content: "# 标题",
      format: "markdown",
      label: "最终报告.md",
      updatedAt: "2026-06-14T00:00:00.000Z"
    }, "zh");

    expect(markup).toContain("最终报告.md");
    expect(markup).toContain("更新时间");
    expect(markup).toContain("下载");
    expect(markup).toContain("关闭");
    expect(markup).toContain("预览方式");
    expect(markup).toContain("渲染");
    expect(markup).toContain("原文");

    const emptyMarkup = renderPreview({
      content: "",
      format: "markdown",
      label: "空.md"
    }, "zh");

    expect(emptyMarkup).toContain("未捕获到内容");
    expect(emptyMarkup).toContain("关闭预览后检查任务运行");
  });
});

describe("Markdown preview safety", () => {
  it("renders safe links and images with safe targets", () => {
    const markup = renderToStaticMarkup(
      <>
        {renderMarkdownPreview(
          "[Docs](https://example.com/docs)\n\n![Chart](https://example.com/chart.png)"
        )}
      </>
    );

    expect(markup).toContain(
      '<a href="https://example.com/docs" rel="noopener noreferrer" target="_blank">Docs</a>'
    );
    expect(markup).toContain('alt="Chart"');
    expect(markup).toContain('class="markdown-image"');
    expect(markup).toContain('referrerPolicy="no-referrer"');
    expect(markup).toContain('src="https://example.com/chart.png"');
  });

  it("does not turn unsafe links or images into active markup", () => {
    const markup = renderToStaticMarkup(
      <>
        {renderMarkdownPreview(
          "[Bad](javascript:alert(1)) [Relative](//evil.example/path) [Slash](/\u005cevil.example/path) [Control](/\u0007evil.example/path) ![Bad image](javascript:alert(2)) ![Slash image](/\u005cevil.example/x.png) ![SVG](data:image/svg+xml;base64,AAAA)"
        )}
      </>
    );

    expect(markup).not.toContain("<a ");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("javascript:");
    expect(markup).toContain("Bad");
    expect(markup).toContain("Relative");
    expect(markup).toContain("Bad image");
    expect(markup).toContain("Slash");
    expect(markup).toContain("Slash image");
    expect(markup).toContain("SVG");
  });
});
