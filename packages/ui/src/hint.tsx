import { useEffect, useId, useRef, type HTMLAttributes } from "react";

export function useHint(text?: string) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const listeners = useRef<AbortController>();

  useEffect(() => () => listeners.current?.abort(), []);

  function show(target: HTMLElement) {
    const hint = ref.current;
    if (!hint) return;
    if (typeof hint.showPopover === "function") {
      if (hint.matches(":popover-open")) return;
      hint.showPopover();
    } else {
      hint.dataset.visible = "";
    }
    function position() {
      if (!hint || !hint.offsetWidth) return;
      const { left, top, bottom, width } = target.getBoundingClientRect();
      const x = left + (width - hint.offsetWidth) / 2;
      hint.style.left = Math.max(8, Math.min(x, window.innerWidth - hint.offsetWidth - 8)) + "px";
      const above = top - hint.offsetHeight - 6;
      hint.style.top = (above >= 8 ? above : bottom + 6) + "px";
    }
    position();
    listeners.current?.abort();
    listeners.current = new AbortController();
    const { signal } = listeners.current;
    window.addEventListener("scroll", position, { capture: true, signal });
    window.addEventListener("resize", position, { signal });
    hint.addEventListener("toggle", () => {
      if (!hint.matches(":popover-open")) listeners.current?.abort();
    }, { signal });
  }

  function hide() {
    listeners.current?.abort();
    ref.current?.removeAttribute("data-visible");
    ref.current?.hidePopover?.();
  }

  const trigger: HTMLAttributes<HTMLElement> = text ? {
    tabIndex: 0,
    "aria-describedby": id,
    onMouseEnter: event => show(event.currentTarget),
    onMouseLeave: hide,
    onFocus: event => show(event.currentTarget),
    onBlur: hide,
    onKeyDown: event => {
      if (event.key === "Escape") hide();
    }
  } : {};

  const tooltip = text ? (
    <span {...{ popover: "auto" }} className="forge-hint" id={id} ref={ref} role="tooltip">
      {text}
    </span>
  ) : null;
  return { trigger, tooltip };
}

export function ForgeHint({ hint, children, ...props }: HTMLAttributes<HTMLSpanElement> & { hint?: string }) {
  const { trigger, tooltip } = useHint(hint);
  return <span {...props} {...trigger}>{children}{tooltip}</span>;
}
