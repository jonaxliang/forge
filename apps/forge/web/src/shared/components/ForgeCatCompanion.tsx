import { ForgeButton } from "@forge/ui";
import { useEffect, useRef, useState } from "react";
import { getMessages, type Locale } from "../../i18n";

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

  return (
    <div className="forge-cat-stage" data-testid="forge-cat-companion" data-mood={expression}>
      <span className="forge-cat-bubble" role="status">{!busy && greeting ? copy[greeting] : null}</span>
      {teamSize >= 3 && <span aria-hidden="true" className="forge-mini-cat is-back" />}
      {teamSize >= 2 && <span aria-hidden="true" className="forge-mini-cat" />}
      <ForgeButton
        variant="custom"
        type="button"
        aria-label={copy.greet}
        className="forge-cat-avatar-btn"
        disabled={busy}
        onClick={greet}
        onBlur={() => setGreeting(null)}
      >
        <span aria-hidden="true" className="forge-cat-portrait" />
      </ForgeButton>
    </div>
  );
}
