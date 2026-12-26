export function PathLabel({ path, className = "", hint }: {
  path: string;
  className?: string;
  hint?: string;
}) {
  const parts = /^(?:[a-z]:\\|\\\\)/i.test(path)
    ? path.match(/^(.*\\)([^\\]+)(\\*)$/s)
    : path.match(/^(.*\/)([^/]+)(\/*)$/s);
  const parent = parts?.[1];
  const name = parts?.[2] ?? path;

  return (
    <span className={`path-label ${className}`} dir="ltr" data-forge-hint={hint}>
      {parent && <span className="path-label-parent"><bdi dir="ltr">{parent}</bdi></span>}
      <bdi className="path-label-name">{name}{parts?.[3]}</bdi>
    </span>
  );
}
