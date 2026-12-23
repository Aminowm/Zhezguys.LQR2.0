import { describe, expect, it } from "vitest";
import { AuthError, Loaded, Workspace } from "../storage/types";
import { WorkspaceSync } from "./sync";
import { defaultWorkspace } from "./workspace";

/** A shared database with a version number, like the cloud table. */
class Db {
  row: Loaded | null = null;
  n = 0;
  offline = false;
  private check() {
    if (this.offline) throw new AuthError("network");
  }
  async loadWorkspace() {
    this.check();
    return this.row && { ws: JSON.parse(JSON.stringify(this.row.ws)) as Workspace, rev: this.row.rev };
  }
  async revision() {
    this.check();
    return this.row?.rev ?? null;
  }
  async saveWorkspace(_: string, ws: Workspace, rev: string | null) {
    this.check();
    if ((this.row?.rev ?? null) !== rev) throw new AuthError("conflict");
    this.row = { ws: JSON.parse(JSON.stringify(ws)), rev: String(++this.n) };
    return this.row.rev;
  }
}

async function person(db: Db) {
  const { sync, ws } = await WorkspaceSync.open(db, "team", defaultWorkspace);
  const me = { ws, sync, status: "" };
  sync.start({ get: () => me.ws, receive: (w) => (me.ws = w), status: (s) => (me.status = s) });
  await sync.flush();
  const edit = (fn: (w: Workspace) => void) => {
    const next = JSON.parse(JSON.stringify(me.ws)) as Workspace;
    fn(next);
    me.ws = next;
    sync.changed();
  };
  return { me, sync, edit };
}

describe("WorkspaceSync", () => {
  it("keeps the work of two people saving at the same moment", async () => {
    const db = new Db();
    const a = await person(db);
    const b = await person(db);
    a.edit((w) => (w.programs[0].code = "from A"));
    b.edit((w) => (w.programs[1].code = "from B"));
    await a.sync.flush();
    await b.sync.flush();
    expect(db.row!.ws.programs.map((p) => p.code)).toEqual(["from A", "from B"]);
    await a.sync.pull();
    expect(a.me.ws.programs[1].code).toBe("from B");
    await Promise.all([a.sync.stop(), b.sync.stop()]);
  });

  it("refuses to open instead of replacing the team's work when the network is down", async () => {
    const db = new Db();
    const a = await person(db);
    a.edit((w) => (w.programs[0].code = "important"));
    await a.sync.stop();
    db.offline = true;
    await expect(WorkspaceSync.open(db, "team", defaultWorkspace)).rejects.toThrow();
    db.offline = false;
    expect(db.row!.ws.programs[0].code).toBe("important");
  });

  it("keeps edits made offline and saves them later", async () => {
    const db = new Db();
    const a = await person(db);
    db.offline = true;
    a.edit((w) => (w.programs[0].code = "offline work"));
    expect(await a.sync.flush()).toBe(false);
    expect(a.me.status).toBe("error");
    db.offline = false;
    expect(await a.sync.flush()).toBe(true);
    expect(db.row!.ws.programs[0].code).toBe("offline work");
    await a.sync.stop();
  });
});
