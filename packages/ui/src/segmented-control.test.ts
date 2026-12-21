import { afterEach, describe, expect, it, vi } from "vitest";

import { animateSegmentSelection } from "./segmented-control.js";

function indicator(left: number, width = 14) {
  const cancel = vi.fn();
  const bar = {
    animate: vi.fn(),
    getBoundingClientRect: vi.fn(() => ({ left, width, top: 20 }))
  };
  const element = {
    animate: vi.fn(),
    firstElementChild: bar,
    isConnected: true,
    getAnimations: () => [{ cancel }]
  };
  return { node: element as unknown as HTMLSpanElement, bar, sweep: element.animate, cancel };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SegmentedControl indicator", () => {
  it("skips initial selection and unchanged renders", () => {
    const active = indicator(20);
    animateSegmentSelection(null, active.node);
    animateSegmentSelection(active.node, active.node);
    expect(active.bar.getBoundingClientRect).not.toHaveBeenCalled();
    expect(active.sweep).not.toHaveBeenCalled();
  });

  it("slides between measured centers and reverses from the stretched bar", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const first = indicator(20);
    const last = indicator(170);
    animateSegmentSelection(first.node, last.node);
    expect(last.bar.animate.mock.calls[0][0][0].transform).toBe("translate(-150px, 0px) scaleX(1)");
    expect(last.sweep.mock.calls[0][0][0].backgroundPosition).toBe("100% 50%");

    last.bar.getBoundingClientRect.mockClear().mockReturnValue({ left: 73, width: 28, top: 20 });
    animateSegmentSelection(last.node, first.node);
    expect(last.bar.getBoundingClientRect).toHaveBeenCalledBefore(last.cancel);
    expect(first.bar.animate.mock.calls[0][0][0].transform).toBe("translate(60px, 0px) scaleX(2)");
    expect(first.sweep.mock.calls[0][0][0].backgroundPosition).toBe("0% 50%");
  });

  it("cancels previous motion without starting another when motion is reduced", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    const first = indicator(20);
    const last = indicator(170);
    animateSegmentSelection(first.node, last.node);
    expect(first.cancel).toHaveBeenCalledOnce();
    expect(last.bar.animate).not.toHaveBeenCalled();
    expect(last.sweep).not.toHaveBeenCalled();
  });
});
