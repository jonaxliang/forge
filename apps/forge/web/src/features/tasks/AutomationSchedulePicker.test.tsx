import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AutomationSchedulePicker } from "./AutomationSchedulePicker";

describe("AutomationSchedulePicker", () => {
  it("renders interval presets, unit selector, and next-run preview in Chinese and English", () => {
    const zhHtml = renderToStaticMarkup(
      <AutomationSchedulePicker
        locale="zh"
        onChange={vi.fn()}
        schedule={{ kind: "interval", every: 6, unit: "hour" }}
      />
    );
    expect(zhHtml).toContain("按间隔");
    expect(zhHtml).toContain("每天");
    expect(zhHtml).toContain("每周");
    expect(zhHtml).toContain("6 小时");
    expect(zhHtml).toContain("每隔");
    expect(zhHtml).toContain("下次预计执行");

    const enHtml = renderToStaticMarkup(
      <AutomationSchedulePicker
        locale="en"
        onChange={vi.fn()}
        schedule={{ kind: "interval", every: 30, unit: "minute" }}
      />
    );
    expect(enHtml).toContain("Interval");
    expect(enHtml).toContain("30 min");
    expect(enHtml).toContain("Next run");
  });

  it("renders daily clock selector and quick time presets", () => {
    const html = renderToStaticMarkup(
      <AutomationSchedulePicker
        locale="zh"
        onChange={vi.fn()}
        schedule={{ kind: "daily", hour: 9, minute: 0, timeZone: "Asia/Shanghai" }}
      />
    );
    expect(html).toContain("执行时刻");
    expect(html).toContain("09:00");
    expect(html).toContain("18:00");
    expect(html).toContain("Asia/Shanghai");
  });

  it("renders weekly weekday pills and weekday/weekend shortcuts", () => {
    const html = renderToStaticMarkup(
      <AutomationSchedulePicker
        locale="zh"
        onChange={vi.fn()}
        schedule={{ kind: "weekly", days: [1, 2, 3, 4, 5], hour: 9, minute: 30, timeZone: "Asia/Shanghai" }}
      />
    );
    expect(html).toContain("周一");
    expect(html).toContain("周五");
    expect(html).toContain("工作日");
    expect(html).toContain("周末");
  });
});
