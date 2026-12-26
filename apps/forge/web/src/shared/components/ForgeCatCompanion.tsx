import { ForgeButton } from "@forge/ui";
import { useEffect, useId, useRef, useState } from "react";
import { getMessages, type Locale } from "../../i18n";
import { mascotSrc, type CatSticker } from "./Feedback";

type ForgeCatCompanionProps = {
  locale: Locale;
  mood: "ready" | "listen" | "idea" | "forging";
  teamSize?: number;
};

const greetings = ["purr", "wink", "love"] as const;

export function ForgeCatCompanion({
  locale, mood, teamSize = 1
}: ForgeCatCompanionProps) {
  const copy = getMessages(locale).companion;
  const [greeting, setGreeting] = useState<typeof greetings[number] | null>(null);
  const nextGreeting = useRef(0);
  const outlineId = useId();
  const busy = mood === "forging";
  const expression = busy ? mood : greeting ?? mood;

  useEffect(() => {
    if (!greeting) return;
    const timeout = window.setTimeout(() => setGreeting(null), 1800);
    return () => window.clearTimeout(timeout);
  }, [greeting]);

  function greet() {
    setGreeting(greetings[nextGreeting.current]);
    nextGreeting.current = (nextGreeting.current + 1) % greetings.length;
  }

  function sticker(variant: CatSticker, className: string) {
    return (
      <svg aria-hidden="true" className={className} viewBox="0 0 96 96">
        <use href={`${mascotSrc(variant)}#cat`} filter={`url(#${outlineId})`} />
      </svg>
    );
  }

  return (
    <div className="forge-cat-stage" data-testid="forge-cat-companion" data-mood={expression}>
      <svg aria-hidden="true" width="0" height="0" className="forge-cat-defs">
        <defs>
          <filter id={outlineId} colorInterpolationFilters="sRGB" x="-15%" y="-15%" width="130%" height="130%">
            <feMorphology in="SourceAlpha" operator="dilate" radius="1.15" result="outline" />
            <feFlood floodColor="#e6c39c" floodOpacity="0.46" result="rim" />
            <feComposite in="rim" in2="outline" operator="in" result="rimStroke" />
            <feGaussianBlur in="SourceAlpha" stdDeviation="2.6" result="glowBlur" />
            <feFlood floodColor="#ff7a2f" floodOpacity="0.16" result="glowColor" />
            <feComposite in="glowColor" in2="glowBlur" operator="in" result="softGlow" />
            <feMerge>
              <feMergeNode in="softGlow" />
              <feMergeNode in="rimStroke" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
      </svg>
      <span className="forge-cat-bubble" role="status">{!busy && greeting ? copy[greeting] : null}</span>
      {teamSize >= 3 && sticker("review", "forge-mini-cat is-back")}
      {teamSize >= 2 && sticker("listen", "forge-mini-cat")}
      <ForgeButton
        variant="custom"
        type="button"
        aria-label={copy.greet}
        className="forge-cat-avatar-btn"
        disabled={busy}
        onClick={greet}
        onBlur={() => setGreeting(null)}
      >
        {sticker(expression, "forge-cat-svg")}
      </ForgeButton>
    </div>
  );
}
