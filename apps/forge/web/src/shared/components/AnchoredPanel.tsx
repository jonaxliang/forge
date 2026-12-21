import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

export function AnchoredPanel({ anchor, label, onClose, children }: {
  anchor: RefObject<HTMLButtonElement>;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const trigger = anchor.current;
    const surface = panel.current;
    if (!trigger || !surface) return;

    function place() {
      if (!trigger || !surface) return;
      const rect = trigger.getBoundingClientRect();
      const above = rect.top - 16;
      const below = window.innerHeight - rect.bottom - 16;
      const flip = below < surface.scrollHeight && above > below;
      surface.style.maxHeight = Math.max(0, flip ? above : below) + "px";
      surface.style.top = (flip ? rect.top - surface.offsetHeight - 6 : rect.bottom + 6) + "px";
      surface.style.left = Math.max(10, Math.min(rect.left, window.innerWidth - surface.offsetWidth - 10)) + "px";
    }

    function dismiss(event: Event) {
      if (event.target instanceof Node && !surface?.contains(event.target) && !trigger?.contains(event.target)) {
        close.current();
      }
    }

    place();
    surface.querySelector<HTMLElement>('button[aria-pressed="true"], select, input, button')?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [anchor]);

  return createPortal(
    <div className="anchored-panel" role="dialog" aria-label={label} ref={panel}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          close.current();
          anchor.current?.focus();
        }
      }}>
      {children}
    </div>, document.body
  );
}
