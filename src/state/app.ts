import { create } from "zustand";
import { storage, AuthError, RegisterInput, Session, Workspace } from "../storage";
import { authLink } from "../storage/authLink";
import { SaveStatus, WorkspaceSync } from "./sync";
import { defaultWorkspace, upgradeWorkspace } from "./workspace";
import type { RobotProfile } from "../sim/robot";

const PENDING_ROBOT = "zg.pendingRobot.v1";
function takePendingRobot(): RobotProfile | null {
  try {
    const raw = localStorage.getItem(PENDING_ROBOT);
    localStorage.removeItem(PENDING_ROBOT);
    return raw ? (JSON.parse(raw) as RobotProfile) : null;
  } catch {
    return null;
  }
}
function newWorkspace(robot: RobotProfile | null | undefined) {
  return robot ? defaultWorkspace(robot) : defaultWorkspace();
}

type Theme = "light" | "dark" | "system";
/** why nobody is signed in although this browser remembers an account */
type Problem = "network" | "no_team" | null;

interface AppState {
  ready: boolean;
  session: Session | null;
  ws: Workspace | null;
  save: SaveStatus;
  theme: Theme;
  toast: string | null;
  problem: Problem;
  /** opened from a "forgot password" e-mail: ask for a new password first */
  recovery: boolean;
  /** last merge with a teammate's version, so open pages can adapt (undo history) */
  merged: { before: Workspace; after: Workspace } | null;
  init(): Promise<void>;
  register(input: RegisterInput, robot?: RobotProfile): Promise<{ needsConfirm?: boolean }>;
  login(email: string, password: string): Promise<void>;
  finishTeam(mode: "create" | "join", value: string): Promise<void>;
  setPassword(password: string): Promise<void>;
  logout(): Promise<void>;
  update(fn: (ws: Workspace) => Workspace): void;
  replaceWorkspace(ws: Workspace): void;
  setTheme(t: Theme): void;
  notify(msg: string): void;
}

let sync: WorkspaceSync | null = null;
let starting = false;
let toastTimer: number | undefined;

function applyTheme(t: Theme) {
  const el = document.documentElement;
  if (t === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0f1f1d" : "#eef2f0");
}

function savedTheme(): Theme {
  try {
    const t = localStorage.getItem("zg.theme.2") as Theme | null;
    return t === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export const useApp = create<AppState>((set, get) => {
  /** Opens the team's workspace; throws when it cannot be loaded. */
  const enter = async (session: Session, robot?: RobotProfile) => {
    const opened = await WorkspaceSync.open(storage, session.team.id, () => newWorkspace(robot ?? takePendingRobot()));
    sync = opened.sync;
    set({ session, ws: opened.ws, problem: null, save: "idle" });
    sync.start({
      get: () => get().ws!,
      receive: (after) => set((s) => ({ ws: after, merged: { before: s.ws!, after } })),
      status: (save) => set({ save }),
    });
  };
  /** Signed in, but the team or its workspace could not be reached. */
  const problemOf = (e: unknown): Problem => (e instanceof AuthError && ["no_team", "bad_code", "team_required"].includes(e.code) ? "no_team" : "network");

  return {
  ready: false,
  session: null,
  ws: null,
  save: "idle",
  theme: savedTheme(),
  toast: null,
  problem: null,
  recovery: false,
  merged: null,

  async init() {
    applyTheme(get().theme);
    if (sync || starting) return;
    starting = true;
    set({ ready: false, problem: null });
    try {
      const session = await storage.getSession();
      if (session) await enter(session);
      if (session && authLink.recovery) set({ recovery: true });
    } catch (e) {
      set({ problem: problemOf(e), recovery: authLink.recovery });
    }
    starting = false;
    set({ ready: true });
  },

  async register(input, robot) {
    const res = await storage.register(input);
    if (res.needsConfirm) {
      if (robot) {
        try {
          localStorage.setItem(PENDING_ROBOT, JSON.stringify(robot));
        } catch {
          /* ignore */
        }
      }
      return { needsConfirm: true };
    }
    await enter(res.session!, robot);
    return {};
  },

  async login(email, password) {
    let session: Session;
    try {
      session = await storage.login(email, password);
    } catch (e) {
      if (problemOf(e) !== "no_team") throw e;
      set({ problem: "no_team" });
      return;
    }
    await enter(session);
  },

  async finishTeam(mode, value) {
    if (storage.finishTeam) await enter(await storage.finishTeam(mode, value));
  },

  async setPassword(password) {
    await storage.setPassword?.(password);
    set({ recovery: false });
  },

  async logout() {
    const s = sync;
    sync = null;
    await s?.stop();
    await storage.logout();
    set({ session: null, ws: null, save: "idle", problem: null, recovery: false, merged: null });
  },

  update(fn) {
    const { ws, session } = get();
    if (!ws || !session) return;
    set({ ws: { ...fn(ws), updatedAt: new Date().toISOString() } });
    sync?.changed();
  },

  replaceWorkspace(ws) {
    get().update(() => upgradeWorkspace(ws));
  },

  setTheme(t) {
    try {
      localStorage.setItem("zg.theme.2", t);
    } catch {
      /* ignore */
    }
    applyTheme(t);
    set({ theme: t });
  },

  notify(msg) {
    clearTimeout(toastTimer);
    set({ toast: msg });
    toastTimer = window.setTimeout(() => set({ toast: null }), 2800);
  },
  };
});

export const isCloud = storage.kind === "cloud";
