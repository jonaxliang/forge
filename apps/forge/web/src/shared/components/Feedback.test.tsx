import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MascotCue } from "./Feedback";
import { ForgeCatCompanion } from "./ForgeCatCompanion";

describe("Forge black cat brand variants", () => {
  it("renders dedicated black cat hammer SVG assets for every MascotCue variant", () => {
    for (const variant of [
      "guide",
      "info",
      "thinking",
      "success",
      "warning",
      "blocked"
    ] as const) {
      const html = renderToStaticMarkup(<MascotCue variant={variant} />);
      expect(html).toContain(`src="/brand/forge-${variant}.svg"`);
      expect(html).not.toContain("forge-cat-");
      expect(html).not.toContain("/brand/mascot/");
    }
  });

  it("renders the interactive ForgeCatCompanion with the hammer across moods", () => {
    const idleHtml = renderToStaticMarkup(
      <ForgeCatCompanion
        collaborationMode="single"
        isFocused={false}
        isSubmitting={false}
        isZh={false}
        modelCount={1}
        promptLength={0}
      />
    );
    const dispatchingHtml = renderToStaticMarkup(
      <ForgeCatCompanion
        collaborationMode="parallel"
        isFocused
        isSubmitting
        isZh
        modelCount={2}
        promptLength={12}
      />
    );

    expect(idleHtml).toContain("forge-cat-hammer");
    expect(idleHtml).toContain("mood-idle");
    expect(dispatchingHtml).toContain("forge-cat-hammer");
    expect(dispatchingHtml).toContain("mood-dispatching");
  });
});
