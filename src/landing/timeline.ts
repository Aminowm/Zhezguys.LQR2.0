// Scroll position turned into story time. Nothing takes over the page's own scrolling:
// the story only follows it, slightly smoothed.
import { RefObject, useEffect, useRef } from "react";

export interface Timeline {
  /** smoothed scroll position and the real one, px */
  y: number;
  raw: number;
  vh: number;
  vw: number;
  /** 0 → 1 while a section slides in from the bottom of the window */
  enter: number[];
  /** the same without smoothing, for things that must stick to a section's edge */
  rawEnter: number[];
  /** 0 → 1 while a tall section stays pinned */
  pin: number[];
  /** section under the middle of the window */
  at: number;
  /** pointer, −1 … 1 */
  mx: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function useTimeline(sections: RefObject<(HTMLElement | null)[]>, onTick: (t: Timeline) => void) {
  const tick = useRef(onTick);
  tick.current = onTick;
  const kick = useRef<() => void>(() => {});
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(pointer: fine)").matches && !calm;
    let raf = 0;
    let last = 0;
    let boxes: { top: number; height: number }[] = [];
    let wantX = 0;
    const t: Timeline = { y: window.scrollY, raw: window.scrollY, vh: 1, vw: 1, enter: [], rawEnter: [], pin: [], at: 0, mx: 0 };
    const measure = () => {
      t.vh = window.innerHeight;
      t.vw = document.documentElement.clientWidth;
      boxes = (sections.current ?? []).map((el) => {
        const r = el?.getBoundingClientRect();
        return r ? { top: r.top + window.scrollY, height: r.height } : { top: Infinity, height: 1 };
      });
      start();
    };
    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      t.raw = window.scrollY;
      const k = calm ? 1 : 1 - Math.exp(-dt * 10);
      t.y += (t.raw - t.y) * k;
      t.mx += (wantX - t.mx) * (1 - Math.exp(-dt * 5));
      const busy = Math.abs(t.raw - t.y) > 0.4 || Math.abs(wantX - t.mx) > 0.002;
      if (!busy) t.y = t.raw;
      t.enter = boxes.map((b) => clamp((t.y + t.vh - b.top) / t.vh));
      t.rawEnter = boxes.map((b) => clamp((t.raw + t.vh - b.top) / t.vh));
      t.pin = boxes.map((b) => (b.height > t.vh + 2 ? clamp((t.y - b.top) / (b.height - t.vh)) : 0));
      t.at = Math.max(0, boxes.findLastIndex((b) => b.top <= t.raw + t.vh / 2));
      tick.current(t);
      if (busy) raf = requestAnimationFrame(frame);
      else {
        raf = 0;
        last = 0;
      }
    };
    const start = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    kick.current = start;
    const onMove = (e: PointerEvent) => {
      if (window.scrollY > window.innerHeight) return;
      wantX = (e.clientX / window.innerWidth) * 2 - 1;
      start();
    };
    const resized = new ResizeObserver(measure);
    resized.observe(document.body);
    window.addEventListener("scroll", start, { passive: true });
    window.addEventListener("resize", measure);
    if (fine) window.addEventListener("pointermove", onMove, { passive: true });
    measure();
    return () => {
      cancelAnimationFrame(raf);
      resized.disconnect();
      window.removeEventListener("scroll", start);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", onMove);
    };
  }, [sections]);
  return kick;
}
