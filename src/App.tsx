import type { ReactElement } from "react";
import { useEffect, lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, RotateCcw, WifiOff } from "lucide-react";
import { useApp } from "./state/app";
import { useLang, useT } from "./i18n";
import Nav from "./components/Nav";
import { authLink } from "./storage/authLink";
import { ForgotPage, LoginPage, RegisterPage, ResetPage, TeamGate } from "./pages/Auth";

const Landing = lazy(() => import("./pages/Landing"));
const TablePage = lazy(() => import("./pages/TablePage"));
const CodePage = lazy(() => import("./pages/CodePage"));
const RobotDemo = lazy(() => import("./pages/RobotDemo"));
const RobotPage = lazy(() => import("./pages/RobotPage"));
const ComparePage = lazy(() => import("./pages/ComparePage"));
const TeamPage = lazy(() => import("./pages/TeamPage"));

function Private({ children }: { children: ReactElement }) {
  const session = useApp((s) => s.session);
  if (!session) return <Navigate to="/login" replace />;
  return children;
}

function Splash() {
  const t = useT();
  return <div className="splash" role="status"><Loader2 className="spin" size={26} /> {t("common.loading")}</div>;
}

/** The browser remembers an account but the cloud does not answer. */
function Offline() {
  const t = useT();
  const { init, logout } = useApp();
  return (
    <div className="splash">
      <WifiOff size={34} />
      <div>
        <h1 style={{ color: "var(--ink)" }}>{t("offline.title")}</h1>
        <p style={{ maxWidth: "46ch" }}>{t("offline.text")}</p>
      </div>
      <div className="row wrap" style={{ justifyContent: "center" }}>
        <button className="btn primary lg" onClick={() => init()}><RotateCcw size={18} /> {t("offline.retry")}</button>
        <button className="btn ghost lg" onClick={() => logout()}>{t("nav.logout")}</button>
      </div>
    </div>
  );
}

export default function App() {
  const { ready, session, toast, problem, recovery, init } = useApp();
  const lang = useLang((s) => s.lang);
  const loc = useLocation();
  useEffect(() => {
    init();
  }, [init]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  if (!ready) return <div className="app"><Splash /></div>;
  const home = authLink.expired ? "/login" : "/";
  // pages that work without an account stay open whatever happens to the account
  const open = ["/compare", "/robot-demo", "/about"].includes(loc.pathname);
  return (
    <div className={"app" + (session ? " signed" : "")}>
      <Nav />
      <Suspense fallback={<Splash />}>
        {recovery ? <ResetPage /> : problem === "no_team" && !open ? <TeamGate /> : problem === "network" && !open ? <Offline /> : (
          <Routes location={loc}>
            <Route path="/" element={session ? <Navigate to="/table" replace /> : <Landing />} />
            <Route path="/about" element={<Landing />} />
            <Route path="/login" element={session ? <Navigate to="/table" replace /> : <LoginPage />} />
            <Route path="/forgot" element={session ? <Navigate to="/team" replace /> : <ForgotPage />} />
            <Route path="/register" element={session ? <Navigate to="/table" replace /> : <RegisterPage />} />
            <Route path="/setup" element={<Private><RobotPage setup /></Private>} />
            <Route path="/table" element={<Private><TablePage /></Private>} />
            <Route path="/code" element={<Private><CodePage /></Private>} />
            <Route path="/robot-demo" element={<RobotDemo />} />
            <Route path="/robot" element={<Private><RobotPage /></Private>} />
            <Route path="/team" element={<Private><TeamPage /></Private>} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="*" element={<Navigate to={home} replace />} />
          </Routes>
        )}
      </Suspense>
      <AnimatePresence>
        {toast && (
          <motion.div className="toast" role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
