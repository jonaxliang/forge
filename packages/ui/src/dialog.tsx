import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type ReactNode
} from "react";
import { IconButton } from "./controls.js";

export function CloseIcon() {
  return (
    <svg
      aria-hidden="true"
      className="forge-icon-svg"
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 16 16"
      width="16"
    >
      <path d="M4 4l8 8" />
      <path d="M12 4l-8 8" />
    </svg>
  );
}

export type ForgeDialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  titleId?: string;
  eyebrow?: ReactNode;
  description?: ReactNode;
  closeLabel?: string;
  size?: "sm" | "md" | "lg";
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  backdropClassName?: string;
  backdropTestId?: string;
  "data-testid"?: string;
};

export function ForgeDialog({
  open,
  onClose,
  title,
  titleId: customTitleId,
  eyebrow,
  description,
  closeLabel = "Close",
  size = "md",
  footer,
  children,
  className = "",
  backdropClassName = "",
  backdropTestId,
  "data-testid": dataTestId
}: ForgeDialogProps) {
  const generatedTitleId = useId();
  const titleId = customTitleId ?? generatedTitleId;
  const descId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === "undefined") {
      return undefined;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const timer = window.setTimeout(() => {
      const firstFocusable = panelRef.current?.querySelector<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      );
      (firstFocusable ?? panelRef.current)?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className={`forge-dialog-backdrop${backdropClassName ? ` ${backdropClassName}` : ""}`}
      data-motion-scope="modal-backdrop"
      data-testid={backdropTestId}
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        aria-describedby={description ? descId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className={`forge-dialog forge-dialog--${size}${
          className ? ` ${className}` : ""
        }`}
        data-motion-scope="modal-panel"
        data-testid={dataTestId}
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="forge-dialog__header">
          <div className="forge-dialog__titles">
            {eyebrow ? (
              <p className="forge-dialog__eyebrow">{eyebrow}</p>
            ) : null}
            <h2 className="forge-dialog__title" id={titleId}>
              {title}
            </h2>
            {description ? (
              <p className="forge-dialog__description" id={descId}>
                {description}
              </p>
            ) : null}
          </div>
          <IconButton
            aria-label={closeLabel}
            className="forge-dialog__close"
            onClick={onClose}
            size="sm"
            variant="ghost"
          >
            <CloseIcon />
          </IconButton>
        </header>

        <div className="forge-dialog__body">{children}</div>

        {footer ? (
          <footer className="forge-dialog__footer">{footer}</footer>
        ) : null}
      </div>
    </div>
  );
}
