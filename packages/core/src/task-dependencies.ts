import { z } from "zod";

export function validScope(raw: string) {
  const path = raw.trim().replace(/\/$/, "").toLowerCase();
  return !/[\\:*?[\]]/.test(path) && !path.includes("\0") &&
    path.split("/").every(part => !["", ".", "..", ".git"].includes(part));
}

function key(value: string) {
  return value.trim().replace(/\/$/, "").normalize().toLowerCase();
}

export function scopesOverlap(left: string, right: string) {
  const a = key(left);
  const b = key(right);
  return a === b || a.startsWith(b + "/") || b.startsWith(a + "/");
}

const label = z.string().trim().min(1).max(1024);
const paths = z.array(label.refine(validScope, "Use repository-relative paths without globs")).max(64);
export const taskResources = z.object({
  produces: z.array(label).max(64).optional(),
  consumes: z.array(label).max(64).optional(),
  reads: paths.optional(),
  writes: paths.optional()
});
export type TaskResources = z.infer<typeof taskResources>;

const write = /(?:修改|更新|创建|新增|编写|实现|修复|写入|生成|\b(?:edit|update|create|implement|fix|write|generate)\b)/i;
const read = /(?:读取|基于|使用|依赖|参考|\b(?:read|use|consume|based on)\b)/i;

const exclusion = /不(?:要|得|改|修改|更新|动|写|碰|允许|涉及|可|需要)|禁止|别改|除外|排除|仅限只读|\b(?:not|never|except|exclude|avoid|without|don['’]t)\b/i;

function mentionedPaths(text: string) {
  const reads: string[] = [];
  const writes: string[] = [];
  for (const clause of text.split(/[\n;；。]/)) {
    let target: string[] | undefined;
    let start = 0;
    for (const match of clause.matchAll(/(?:^|[\s\x60"'（(：:,，、]|[\u4e00-\u9fff])((?:[\w.-]+\/)+[\w.-]+\/?|[\w-]+\.[a-zA-Z][\w.-]*)(?=$|[\s\x60"'）),，、]|[\u4e00-\u9fff])/g)) {
      const prefix = clause.slice(start, match.index + match[0].length - match[1]!.length);
      if (exclusion.test(prefix)) target = undefined;
      else if (read.test(prefix)) target = reads;
      else if (write.test(prefix)) target = writes;
      const path = match[1]!.replace(/\.$/, "");
      if (validScope(path)) target?.push(path);
      start = match.index + match[0].length;
    }
  }
  return { reads, writes };
}

export function inferParallelScopes(goal: string, count: number) {
  if (exclusion.test(goal)) return;
  if (count < 2 || /然后|之后|先|再|依赖|基于|只读|禁止|不要|[*?\\]|\.\.\/|:\/|\b(?:then|after|before|depends?|using|without|not|read.only)\b/i.test(goal)) return;
  const clauses = goal.split(/[\n;；。]+/).map(part => part.trim()).filter(Boolean);
  if (clauses.length !== count) return;
  const groups = clauses.map(clause => mentionedPaths(clause));
  if (groups.some(group => group.reads.length || !group.writes.length || group.writes.length > 64)) return;
  const paths = groups.flatMap(group => group.writes);
  if (paths.some((path, i) => paths.slice(0, i).some(other => scopesOverlap(path, other)))) return;
  return groups.map(group => group.writes);
}

type Item = TaskResources & { id?: string; dependsOn?: string[]; orderOnly?: string[]; title: string; body: string };

export function inferTaskDependencies<T extends Item>(items: T[]) {
  const nodes = items.map((item, i) => {
    const hints = mentionedPaths(item.title + "\n" + item.body);
    return { item, id: item.id?.trim() || "item_" + (i + 1), deps: new Set(item.dependsOn),
      orderOnly: new Set(item.orderOnly?.filter(id => item.dependsOn?.includes(id))),
      reads: [...new Set([...(item.reads ?? []), ...hints.reads])],
      writes: [...new Set([...(item.writes ?? []), ...hints.writes])] };
  });
  const byId = new Map(nodes.map(node => [node.id, node]));
  if (byId.size !== nodes.length) throw new Error("Duplicate decomposition item id");
  const producers = new Map<string, string[]>();
  for (const { id, item } of nodes) {
    for (const name of item.produces ?? []) {
      const label = key(name);
      producers.set(label, [...(producers.get(label) ?? []), id]);
    }
  }
  for (const { id, item, deps, orderOnly } of nodes) {
    for (const match of item.body.matchAll(/(?:^|[\n;；。])\s*(?:依赖(?:任务)?|depends on(?: task)?)\s*[:：]?\s*[\x60"']?([\w-]+)/gi)) {
      const source = match[1]!;
      if (source !== id && byId.has(source)) {
        deps.add(source);
        orderOnly.delete(source);
      }
    }
    for (const name of item.consumes ?? []) {
      const upstream = producers.get(key(name));
      if (!upstream?.some(source => source !== id)) throw new Error("Missing producer for " + name);
      for (const source of upstream) if (source !== id) {
        deps.add(source);
        orderOnly.delete(source);
      }
    }
  }

  const ordered: typeof nodes = [];
  const visiting = new Set<string>();
  const done = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    const node = byId.get(id);
    if (!node) throw new Error("Unknown decomposition item dependency " + id);
    if (visiting.has(id)) throw new Error("Decomposition item dependency cycle at " + id);
    visiting.add(id);
    node.deps.forEach(visit);
    visiting.delete(id);
    done.add(id);
    ordered.push(node);
  }
  nodes.forEach(node => visit(node.id));

  function waitsFor(node: typeof nodes[number], id: string): boolean {
    const pending = new Set(node.deps);
    for (const dep of pending) {
      if (dep === id) return true;
      byId.get(dep)!.deps.forEach(next => pending.add(next));
    }
    return false;
  }
  const overlaps = (paths: string[], other: string[]) => paths.some(p => other.some(q => scopesOverlap(p, q)));
  type Edge = [typeof nodes[number], typeof nodes[number]];
  const writers: Edge[] = [];
  const inputs: Edge[] = [];
  const files = ordered.filter(node => node.reads.length || node.writes.length);
  const external = (reader: typeof files[number], writer: typeof files[number]) => reader.reads.some(path =>
    overlaps([path], writer.writes) && !reader.writes.some(other => key(path) === key(other)));
  for (const [i, a] of files.entries()) {
    for (const b of files.slice(i + 1)) {
      const shared = overlaps(a.writes, b.writes);
      if (shared) writers.push([a, b]);
      const forward = overlaps(a.writes, b.reads);
      const reverse = overlaps(b.writes, a.reads);
      if (forward && reverse && shared) {
        if (external(b, a)) inputs.push([a, b]);
        if (external(a, b)) inputs.push([b, a]);
        continue;
      }
      if (forward && (external(b, a) || !waitsFor(a, b.id))) inputs.push([a, b]);
      if (reverse && (external(a, b) || !waitsFor(b, a.id))) inputs.push([b, a]);
    }
  }
  // Resolve data flow before imposing an arbitrary order on competing writers.
  for (const [source, target] of inputs) {
    if (waitsFor(source, target.id)) throw new Error("File dependency cycle between " + source.id + " and " + target.id);
    target.deps.add(source.id);
    target.orderOnly.delete(source.id);
  }
  for (const [a, b] of writers) {
    if (!waitsFor(a, b.id) && !waitsFor(b, a.id)) {
      b.deps.add(a.id);
      b.orderOnly.add(a.id);
    }
  }
  return nodes.map(({ item, id, deps, orderOnly }) => {
    for (const source of orderOnly) {
      if ([...deps].some(dep => dep !== source && waitsFor(byId.get(dep)!, source))) {
        deps.delete(source);
        orderOnly.delete(source);
      }
    }
    return { ...item, id, dependsOn: [...deps], orderOnly: [...orderOnly] };
  });
}
