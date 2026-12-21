import { randomInt } from "node:crypto";
import type Database from "better-sqlite3";

export function nextProjectShortId(sqlite: Database.Database) {
  const exists = sqlite.prepare("SELECT 1 FROM projects WHERE short_id = ?");
  for (;;) {
    const id = Array.from({ length: 8 }, () => String.fromCharCode(97 + randomInt(26))).join("");
    if (!exists.get(id)) return id;
  }
}

// Tasks are soft-deleted. Allocate within the insert's write transaction.
export function taskNumberAllocator(sqlite: Database.Database) {
  const epoch = Date.UTC(2020, 0, 1);
  let last = sqlite.prepare("SELECT COALESCE(MAX(task_number), 0) FROM tasks").pluck().get() as number;
  return (createdAt: string) => {
    const time = Date.parse(createdAt);
    last = Math.max(last + 1, Number.isFinite(time) ? time - epoch : 0);
    return last;
  };
}
