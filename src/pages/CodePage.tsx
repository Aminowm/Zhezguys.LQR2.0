import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FileCode2, Download, RotateCcw, Play, Plus, Cpu, Lock } from "lucide-react";
import { useApp } from "../state/app";
import { useT } from "../i18n";
import CodeEditor from "../components/CodeEditor";
import CopyButton from "../components/ui/CopyButton";
import { downloadText } from "../lib/browser";
import { buildHubProgram, CodeFileId, DEFAULT_FILES, FILE_NAMES, FILE_ORDER, MAX_PROGRAMS } from "../code/defaults";
import { canAddProgram, newProgram } from "../state/workspace";

export default function CodePage() {
  const t = useT();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { ws, update } = useApp();
  const fileParam = params.get("f") as CodeFileId | null;
  const progParam = params.get("p");
  const line = Number(params.get("line")) || null;

  const sel = useMemo(() => {
    if (!ws) return null;
    if (fileParam === ("main" as CodeFileId)) return { kind: "main" as const, id: "main" };
    if (fileParam && FILE_ORDER.includes(fileParam)) return { kind: "file" as const, id: fileParam };
    const p = ws.programs.find((x) => x.id === progParam) ?? ws.programs[0];
    return p ? { kind: "program" as const, id: p.id } : { kind: "file" as const, id: "lqr" as CodeFileId };
  }, [ws, fileParam, progParam]);

  if (!ws || !sel) return null;
  const program = sel.kind === "program" ? ws.programs.find((p) => p.id === sel.id)! : ws.programs[0];
  const prgNo = sel.kind === "program" ? ws.programs.indexOf(program) + 1 : 0;
  const hub = buildHubProgram(ws.files, ws.programs);
  const value = sel.kind === "main" ? hub : sel.kind === "file" ? ws.files[sel.id] : program.code;
  const onChange = (v: string) =>
    update((w) =>
      sel.kind === "file"
        ? { ...w, files: { ...w.files, [sel.id]: v } }
        : sel.kind === "program"
          ? { ...w, programs: w.programs.map((p) => (p.id === sel.id ? { ...p, code: v } : p)) }
          : w,
    );

  const fileTitle = sel.kind === "main" ? "main.py" : sel.kind === "file" ? FILE_NAMES[sel.id] : `prg ${prgNo} · ${program.name}`;
  const canAdd = canAddProgram(ws);

  const item = (key: string, active: boolean, onClick: () => void, label: string, dot?: string) => (
    <button key={key} type="button" onClick={onClick} className="file" aria-current={active ? "page" : undefined} title={label}>
      {dot ? <span className="dot" style={{ background: dot }} /> : <FileCode2 size={16} />} <span>{label}</span>
    </button>
  );

  return (
    <div className="page wide">
      <div style={{ display: "grid", gridTemplateColumns: "230px minmax(0,1fr)", gap: 16 }} className="code-grid">
        <aside className="file-list">
          <div className="label">{t("code.hub")}</div>
          <button type="button" onClick={() => setParams({ f: "main" })} className="file" aria-current={sel.kind === "main" ? "page" : undefined}>
            <Cpu size={16} /> <span>main.py</span>
          </button>
          <div className="divider" style={{ margin: "10px 0" }} />
          <div className="label">{t("code.files")}</div>
          <div className="stack" style={{ gap: 2 }}>
            {FILE_ORDER.map((f) => item(f, sel.kind === "file" && sel.id === f, () => setParams({ f }), FILE_NAMES[f]))}
          </div>
          <div className="divider" style={{ margin: "10px 0" }} />
          <div className="row spread" >
            <span className="label">{t("code.programs")} <span className="muted">{ws.programs.length}/{MAX_PROGRAMS}</span></span>
            <button
              className="icon-btn sm"
              aria-label={t("table.addProgram")}
              title={canAdd ? t("table.addProgram") : t("table.maxPrograms", { n: MAX_PROGRAMS })}
              disabled={!canAdd}
              onClick={() => {
                if (!canAdd) return;
                const p = newProgram(ws.programs.length, t("table.program", { n: ws.programs.length + 1 }));
                update((w) => ({ ...w, programs: [...w.programs, p] }));
                setParams({ p: p.id });
              }}
            >
              <Plus size={15} />
            </button>
          </div>
          <div className="stack" style={{ gap: 2 }}>
            {ws.programs.map((p, i) => item(p.id, sel.kind === "program" && sel.id === p.id, () => setParams({ p: p.id }), `${i + 1} · ${p.name}`, p.color))}
          </div>
        </aside>
        <section className="stack">
          <div className="row spread wrap">
            <div>
              <h1 style={{ margin: 0, fontSize: "1.5rem" }}>{fileTitle}</h1>
              <div className="tiny muted">{sel.kind === "main" ? t("code.mainHint") : sel.kind === "program" ? t("code.prgHint", { n: prgNo }) : t("code.order")}</div>
            </div>
            <div className="row wrap">
              {sel.kind === "file" && (
                <button
                  className="btn sm"
                  onClick={() => {
                    if (confirm(t("code.resetConfirm", { file: FILE_NAMES[sel.id] }))) onChange(DEFAULT_FILES[sel.id]);
                  }}
                >
                  <RotateCcw size={15} /> {t("code.resetFile")}
                </button>
              )}
              <CopyButton text={hub} title={t("code.exportHint")} />
              <button
                className="btn sm"
                title={t("code.exportHint")}
                onClick={() => downloadText("main.py", hub, "text/x-python")}
              >
                <Download size={15} /> {t("code.export")}
              </button>
              <button className="btn primary sm" onClick={() => nav("/table")}>
                <Play size={15} /> {t("code.runOnTable")}
              </button>
            </div>
          </div>
          {sel.kind === "main" && (
            <div className="note row" style={{ gap: 8 }}><Lock size={15} /> {t("code.mainReadonly")}</div>
          )}
          <CodeEditor key={sel.kind + sel.id} value={value} onChange={onChange} readOnly={sel.kind === "main"} height="max(320px, calc(100dvh - 260px))" errorLine={sel.kind === "main" ? null : line} label={fileTitle} />
          <p className="tiny muted" style={{ margin: 0 }}>{t("code.exportHint")}</p>
        </section>
      </div>
    </div>
  );
}
