import { useState } from "react";
import { Link } from "react-router-dom";
import { RotateCcw, UserPlus } from "lucide-react";
import RobotBuilder from "../components/RobotBuilder";
import { useT } from "../i18n";
import { useApp } from "../state/app";
import { defaultBuild } from "../robot/build";

/** The 3D builder without an account: nothing here is loaded from or saved to a team. */
export default function RobotDemo() {
  const t = useT();
  const session = useApp((s) => s.session);
  const [build, setBuild] = useState(defaultBuild);
  return (
    <main className="page">
      <div className="row spread wrap" style={{ marginBottom: 20, alignItems: "flex-end" }}>
        <div>
          <h1>{t("builder.demo")}</h1>
          <p className="lead" style={{ margin: 0 }}>{t("builder.demoNote")}</p>
        </div>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => setBuild(defaultBuild())}><RotateCcw size={16} /> {t("builder.restoreDemo")}</button>
          {!session && <Link className="btn primary" to="/register"><UserPlus size={16} /> {t("landing.ctaRegister")}</Link>}
        </div>
      </div>
      <RobotBuilder value={build} onChange={setBuild} />
    </main>
  );
}
