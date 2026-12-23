import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";

// Keep the select as the focus target and form control on engines without ::picker.
export function SelectFallback({ className, renderOptionIcon, ...props }: ComponentPropsWithoutRef<"select"> & {
  renderOptionIcon?: (value: string) => ReactNode;
}) {
  const id = useId();
  const control = useRef<HTMLSelectElement>(null);
  const menu = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null && !props.disabled;
  const options = Array.from(control.current?.options ?? []);
  const search = useRef({ text: "", time: 0 });

  function toggle() {
    const select = control.current!;
    select.focus({ preventScroll: true });
    if (open) return setActive(null);
    if (select.disabled || !select.options.length) return;
    const first = Array.from(select.options).findIndex(option => !option.disabled);
    if (first < 0) return;
    search.current.text = "";
    setActive(select.selectedOptions[0]?.disabled === false ? select.selectedIndex : first);
  }

  function choose(index: number) {
    const select = control.current!;
    const option = select.options[index];
    if (!option || option.disabled || select.disabled) return;
    setActive(null);
    if (select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  useLayoutEffect(() => {
    if (!open) return;
    const select = control.current!;
    const list = menu.current!;
    list.showPopover?.();
    function position() {
      const rect = select.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 160), innerWidth - 16);
      const below = innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      list.style.width = width + "px";
      list.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + "px";
      list.style.maxHeight = Math.min(320, Math.max(below, above)) + "px";
      list.style.top = (below < list.offsetHeight && above > below
        ? rect.top - list.offsetHeight - 6 : rect.bottom + 6) + "px";
    }
    function outside(event: PointerEvent) {
      if (event.target !== select && !list.contains(event.target as Node)) setActive(null);
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [open]);

  useEffect(() => {
    if (active !== null) menu.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  useEffect(() => {
    setActive(null);
  }, [props.disabled, props.value]);

  return (
    <>
      <select
        {...props}
        ref={control}
        className={`forge-select forge-select--fallback ${className ?? ""}`.trim()}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onBlur={event => {
          props.onBlur?.(event);
          setActive(null);
        }}
        onMouseDown={event => {
          props.onMouseDown?.(event);
          if (event.button === 0) event.preventDefault();
        }}
        onClick={event => {
          props.onClick?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          toggle();
        }}
        onKeyDown={event => {
          props.onKeyDown?.(event);
          if (event.defaultPrevented || event.nativeEvent.isComposing) return;
          const { key } = event;
          if (key === "Tab") return setActive(null);
          if (key === "Escape" && !open) return;
          const typing = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
          if (!typing && !["Enter", "Escape", "ArrowDown", "ArrowUp", "Home", "End", "F4"].includes(key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (key === "Escape") return setActive(null);
          if (key === "F4" || event.altKey || ((key === "Enter" || key === " ") && !open)) return toggle();
          if (key === "Enter" || key === " ") return choose(active!);
          const enabled = Array.from(event.currentTarget.options).filter(option => !option.disabled);
          const current = active ?? event.currentTarget.selectedIndex;
          const position = enabled.findIndex(option => option.index === current);
          let next: HTMLOptionElement | undefined;
          if (typing) {
            const now = Date.now();
            const prefix = now - search.current.time < 600 ? search.current.text : "";
            search.current = { text: prefix + key.toLowerCase(), time: now };
            next = enabled.find(option => option.label.toLowerCase().startsWith(search.current.text));
          } else if (key === "Home") next = enabled[0];
          else if (key === "End") next = enabled.at(-1);
          else next = enabled[position + (key === "ArrowDown" ? 1 : -1)];
          if (next) setActive(next.index);
        }}
      />
      {open && (
        <span
          {...{ popover: "manual" }}
          className="forge-select-menu"
          id={id}
          ref={menu}
          role="listbox"
          onMouseDown={event => event.preventDefault()}
          onClick={event => event.preventDefault()}
        >
          {options.map(option => (
            <span
              key={option.index}
              role="option"
              id={`${id}-${option.index}`}
              aria-disabled={option.disabled}
              aria-selected={option.selected}
              data-active={active === option.index}
              onClick={() => choose(option.index)}
            >
              {renderOptionIcon?.(option.value)}
              {option.label}
            </span>
          ))}
        </span>
      )}
    </>
  );
}
