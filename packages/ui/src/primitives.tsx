import type { ReactNode } from "react";

export type SurfacePanelProps = {
  children: ReactNode;
  className?: string;
  id?: string;
  "aria-labelledby"?: string;
};

export function SurfacePanel({
  children,
  className = "",
  id,
  "aria-labelledby": ariaLabelledBy
}: SurfacePanelProps) {
  return (
    <section
      aria-labelledby={ariaLabelledBy}
      className={`forge-surface-panel ${className}`.trim()}
      id={id}
    >
      {children}
    </section>
  );
}

export type SectionHeadingProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  titleId?: string;
  action?: ReactNode;
};

export function SectionHeading({
  eyebrow,
  title,
  description,
  titleId,
  action
}: SectionHeadingProps) {
  return (
    <div className={action ? "section-heading-with-action" : "section-heading"}>
      <div className="section-heading">
        {eyebrow ? <p className="studio-label">{eyebrow}</p> : null}
        <h3 id={titleId}>{title}</h3>
        {description ? <p>{description}</p> : null}
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
