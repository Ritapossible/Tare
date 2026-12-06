// One buy at a time across processes. The store is a JSON file read and rewritten by each buy, and the
// spending caps are checked against it, so two processes buying at once (the console and the CLI)
// could each see the old total and both pay (audit B5). A lock file beside the store, created
// exclusively and holding the owner's pid, serialises them. A lock left by a process that is gone is
// taken over.

import { openSync, writeSync, closeSync, readFileSync, unlinkSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export class BusyError extends Error {
  constructor(pid) {
    super(`another Tare process (pid ${pid}) is buying; try again when it finishes`);
    this.code = "BUSY";
    this.status = 409;
  }
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM"; // exists, owned by someone else
  }
}

// → release(). Throws BusyError when a live process holds the lock.
export function acquireLock(path) {
  mkdirSync(dirname(path), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          if (readFileSync(path, "utf8").trim() === String(process.pid)) unlinkSync(path);
        } catch {
          // already gone
        }
      };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      let pid = NaN;
      try {
        pid = Number(readFileSync(path, "utf8").trim());
      } catch {
        // vanished between open and read: retry
      }
      if (pid === process.pid || alive(pid)) throw new BusyError(pid);
      try {
        unlinkSync(path); // stale: its owner is gone
      } catch {
        // someone else removed it first
      }
    }
  }
  throw new BusyError("unknown");
}

// Wraps an async function so each call holds the lock for its whole run. Calls in the same process
// queue behind each other; a call while another process holds the lock fails with BusyError.
export function withLock(path, fn) {
  let tail = Promise.resolve();
  return (...args) => {
    const run = tail.then(async () => {
      const release = acquireLock(path);
      try {
        return await fn(...args);
      } finally {
        release();
      }
    });
    tail = run.catch(() => {});
    return run;
  };
}
