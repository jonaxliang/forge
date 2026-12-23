import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";

export type ForgeButtonVariant = "ember" | "secondary" | "ghost" | "danger" | "danger-confirm" | "custom";
export type ForgeButtonSize = "xs" | "sm" | "md";

export type ForgeButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ForgeButtonVariant;
  size?: ForgeButtonSize;
  active?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
};

export const ForgeButton = forwardRef<HTMLButtonElement, ForgeButtonProps>(
  function ForgeButton(props, ref) {
    // Composite controls own their layout and need their original direct children.
    if (props.variant === "custom") {
      const { variant, size, active, leadingIcon, trailingIcon, children, ...button } = props;
      return (
        <button
          {...button}
          ref={ref}
          type={button.type ?? "button"}
          data-forge-button={variant}
          data-size={size}
          data-active={active}
        >
          {leadingIcon}{children}{trailingIcon}
        </button>
      );
    }
    const {
      variant = "secondary",
      size = "md",
      active = false,
      leadingIcon,
      trailingIcon,
      className = "",
      type = "button",
      children,
      ...rest
    } = props;
    const classes = [
      "forge-btn",
      `forge-btn--${variant}`,
      `forge-btn--${size}`,
      active ? "is-active" : "",
      className
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button className={classes} ref={ref} type={type} {...rest}>
        {leadingIcon ? (
          <span aria-hidden="true" className="forge-btn__icon">
            {leadingIcon}
          </span>
        ) : null}
        {typeof children === "string" && !leadingIcon && !trailingIcon
          ? children
          : <span className="forge-btn__label">{children}</span>}
        {trailingIcon ? (
          <span aria-hidden="true" className="forge-btn__icon">
            {trailingIcon}
          </span>
        ) : null}
      </button>
    );
  }
);

export function ForgeButtonLink({
  size = "md",
  className = "",
  ...link
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; size?: ForgeButtonSize }) {
  return <a {...link} className={`forge-btn forge-btn--secondary forge-btn--${size} ${className}`.trim()} />;
}

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  "aria-label": string;
  size?: "sm" | "md";
  variant?: "secondary" | "ghost" | "danger";
  active?: boolean;
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      size = "sm",
      variant = "secondary",
      active = false,
      className = "",
      type = "button",
      children,
      ...rest
    },
    ref
  ) {
    const classes = [
      "forge-icon-btn",
      `forge-icon-btn--${variant}`,
      `forge-icon-btn--${size}`,
      active ? "is-active" : "",
      className
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button className={classes} ref={ref} type={type} {...rest}>
        {children}
      </button>
    );
  }
);

export function MoreHorizontalIcon() {
  return (
    <svg
      aria-hidden="true"
      className="forge-icon-svg"
      fill="currentColor"
      height="16"
      viewBox="0 0 16 16"
      width="16"
    >
      <circle cx="3.25" cy="8" r="1.45" />
      <circle cx="8" cy="8" r="1.45" />
      <circle cx="12.75" cy="8" r="1.45" />
    </svg>
  );
}
