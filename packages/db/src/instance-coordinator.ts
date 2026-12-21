import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { chmodSync, realpathSync } from "node:fs";

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

// This sidecar contains only local process metadata, never task payloads or credentials.
export function createInstanceCoordinator(filename: string, port: number, pid = process.pid) {
  const path = realpathSync(filename) + ".instances";
  const db = new Database(path);
  chmodSync(path, 0o600);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS instances (
      id TEXT PRIMARY KEY, pid INTEGER NOT NULL, port INTEGER NOT NULL,
      heartbeat INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS leases (
      resource TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS departures (epoch INTEGER NOT NULL);
    INSERT INTO departures SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM departures);
    CREATE TRIGGER IF NOT EXISTS notify_departure AFTER DELETE ON instances
      BEGIN UPDATE departures SET epoch = epoch + 1; END;
  `);
  const id = randomUUID();
  db.prepare("INSERT INTO instances(id,pid,port,heartbeat) VALUES(?,?,?,?)").run(id, pid, port, Date.now());
  const insert = db.prepare("INSERT OR IGNORE INTO leases(resource,owner) VALUES(?,?)");
  const remove = db.prepare("DELETE FROM leases WHERE resource=? AND owner=?");
  const holder = db.prepare("SELECT id, port FROM leases JOIN instances ON owner=id WHERE resource=?");
  const active = new Set<string>();
  let dirty = false;
  let revisions = "";
  const epoch = db.prepare("SELECT epoch FROM departures").pluck();
  let seenEpoch = epoch.get();

  function owner(key: string) {
    return holder.get(key) as { id: string; port: number } | undefined;
  }
  function claim(key: string) {
    return insert.run(key, id).changes === 1;
  }
  function release(key: string) {
    if (!active.has(key)) remove.run(key, id);
  }
  // Keep ownership while background work continues after the HTTP response.
  function enter(key: string) {
    if (active.has(key) || (!claim(key) && owner(key)?.id !== id)) return false;
    active.add(key);
    return true;
  }
  function leave(key: string, keep = false) {
    active.delete(key);
    if (!keep) release(key);
  }

  const peers = db.prepare("SELECT id,pid,revision,heartbeat FROM instances WHERE id<>? ORDER BY id");
  const update = db.prepare("UPDATE instances SET heartbeat=?, revision=revision+? WHERE id=?");
  const forget = db.prepare("DELETE FROM instances WHERE id=? AND heartbeat=?");
  const beat = db.transaction(() => {
    const now = Date.now();
    update.run(now, dirty ? 1 : 0, id);
    const versions: string[] = [];
    for (const row of peers.all(id) as Array<{ id: string; pid: number; revision: number; heartbeat: number }>) {
      // A slow or suspended live process must never lose a running Agent.
      if (!alive(row.pid)) {
        forget.run(row.id, row.heartbeat);
      } else {
        versions.push(row.id + ":" + row.revision);
      }
    }
    return { epoch: epoch.get(), versions: versions.join(",") };
  });
  return {
    id, port, owner, enter, leave, release, claim,
    changed() { dirty = true; },
    busy() {
      return Boolean(db.prepare("SELECT 1 FROM leases WHERE owner=? AND resource <> 'scheduler' LIMIT 1").get(id));
    },
    heartbeat() {
      const result = beat.immediate();
      dirty = false;
      const departed = result.epoch !== seenEpoch;
      const changed = result.versions !== revisions || departed;
      seenEpoch = result.epoch;
      revisions = result.versions;
      return { changed, departed };
    },
    close() {
      db.prepare("DELETE FROM instances WHERE id=?").run(id);
      db.close();
    }
  };
}

export type InstanceCoordinator = ReturnType<typeof createInstanceCoordinator>;
