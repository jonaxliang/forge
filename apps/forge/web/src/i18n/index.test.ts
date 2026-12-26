import { describe, expect, it } from "vitest";
import {
  defaultLocale,
  getMessages,
  readStoredLocale,
  saveStoredLocale,
  supportedLocales,
  type Locale
} from "./index";

describe("i18n configuration", () => {
  it("keeps the supported language options in one place", () => {
    expect(defaultLocale).toBe("en");
    expect(supportedLocales).toEqual([
      { code: "en", label: "English" },
      { code: "zh", label: "中文" }
    ]);
  });

  it("provides settings copy for every supported language", () => {
    for (const { code } of supportedLocales) {
      const messages = getMessages(code as Locale);

      expect(messages.nav.settings).toBeTruthy();
      expect(messages.companion.greet).toBeTruthy();
      expect(new Set([messages.companion.purr, messages.companion.wink, messages.companion.love]).size).toBe(3);
      expect(messages.hero.title).toBeTruthy();
      expect(messages.setup.createProject).toBeTruthy();
      expect(messages.settings.title).toBeTruthy();
      expect(messages.settings.executionTitle).toBeTruthy();
      expect(messages.workbench.firstProjectTitle).toBeTruthy();
      expect(messages.workbench.onboardingGuideTitle).toBeTruthy();
      expect(messages.workbench.onboardingHintIdle).toBeTruthy();
      expect(messages.workbench.onboardingHintReady("Demo")).toContain("Demo");
      expect(messages.workbench.onboardingOptionsLabel).toBeTruthy();
      expect(messages.settings.languageLabel).toBeTruthy();
      expect(messages.progress.artifacts).toBeTruthy();
      expect(messages.progress.workflowTemplates).toBeTruthy();
      expect(messages.workspace.taskBoardHeading).toBeTruthy();
      expect(messages.taskStatus.init).toBeTruthy();
      expect(messages.workspace.artifactPreviewDownload).toBeTruthy();
      expect(messages.workspace.artifactPreviewEmptyTitle).toBeTruthy();
      expect(messages.workspace.artifactPreviewUnsupportedTitle).toBeTruthy();
      expect(messages.workspace.projectArtifactsFilterEmpty).toBeTruthy();
      expect(messages.workspace.inspectProjectHint).toBeTruthy();
      expect(messages.workspace.reviewChangesHint(36)).toContain("36");
      expect(messages.workspace.reviewCodeHint).toBeTruthy();
      expect(messages.workspace.planFeatureHint).toBeTruthy();
      expect(messages.workspace.exploreArchitectureHint).toBeTruthy();
      expect(messages.taskDecisions.title).toBeTruthy();
      expect(messages.taskDecisions.progress(1, 3)).toContain("1/3");
      expect(messages.taskDecisions.readyHint(3, 3)).toContain("3");
      expect(messages.taskDecisions.submit).toBeTruthy();
    }
  });

  it("provides Chinese copy for the home surface", () => {
    const messages = getMessages("zh");

    expect(messages.nav.controlRoom).toBe("首页");
    expect(messages.hero.title).toBe("AI 工作编排控制平面。");
    expect(messages.hero.createRequirement).toBe("创建需求");
    expect(messages.status.ready).toBe("就绪");
  });

  it("keeps the legacy draft term out of visible product copy", () => {
    const allCopy = JSON.stringify(getMessages("en")) + JSON.stringify(getMessages("zh"));

    expect(allCopy).not.toMatch(/Task\s+Draft/);
    expect(allCopy).not.toContain("评审队列");
  });

  it("does not expose server connection copy in the workbench locale bundle", () => {
    expect("connection" in getMessages("en")).toBe(false);
    expect("connection" in getMessages("zh")).toBe(false);
  });

  it("persists the selected language", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value)
    };

    expect(readStoredLocale(storage)).toBe(defaultLocale);

    saveStoredLocale(storage, "zh");

    expect(readStoredLocale(storage)).toBe("zh");
  });
});
