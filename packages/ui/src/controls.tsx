import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

export type ForgeButtonVariant = "ember" | "secondary" | "ghost" | "danger";
export type ForgeButtonSize = "xs" | "sm" | "md";

export type ForgeButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ForgeButtonVariant;
  size?: ForgeButtonSize;
  active?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
};

export const ForgeButton = forwardRef<HTMLButtonElement, ForgeButtonProps>(
  function ForgeButton(
    {
      variant = "secondary",
      size = "md",
      active = false,
      leadingIcon,
      trailingIcon,
      className = "",
      type = "button",
      children,
      ...rest
    },
    ref
  ) {
    const legacyHook = variant === "secondary" ? "button-secondary " : "";
    const classes = [
      `${legacyHook}forge-btn`,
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
        <span className="forge-btn__label">{children}</span>
        {trailingIcon ? (
          <span aria-hidden="true" className="forge-btn__icon">
            {trailingIcon}
          </span>
        ) : null}
      </button>
    );
  }
);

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
