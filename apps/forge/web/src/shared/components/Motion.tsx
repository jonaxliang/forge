import { motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef } from "react";
import type { AriaRole, MouseEventHandler, ReactNode } from "react";

type MotionModalBackdropProps = {
  "aria-labelledby"?: string;
  children?: ReactNode;
  className?: string;
  onMouseDown?: MouseEventHandler<HTMLDivElement>;
  role?: AriaRole;
};
type MotionModalPanelProps = {
  onDismiss?: () => void;
  "aria-labelledby"?: string;
  "aria-modal"?: boolean | "false" | "true";
  children?: ReactNode;
  className?: string;
  role?: AriaRole;
};

function canUseDomMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function" &&
    typeof document !== "undefined"
  );
}

const useViewEffect = canUseDomMotion() ? useLayoutEffect : useEffect;

// Animate a change of context without remounting inputs or replaying on live updates.
export function useViewTransition<T extends HTMLElement>(
  view: string | undefined,
  axis: "x" | "y" = "y",
  index = 0
) {
  const ref = useRef<T>(null);
  const previous = useRef({ view, index });

  useViewEffect(() => {
    const changed = previous.current.view !== view;
    const direction = Math.sign(index - previous.current.index);
    previous.current = { view, index };
    if (!changed || !ref.current?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const translate = axis === "x" ? `${direction * 22}px 0` : `0 ${direction * 12 || 4}px`;
    const animation = ref.current.animate(
      [{ opacity: 0.55, translate }, { opacity: 1, translate: "none" }],
      { duration: direction ? 300 : 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
    return () => animation.cancel();
  }, [view, axis, index]);

  return ref;
}

export function useTabIndicator() {
  const id = useId();
  if (!canUseDomMotion() || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return <span aria-hidden="true" className="tab-indicator" />;
  }
  return (
    <motion.span
      aria-hidden="true"
      className="tab-indicator"
      layoutId={id}
      transition={{ type: "spring", stiffness: 510, damping: 32 }}
    />
  );
}

export function MotionShell({ children }: { children: ReactNode }) {
  const shouldReduceMotion = useReducedMotion();

  if (!canUseDomMotion()) {
    return (
      <main className="studio-shell" data-motion-scope="app-shell">
        {children}
      </main>
    );
  }

  return (
    <motion.main
      animate={shouldReduceMotion ? false : { opacity: 1, y: 0 }}
      className="studio-shell"
      data-motion-scope="app-shell"
      initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.main>
  );
}

export function MotionModalBackdrop({
  children,
  ...props
}: MotionModalBackdropProps) {
  const shouldReduceMotion = useReducedMotion();
  const className = `modal-backdrop ${props.className ?? ""}`.trim();

  if (!canUseDomMotion()) {
    return (
      <div {...props} className={className} data-motion-scope="modal-backdrop">
        {children}
      </div>
    );
  }

  return (
    <motion.div
      {...props}
      animate={shouldReduceMotion ? false : { opacity: 1 }}
      className={className}
      data-motion-scope="modal-backdrop"
      exit={shouldReduceMotion ? undefined : { opacity: 0 }}
      initial={shouldReduceMotion ? false : { opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function MotionModalPanel({
  children,
  onDismiss,
  ...props
}: MotionModalPanelProps) {
  const shouldReduceMotion = useReducedMotion();
  const panel = useRef<HTMLElement>(null);
  const dismissible = Boolean(onDismiss);
  useViewEffect(() => {
    if (!dismissible || !panel.current) return;
    const trigger = document.activeElement;
    const element = panel.current;
    if (!element.contains(trigger)) element.querySelector<HTMLElement>(".modal-close")?.focus();
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [dismissible]);

  if (!canUseDomMotion()) {
    return (
      <section {...props} data-motion-scope="modal-panel">
        {children}
      </section>
    );
  }

  return (
    <motion.section
      {...props}
      ref={panel}
      onKeyDown={event => {
        if (onDismiss && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onDismiss();
        }
      }}
      animate={shouldReduceMotion ? false : { opacity: 1, scale: 1, y: 0 }}
      data-motion-scope="modal-panel"
      exit={shouldReduceMotion ? undefined : { opacity: 0, scale: 0.98, y: 4 }}
      initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.98, y: 6 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.section>
  );
}

export function MotionModalDivPanel({
  children,
  ...props
}: MotionModalBackdropProps) {
  const shouldReduceMotion = useReducedMotion();

  if (!canUseDomMotion()) {
    return (
      <div {...props} data-motion-scope="modal-panel">
        {children}
      </div>
    );
  }

  return (
    <motion.div
      {...props}
      animate={shouldReduceMotion ? false : { opacity: 1, scale: 1, y: 0 }}
      data-motion-scope="modal-panel"
      exit={shouldReduceMotion ? undefined : { opacity: 0, scale: 0.98, y: 4 }}
      initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.98, y: 6 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
