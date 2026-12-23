import { Component, lazy, ReactNode, RefObject, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Box, RotateCw } from "lucide-react";
import { DictKey, useLang, useT } from "../i18n";
import { SOCIAL } from "../config";
import { CATALOG_BY_ID } from "../robot/catalog";
import { useTimeline } from "../landing/timeline";
import { METHODS, Method, ROUTE as CODE } from "../landing/story";
import { clamp, headingAt, LABELS, PART_COUNT, PARTS, ROUTE, ROUTE_MS, routeTime, sample, story, TOTAL_G, TURN, TURN_MS, turnTime, weighed } from "../landing/scene";
import type { Live } from "../landing/Stage";
import "../landing/landing.css";

const Stage = lazy(() => import("../landing/Stage"));

/** The page works without the 3D scene too (old phone, WebGL switched off). */
class NoScene extends Component<{ children: ReactNode; onFail(): void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
const hasWebGL = () => {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
};

const SCENES: DictKey[] = ["story.nav.start", "story.nav.parts", "story.nav.turn", "story.nav.route", "story.nav.why", "story.nav.join"];
/** degrees shown by the close-up scale, each way from 90° */
const LENS = 1.2;

export default function Landing() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const num = useCallback((v: number, digits: number) => v.toLocaleString(lang === "en" ? "en" : "ru", { minimumFractionDigits: digits, maximumFractionDigits: digits }), [lang]);
  const sections = useRef<(HTMLElement | null)[]>([]);
  const sec = (i: number) => (el: HTMLElement | null) => { sections.current[i] = el; };
  const live = useRef<Live>({ t: null, hero: 0, labels: [] });
  const paint = useRef<() => void>(() => {});
  const [scene, setScene] = useState<"wait" | "ready" | "none">(() => (hasWebGL() ? "wait" : "none"));
  const [at, setAt] = useState(0);

  // numbers that change with the scroll are written straight to the page, without re-rendering it
  const total = useRef<HTMLElement>(null);
  const clock = useRef<HTMLElement>(null);
  const angle = useRef<Partial<Record<Method, HTMLElement | null>>>({});
  const hands = useRef<Partial<Record<Method, SVGGElement | null>>>({});
  const result = useRef<HTMLDivElement>(null);
  const lines = useRef<(HTMLElement | null)[]>([]);
  const routeClock = useRef<HTMLElement>(null);
  const pin = useRef<HTMLSpanElement>(null);
  const readout = useRef<HTMLElement>(null);

  const kick = useTimeline(sections, (tl) => {
    live.current.t = tl;
    paint.current();
    setAt(tl.at);
    if (total.current) total.current.textContent = num(weighed(clamp((tl.pin[PARTS] ?? 0) / 0.82)), 0);
    const ms = turnTime(tl.pin[TURN] ?? 0);
    if (clock.current) clock.current.textContent = num(ms / 1000, 2);
    for (const m of METHODS) {
      const h = headingAt(m, ms);
      const a = angle.current[m];
      if (a) a.textContent = num(h, 1) + "°";
      hands.current[m]?.setAttribute("transform", `translate(${clamp((h - 90) / LENS, -1.15, 1.15) * 150} 0)`);
    }
    if (result.current) result.current.dataset.on = String(ms >= TURN_MS - 1);
    const rm = routeTime(tl.pin[ROUTE] ?? 0);
    const line = story.route.lines.findLastIndex((x) => rm >= x);
    lines.current.forEach((el, i) => el && (el.dataset.state = rm >= ROUTE_MS ? "done" : i < line ? "done" : i === line && rm > 0 ? "now" : ""));
    if (routeClock.current) routeClock.current.textContent = num(rm / 1000, 1);
    // the copper pin slides along the beam between the holes
    const s = tl.enter.reduce((sum, e, i) => (i === 0 ? 0 : sum + e), 0);
    if (pin.current) pin.current.style.transform = `translateY(${(Math.min(s, SCENES.length - 1) * 100).toFixed(1)}%)`;
  });
  useEffect(() => kick.current(), [lang, scene, kick]);

  // ───── the robot makes a real turn when the page opens, and again on request ─────
  const running = useRef(0);
  const spin = useCallback((from: number) => {
    cancelAnimationFrame(running.current);
    const list = story.turn.h.lqr;
    const end = (list.length - 1) * story.turn.step;
    const show = (left: number) => {
      live.current.hero = left;
      if (readout.current) readout.current.textContent = num(90 + left, 1) + "°";
      paint.current();
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return show(list[list.length - 1] - 90);
    let t0 = 0;
    const step = (now: number) => {
      t0 ||= now + 500;
      const ms = Math.max(0, now - t0) * 0.6;
      show(from + sample(list, story.turn.step, ms));
      if (ms < end) running.current = requestAnimationFrame(step);
    };
    running.current = requestAnimationFrame(step);
  }, [num]);
  const ready = useCallback(() => {
    setScene("ready");
    spin(-90);
  }, [spin]);
  useEffect(() => () => cancelAnimationFrame(running.current), []);

  // the bar at the top takes the colour that is readable on the section under it
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--scene-ink", at === PARTS || at === 4 ? "var(--ink)" : "#fff");
    root.style.setProperty("--scene-ground", ["var(--copper)", document.documentElement.dataset.theme === "dark" ? "#35564f" : "var(--bg)", "var(--patina-deep)", "var(--patina)", "var(--bg)", "var(--copper)"][at]);
    return () => {
      root.style.removeProperty("--scene-ink");
      root.style.removeProperty("--scene-ground");
    };
  }, [at]);
  const go = (i: number) => {
    const el = sections.current[i];
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: "smooth" });
  };
  const partName = (id: string) => (lang === "en" ? CATALOG_BY_ID[id].en : CATALOG_BY_ID[id].ru).replace(/ \(.*\)$/, "");

  return (
    <main className="story">
      <div className="stage" aria-hidden data-state={scene}>
        {scene !== "ready" && <picture><source media="(max-width: 860px)" srcSet="story/robot-tall.webp" /><img className="poster" src="story/robot.webp" alt="" /></picture>}
        {scene !== "none" && (
          <NoScene onFail={() => setScene("none")}>
            <Suspense fallback={null}><Stage live={live} kick={paint} onReady={ready} /></Suspense>
          </NoScene>
        )}
        {LABELS.map((l, i) => (
          <div key={l.id} data-id={l.id} className="part-label" ref={(el) => { live.current.labels[i] = el; }}>
            <span>{partName(l.catalogId)} <b>{num(l.g, l.g < 10 ? 1 : 0)} {t("unit.g")}</b></span>
          </div>
        ))}
      </div>

      <section ref={sec(0)} className="scene copper">
        <div className="scene-body">
          <div className="scene-copy hero-copy">
            <h1>{t("landing.title")}</h1>
            <p>{t("story.lead")}</p>
            <div className="scene-actions">
              <Link to="/register" className="btn lg solid">{t("landing.ctaRegister")}</Link>
              <Link to="/robot-demo" className="btn lg outline"><Box size={18} /> {t("story.build")}</Link>
            </div>
          </div>
          <div className="hero-dial">
            <strong ref={readout as RefObject<HTMLElement>} className="num">{num(90, 1)}°</strong>
            <button type="button" className="btn outline sm" onClick={() => spin(-90)}><RotateCw size={16} /> {t("story.again")}</button>
          </div>
        </div>
      </section>

      <section ref={sec(1)} className="scene plain parts tall">
        <div className="scene-body pinned">
          <div className="scene-copy">
            <h2>{t("story.partsTitle")}</h2>
            <p>{t("story.partsText", { n: PART_COUNT })}</p>
            <p className="big-number"><strong ref={total as RefObject<HTMLElement>} className="num">{num(TOTAL_G, 0)}</strong> {t("unit.g")}</p>
            <p className="scene-note">{t("story.partsNote")}</p>
          </div>
        </div>
      </section>

      <section ref={sec(2)} className="scene deep tall">
        <div className="scene-body pinned">
          <div className="scene-copy right">
            <h2>{t("story.turnTitle")}</h2>
            <p>{t("story.turnText")}</p>
            <table className="race">
              <thead><tr><th>{t("story.method")}</th><th>{t("story.now")}</th><th>{t("story.meanError")}</th></tr></thead>
              <tbody>
                {METHODS.map((m) => (
                  <tr key={m}>
                    <th scope="row"><i className={`key ${m}`} aria-hidden />{t(`compare.${m}` as DictKey)}</th>
                    <td className="num" ref={(el) => { angle.current[m] = el; }}>{num(headingAt(m, TURN_MS), 1)}°</td>
                    <td className="num">{num(story.meanError[m], 2)}°</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="lens" ref={result} data-on="true">
              <svg viewBox="-190 -34 380 86" role="img" aria-label={t("story.lens")}>
                <path d="M-172 30H172" />
                {Array.from({ length: 25 }, (_, i) => i - 12).map((i) => <path key={i} d={`M${i * 12.5} 30v${i % 10 === 0 ? -20 : i % 5 === 0 ? -13 : -7}`} />)}
                {[-1, 0, 1].map((d) => <text key={d} x={d * 125} y="48" textAnchor="middle">{90 + d}°</text>)}
                {METHODS.map((m, i) => (
                  <g key={m} ref={(el) => { hands.current[m] = el; }} transform={`translate(${((headingAt(m, TURN_MS) - 90) / LENS) * 150} 0)`} className={`hand ${m}`}>
                    <path d={`M0 28V${-6 - i * 9}`} /><circle cy={-10 - i * 9} r="5" />
                  </g>
                ))}
              </svg>
              <span className="scene-note">{t("story.lens")}</span>
            </div>
            <div className="scene-foot">
              <span className="num"><strong ref={clock as RefObject<HTMLElement>}>{num(TURN_MS / 1000, 2)}</strong> {t("unit.s")}</span>
              <Link to="/compare" className="btn outline">{t("landing.ctaCompare")} <ArrowRight size={17} /></Link>
            </div>
          </div>
        </div>
      </section>

      <section ref={sec(3)} className="scene patina tall long">
        <div className="scene-body pinned">
          <div className="scene-copy route-copy">
            <h2>{t("story.routeTitle")}</h2>
            <p>{t("story.routeText")}</p>
            <ol className="code-run" aria-label={t("nav.code")}>
              {CODE.map((l, i) => <li key={i} ref={(el) => { lines.current[i] = el; }}><code>{l}</code></li>)}
            </ol>
            <div className="scene-foot"><span className="num"><strong ref={routeClock as RefObject<HTMLElement>}>{num(ROUTE_MS / 1000, 1)}</strong> {t("unit.s")}</span></div>
          </div>
        </div>
      </section>

      <section ref={sec(4)} className="scene plain why">
        <div className="why-grid">
          <div>
            <h2>{t("landing.howTitle")}</h2>
            <p className="lead">{t("landing.howText")}</p>
          </div>
          <dl className="equations">
            <div><dt>{t("story.eqModel")}</dt><dd>dω/dt = YAW_A·ω + YAW_B·u</dd></div>
            <div><dt>{t("story.eqCost")}</dt><dd>J = ∫ (e²/e_max² + ω²/ω_max² + u²/u_max²) dt</dd></div>
            <div><dt>{t("story.eqLaw")}</dt><dd>u = K1·e − K2·ω + Ki·∫e + u₀·e/(|e|+0.3)</dd></div>
          </dl>
          <p className="why-note">{t("landing.howK")}</p>
        </div>
      </section>

      <section ref={sec(5)} className="scene copper last">
        <div className="scene-body">
          <div className="scene-copy">
            <h2>{t("story.joinTitle")}</h2>
            <p>{t("story.joinText")}</p>
            <div className="scene-actions">
              <Link to="/register" className="btn lg solid">{t("landing.ctaRegister")}</Link>
              <Link to="/login" className="btn lg outline">{t("nav.login")}</Link>
            </div>
          </div>
        </div>
        <footer className="story-footer">
          <div>
            <span>{t("landing.madeBy")}</span>
            <a href={SOCIAL.instagram} target="_blank" rel="noreferrer">Instagram</a>
            <a href={SOCIAL.tiktok} target="_blank" rel="noreferrer">TikTok</a>
          </div>
          <p>
            {t("story.legal")}{" "}
            <a href="https://www.ldraw.org" target="_blank" rel="noreferrer">LDraw.org</a>{" "}
            (<a href="parts/CREDITS.txt" target="_blank" rel="noreferrer">CC BY</a>).
          </p>
        </footer>
      </section>

      <nav className="rail" aria-label={t("story.nav")}>
        <span className="rail-pin" ref={pin} aria-hidden />
        {SCENES.map((k, i) => (
          <button key={k} type="button" aria-label={t(k)} aria-current={at === i ? "step" : undefined} onClick={() => go(i)}><span>{t(k)}</span></button>
        ))}
      </nav>
    </main>
  );
}
