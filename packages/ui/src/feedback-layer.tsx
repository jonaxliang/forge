import { useEffect, useId, useRef } from "react";

type Messages = {
  required: string;
  url: string;
  number: string;
  range: string;
};

export function ForgeFeedbackLayer({ messages }: { messages: Messages }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bubble = ref.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let anchor: HTMLElement | undefined;
    let error = false;
    let suppressFocusHint = false;
    let timer: number | undefined;
    let description: string | null = null;
    let previousInvalid: string | null = null;

    function hide() {
      clearTimeout(timer);
      if (!anchor) return;
      if (description === null) anchor.removeAttribute("aria-describedby");
      else anchor.setAttribute("aria-describedby", description);
      if (error) {
        if (previousInvalid === null) anchor.removeAttribute("aria-invalid");
        else anchor.setAttribute("aria-invalid", previousInvalid);
      }
      bubble.hidePopover?.();
      bubble.hidden = true;
      anchor = undefined;
      error = false;
    }

    function position() {
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      if (!anchor.isConnected || rect.bottom < 0 || rect.top > innerHeight) return hide();
      const x = rect.left + (rect.width - bubble.offsetWidth) / 2;
      const above = rect.top - bubble.offsetHeight - 6;
      bubble.style.left = Math.max(8, Math.min(x, innerWidth - bubble.offsetWidth - 8)) + "px";
      bubble.style.top = (above >= 8 ? above : rect.bottom + 6) + "px";
    }

    function show(target: HTMLElement, text: string, invalid = false) {
      hide();
      anchor = target;
      error = invalid;
      description = target.getAttribute("aria-describedby");
      target.setAttribute("aria-describedby", [description, id].filter(Boolean).join(" "));
      if (invalid) {
        previousInvalid = target.getAttribute("aria-invalid");
        target.setAttribute("aria-invalid", "true");
      }
      bubble.setAttribute("role", invalid ? "alert" : "tooltip");
      bubble.textContent = text;
      bubble.hidden = false;
      bubble.showPopover?.();
      position();
    }

    function hint(event: Event) {
      if (error || !(event.target instanceof Element)) return;
      const target = event.target.closest<HTMLElement>("[data-forge-hint]");
      if (event instanceof PointerEvent && event.relatedTarget instanceof Node && target?.contains(event.relatedTarget)) return;
      const text = target?.dataset.forgeHint;
      if (!target || !text || anchor === target || (event.type === "focusin" && (suppressFocusHint || !target.matches(":focus-visible")))) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (target.isConnected && !error && target.getAttribute("aria-expanded") !== "true") show(target, text);
      }, event.type === "focusin" ? 0 : 400);
    }

    function leave(event: FocusEvent | PointerEvent) {
      if (error) return;
      if (event.target instanceof Element && event.relatedTarget instanceof Node &&
        event.target.closest("[data-forge-hint]")?.contains(event.relatedTarget)) return;
      if (anchor && event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget)) return;
      hide();
    }

    document.addEventListener("invalid", event => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ||
        field instanceof HTMLSelectElement) || !field.form?.hasAttribute("data-forge-form")) return;
      event.preventDefault();
      if (field !== field.form.querySelector("input:invalid, textarea:invalid, select:invalid")) return;
      const validity = field.validity;
      const message = validity.badInput ? messages.number
        : validity.valueMissing ? messages.required
        : validity.typeMismatch && field.type === "url" ? messages.url
        : (validity.rangeOverflow || validity.rangeUnderflow) && field instanceof HTMLInputElement && field.min && field.max
          ? messages.range.replace("{min}", field.min).replace("{max}", field.max)
          : field.validationMessage;
      field.focus();
      show(field, message, true);
    }, { capture: true, signal });
    document.addEventListener("pointerover", hint, { signal });
    document.addEventListener("pointerout", leave, { signal });
    document.addEventListener("focusin", hint, { signal });
    document.addEventListener("focusout", hide, { signal });
    document.addEventListener("pointerdown", () => {
      suppressFocusHint = false;
      hide();
    }, { signal });
    document.addEventListener("input", hide, { signal });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        suppressFocusHint = true;
        hide();
      } else if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
        suppressFocusHint = false;
      }
    }, { capture: true, signal });
    window.addEventListener("scroll", position, { capture: true, signal });
    window.addEventListener("resize", position, { signal });
    return () => {
      controller.abort();
      hide();
    };
  }, [id, messages]);

  return <div ref={ref} id={id} className="forge-hint forge-feedback" {...{ popover: "manual" }} hidden />;
}
