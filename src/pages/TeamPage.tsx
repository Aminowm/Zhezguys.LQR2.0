import { useEffect, useRef, useState } from "react";
import { Download, Upload, Cloud, HardDrive } from "lucide-react";
import { useApp, isCloud } from "../state/app";
import { useT } from "../i18n";
import { storage, Member, Workspace } from "../storage";
import CopyButton from "../components/ui/CopyButton";
import { downloadText } from "../lib/browser";
import { NewPasswordForm } from "./Auth";

export default function TeamPage() {
  const t = useT();
  const { session, ws, replaceWorkspace, notify } = useApp();
  const [members, setMembers] = useState<Member[] | null | "error">(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (session) storage.members(session.team.id).then(setMembers).catch(() => setMembers("error"));
  }, [session]);

  if (!session || !ws) return null;
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="stack" style={{ gap: 18 }}>
        <div>
          <h1>{session.team.name}</h1>
        </div>
        <div className="card">
          <h3>{t("team.joinCode")}</h3>
          <div className="row wrap">
            <span className="mono" style={{ fontSize: "2rem", letterSpacing: "0.3em", fontWeight: 600 }}>{session.team.joinCode}</span>
            <CopyButton text={session.team.joinCode} />
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>{t("team.joinCodeHint")}</p>
        </div>
        <div className="card">
          <h3>{t("team.members")}</h3>
          {members === "error" && <p className="muted" style={{ margin: 0 }}>{t("auth.err.network")}</p>}
          {members === null && <p className="muted" style={{ margin: 0 }}>{t("common.loading")}</p>}
          <table className="data">
            <tbody>
              {Array.isArray(members) && members.map((m) => (
                <tr key={m.id}>
                  <td style={{ fontWeight: 600 }}>{m.firstName} {m.lastName}</td>
                  <td className="muted">{m.email}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>{t("team.backup")}</h3>
          <div className="banner small" style={{ marginBottom: 12 }}>
            {isCloud ? <Cloud size={16} /> : <HardDrive size={16} />} {isCloud ? t("team.storageCloud") : t("team.storageLocal")}
          </div>
          <div className="row wrap">
            <button
              className="btn"
              onClick={() => downloadText(`${session.team.name.replace(/[^\p{L}\p{N}-]+/gu, "_")}-workspace.json`, JSON.stringify(ws, null, 2), "application/json")}
            >
              <Download size={16} /> {t("team.export")}
            </button>
            <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={16} /> {t("team.import")}</button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const data = JSON.parse(await f.text()) as Workspace;
                  if (data?.version !== 1 || !data.files || !Array.isArray(data.programs) || !data.robot) throw new Error("bad");
                  if (confirm(t("team.importConfirm"))) replaceWorkspace(data);
                } catch {
                  notify(t("team.importBad"));
                }
              }}
            />
          </div>
        </div>
        {storage.setPassword && (
          <div className="card">
            <h3>{t("team.password")}</h3>
            <div style={{ maxWidth: 380 }}><NewPasswordForm onDone={() => notify(t("auth.passwordSaved"))} /></div>
          </div>
        )}
      </div>
    </div>
  );
}
