import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceFilesPanel } from "./WorkspaceFilesPanel";

describe("WorkspaceFilesPanel", () => {
  it("guides users to configure a workspace directory when unset", () => {
    const html = renderToStaticMarkup(
      <WorkspaceFilesPanel
        locale="zh"
        onClose={vi.fn()}
        onEditWorkspacePath={vi.fn()}
        projectId="proj_1"
        workspacePath={null}
      />
    );

    expect(html).toContain('data-testid="workspace-files-panel"');
    expect(html).toContain("项目文件");
    expect(html).toContain("当前项目尚未配置本地工作目录");
    expect(html).toContain("配置工作目录");
  });

  it("renders directory tree, filter input, hidden-files toggle, and viewer shell when configured", () => {
    const zhHtml = renderToStaticMarkup(
      <WorkspaceFilesPanel
        locale="zh"
        onClose={vi.fn()}
        onEditWorkspacePath={vi.fn()}
        projectId="proj_1"
        workspacePath="/tmp/demo-repo"
      />
    );

    expect(zhHtml).toContain('data-testid="workspace-file-tree"');
    expect(zhHtml).toContain('data-testid="workspace-file-viewer"');
    expect(zhHtml).toContain('data-testid="workspace-files-toggle-hidden"');
    expect(zhHtml).toContain("隐藏文件");
    expect(zhHtml).toContain("过滤文件或目录…");
    expect(zhHtml).toContain("从上方目录选择一个文件进行预览或编辑。");

    const enHtml = renderToStaticMarkup(
      <WorkspaceFilesPanel
        locale="en"
        onClose={vi.fn()}
        onEditWorkspacePath={vi.fn()}
        projectId="proj_1"
        workspacePath="/tmp/demo-repo"
      />
    );

    expect(enHtml).toContain("Project files");
    expect(enHtml).toContain("Hidden");
    expect(enHtml).toContain("Filter files or folders…");
    expect(enHtml).toContain("Select a file above to preview or edit.");
  });
});
