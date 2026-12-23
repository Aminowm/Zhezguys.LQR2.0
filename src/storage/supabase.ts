// Cloud accounts with Supabase (free tier is enough for a whole season).
// Row Level Security in supabase/schema.sql makes sure a team can only read
// and write its own workspace — the server enforces it, not the browser.

import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthError, Loaded, Member, RegisterInput, RegisterResult, Session, StorageAdapter, Workspace } from "./types";

const offline = (e: { name?: string; message: string; status?: number }) =>
  e.name === "AuthRetryableFetchError" || /fetch|network|load failed/i.test(e.message) || (e.status ?? 0) >= 500;

export class SupabaseAdapter implements StorageAdapter {
  kind = "cloud" as const;
  private client: Promise<SupabaseClient>;

  constructor(url: string, anonKey: string) {
    this.client = import("@supabase/supabase-js").then(({ createClient }) =>
      createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } }),
    );
  }

  private async sessionFor(userId: string): Promise<Session | null> {
    const sb = await this.client;
    const { data: m, error } = await sb.from("members").select("user_id, team_id, first_name, last_name, email").eq("user_id", userId).maybeSingle();
    if (error) throw new AuthError("network", error.message);
    if (!m) return null;
    const { data: t, error: e2 } = await sb.from("teams").select("id, name, join_code").eq("id", m.team_id).single();
    if (e2 || !t) throw new AuthError("no_team", e2?.message);
    return {
      user: { id: m.user_id, email: m.email, firstName: m.first_name, lastName: m.last_name },
      team: { id: t.id, name: t.name, joinCode: t.join_code },
    };
  }

  /** The signed-in user; tells "no connection" apart from "signed out". */
  private async currentUser() {
    const sb = await this.client;
    const { data, error } = await sb.auth.getUser();
    if (data.user) return data.user;
    if (error && offline(error)) throw new AuthError("network", error.message);
    throw new AuthError("signed_out");
  }

  /** After e-mail confirmation the team is created/joined from the saved sign-up data. */
  private async ensureTeam(): Promise<Session> {
    const u = await this.currentUser();
    const existing = await this.sessionFor(u.id);
    if (existing) return existing;
    const md = (u.user_metadata ?? {}) as Record<string, string>;
    if (!md.team_mode) throw new AuthError("no_team");
    return this.finishTeam(md.team_mode as "create" | "join", md.team_value ?? "");
  }

  async getSession() {
    const sb = await this.client;
    const { data, error } = await sb.auth.getSession();
    if (!data.session) {
      if (error && offline(error)) throw new AuthError("network", error.message);
      return null;
    }
    try {
      return await this.ensureTeam();
    } catch (e) {
      if (e instanceof AuthError && e.code === "signed_out") return null;
      throw e; // "network", "no_team" and "bad_code" have their own screens
    }
  }

  async lookupTeam(joinCode: string) {
    const sb = await this.client;
    const { data, error } = await sb.rpc("lookup_team", { code: joinCode.trim().toUpperCase() });
    if (error) throw new AuthError("network", error.message);
    return (data as string | null) ?? null;
  }

  async finishTeam(mode: "create" | "join", value: string): Promise<Session> {
    const sb = await this.client;
    const u = await this.currentUser();
    const md = (u.user_metadata ?? {}) as Record<string, string>;
    const args = { first_name: md.first_name ?? "", last_name: md.last_name ?? "" };
    const { error } =
      mode === "create"
        ? await sb.rpc("create_team", { team_name: value, ...args })
        : await sb.rpc("join_team", { code: value.trim().toUpperCase(), ...args });
    if (error) {
      if (error.message.includes("bad_code")) throw new AuthError("bad_code");
      if (error.message.includes("team_required")) throw new AuthError("team_required");
      throw new AuthError("network", error.message);
    }
    const s = await this.sessionFor(u.id);
    if (!s) throw new AuthError("no_team");
    return s;
  }

  async register(input: RegisterInput): Promise<RegisterResult> {
    const sb = await this.client;
    if (input.mode === "join" && !(await this.lookupTeam(input.joinCode ?? ""))) throw new AuthError("bad_code");
    const { data, error } = await sb.auth.signUp({
      email: input.email.trim(),
      password: input.password,
      options: {
        emailRedirectTo: window.location.href.split("#")[0],
        data: {
          first_name: input.firstName.trim(),
          last_name: input.lastName.trim(),
          team_mode: input.mode,
          team_value: input.mode === "create" ? (input.teamName ?? "").trim() : (input.joinCode ?? "").trim().toUpperCase(),
        },
      },
    });
    if (error) {
      if (/registered/i.test(error.message)) throw new AuthError("email_taken");
      if (/rate limit|too many/i.test(error.message)) throw new AuthError("too_many");
      if (/password/i.test(error.message)) throw new AuthError("weak_password", error.message);
      throw new AuthError("network", error.message);
    }
    // Supabase answers with a user without identities when the address already has an account
    if (!data.session && data.user && data.user.identities?.length === 0) throw new AuthError("email_taken");
    if (!data.session) return { needsConfirm: true };
    return { session: await this.ensureTeam() };
  }

  async login(email: string, password: string) {
    const sb = await this.client;
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      if (/confirm/i.test(error.message)) throw new AuthError("not_confirmed");
      if (offline(error)) throw new AuthError("network", error.message);
      if (/rate limit|too many/i.test(error.message)) throw new AuthError("too_many");
      throw new AuthError("bad_login", error.message);
    }
    return this.ensureTeam();
  }

  async logout() {
    const sb = await this.client;
    // only this browser: a shared school computer must not sign the others out
    await sb.auth.signOut({ scope: "local" });
  }

  async requestReset(email: string) {
    const sb = await this.client;
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.href.split("#")[0] });
    if (!error) return;
    throw new AuthError(/rate limit|too many|seconds/i.test(error.message) ? "too_many" : "network", error.message);
  }

  async setPassword(password: string) {
    const sb = await this.client;
    const { error } = await sb.auth.updateUser({ password });
    if (!error) return;
    if (/different/i.test(error.message)) throw new AuthError("same_password");
    if (offline(error)) throw new AuthError("network", error.message);
    if (/session/i.test(error.message)) throw new AuthError("link_expired");
    throw new AuthError("weak_password", error.message);
  }

  async loadWorkspace(teamId: string): Promise<Loaded | null> {
    const sb = await this.client;
    const { data, error } = await sb.from("workspaces").select("data, updated_at").eq("team_id", teamId).maybeSingle();
    if (error) throw new AuthError("network", error.message);
    return data ? { ws: data.data as Workspace, rev: data.updated_at as string } : null;
  }

  async revision(teamId: string) {
    const sb = await this.client;
    const { data, error } = await sb.from("workspaces").select("updated_at").eq("team_id", teamId).maybeSingle();
    if (error) throw new AuthError("network", error.message);
    return (data?.updated_at as string | undefined) ?? null;
  }

  async saveWorkspace(teamId: string, ws: Workspace, rev: string | null) {
    const sb = await this.client;
    const { data: ud } = await sb.auth.getSession();
    const row = { data: ws, updated_at: new Date().toISOString(), updated_by: ud.session?.user.id };
    // the filter on updated_at makes the database refuse to overwrite a newer version
    const { data, error } =
      rev === null
        ? await sb.from("workspaces").insert({ team_id: teamId, ...row }).select("updated_at")
        : await sb.from("workspaces").update(row).eq("team_id", teamId).eq("updated_at", rev).select("updated_at");
    if (error) throw new AuthError(error.code === "23505" ? "conflict" : "network", error.message);
    if (!data?.length) throw new AuthError("conflict");
    return data[0].updated_at as string;
  }

  async members(teamId: string): Promise<Member[]> {
    const sb = await this.client;
    const { data, error } = await sb.from("members").select("user_id, first_name, last_name, email").eq("team_id", teamId);
    if (error) throw new AuthError("network", error.message);
    return (data ?? []).map((m) => ({ id: m.user_id, firstName: m.first_name, lastName: m.last_name, email: m.email }));
  }
}
