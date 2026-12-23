// Keeps the team's workspace on screen and in the cloud the same:
//  - saves shortly after every change, tries again when the connection fails,
//  - never overwrites a teammate's newer version (merges instead),
//  - picks up teammates' changes while the site is open,
//  - keeps unsaved work in this browser if the page is closed too early.
import { AuthError, StorageAdapter, Workspace } from "../storage/types";
import { mergeWorkspace } from "../storage/merge";
import { upgradeWorkspace } from "./workspace";

export type SaveStatus = "idle" | "saving" | "saved" | "error";
type Store = Pick<StorageAdapter, "loadWorkspace" | "saveWorkspace" | "revision">;

export interface SyncHooks {
  get(): Workspace;
  /** a teammate's changes arrived */
  receive(ws: Workspace): void;
  status(s: SaveStatus): void;
}
interface Draft {
  base: Workspace;
  ws: Workspace;
}

const SAVE_DELAY = 700;
const PULL_EVERY = 20_000;
const draftKey = (teamId: string) => `zg.draft.v1.${teamId}`;

function readDraft(teamId: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(teamId)) ?? "null") as Draft | null;
    return d?.ws && d.base ? { base: upgradeWorkspace(d.base), ws: upgradeWorkspace(d.ws) } : null;
  } catch {
    return null;
  }
}

export class WorkspaceSync {
  private base!: Workspace;
  private rev: string | null = null;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<boolean> | null = null;
  private failures = 0;
  private stopped = false;
  private hooks!: SyncHooks;

  private constructor(private store: Store, private teamId: string) {}

  /** Loads the workspace. Throws if it cannot be read — never invents an empty one. */
  static async open(store: Store, teamId: string, fresh: () => Workspace): Promise<{ sync: WorkspaceSync; ws: Workspace }> {
    const s = new WorkspaceSync(store, teamId);
    const loaded = await store.loadWorkspace(teamId);
    let ws = loaded ? upgradeWorkspace(loaded.ws) : fresh();
    s.rev = loaded?.rev ?? null;
    s.base = ws;
    s.dirty = !loaded;
    const draft = readDraft(teamId);
    if (draft && draft.ws.updatedAt !== loaded?.ws.updatedAt) {
      ws = loaded ? mergeWorkspace(draft.base, draft.ws, ws) : draft.ws;
      s.dirty = true;
    } else s.clearDraft();
    return { sync: s, ws };
  }

  start(hooks: SyncHooks) {
    this.hooks = hooks;
    if (this.dirty) this.schedule(0);
    if (typeof window === "undefined") return;
    const visible = () => document.visibilityState === "visible";
    const onVisible = () => void (visible() ? this.pull() : this.flush());
    const onHide = () => {
      if (this.dirty || this.saving) this.writeDraft();
    };
    const onOnline = () => void (this.dirty ? this.flush() : this.pull());
    const every = window.setInterval(() => visible() && void this.pull(), PULL_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("online", onOnline);
    this.unlisten = () => {
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("online", onOnline);
    };
  }
  private unlisten = () => {};

  /** Saves what is left and stops. */
  async stop() {
    const ok = await this.flush();
    if (!ok) this.writeDraft();
    this.stopped = true;
    clearTimeout(this.timer);
    this.unlisten();
  }

  changed() {
    this.dirty = true;
    this.hooks.status("saving");
    this.schedule(SAVE_DELAY);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Saves now; false if it did not work (it will be tried again). */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.saving) {
      await this.saving;
      return this.dirty ? this.flush() : true;
    }
    if (!this.dirty) return true;
    this.saving = this.save();
    const ok = await this.saving;
    this.saving = null;
    // edited again while saving
    if (ok && this.dirty) this.schedule(SAVE_DELAY);
    return ok;
  }

  private async save(): Promise<boolean> {
    this.hooks.status("saving");
    for (let attempt = 0; attempt < 5; attempt++) {
      const mine = this.hooks.get();
      this.dirty = false;
      try {
        this.rev = await this.store.saveWorkspace(this.teamId, mine, this.rev);
        this.base = mine;
        this.failures = 0;
        this.clearDraft();
        this.hooks.status("saved");
        return true;
      } catch (e) {
        this.dirty = true;
        if (!(e instanceof AuthError && e.code === "conflict")) break;
        try {
          await this.takeTheirs();
        } catch {
          break;
        }
      }
    }
    this.failures += 1;
    this.hooks.status("error");
    this.writeDraft();
    this.schedule(Math.min(60_000, 3000 * 2 ** this.failures));
    return false;
  }

  /** Merges the stored version into the one on screen. */
  private async takeTheirs() {
    const loaded = await this.store.loadWorkspace(this.teamId);
    if (!loaded) {
      this.rev = null;
      return;
    }
    const theirs = upgradeWorkspace(loaded.ws);
    const merged = mergeWorkspace(this.base, this.hooks.get(), theirs);
    this.base = theirs;
    this.rev = loaded.rev;
    this.hooks.receive({ ...merged, updatedAt: this.dirty ? new Date().toISOString() : theirs.updatedAt });
  }

  /** Looks for changes saved by teammates. */
  async pull() {
    if (this.dirty || this.saving || this.stopped) return;
    try {
      const rev = await this.store.revision(this.teamId);
      if (!rev || rev === this.rev || this.dirty || this.saving) return;
      await this.takeTheirs();
    } catch {
      /* offline: the next change or focus tries again */
    }
  }

  private writeDraft() {
    try {
      localStorage.setItem(draftKey(this.teamId), JSON.stringify({ base: this.base, ws: this.hooks.get() } satisfies Draft));
    } catch {
      /* no room: the retry above is still running */
    }
  }
  private clearDraft() {
    try {
      localStorage.removeItem(draftKey(this.teamId));
    } catch {
      /* ignore */
    }
  }
}
