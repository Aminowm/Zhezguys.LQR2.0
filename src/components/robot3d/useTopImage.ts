import { useEffect, useState } from "react";
import { paintedRobot } from "../../robot/paint";
import type { RobotBuild } from "../../robot/build";
import type { M3 } from "../../robot/pose";
import type { TopImage } from "./topView";

/** three.js is loaded only when a picture is first needed; without WebGL the caller keeps its drawing. */
const view = () => import("./topView");

export function useRobotTop(b?: RobotBuild): TopImage | null {
  const [img, setImg] = useState<TopImage | null>(null);
  useEffect(() => {
    if (!b) return setImg(null);
    let live = true;
    const wait = setTimeout(() => {
      const { parts, pins } = paintedRobot(b);
      view().then((v) => v.topImage(parts, pins)).then((i) => live && setImg(i), () => live && setImg(null));
    }, 60);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [b]);
  return img;
}

/** Picture of one part turned as on the robot, its middle at 0, 0. */
export function usePartTop(geo: string | undefined, rot: M3, color: string): TopImage | null {
  const [img, setImg] = useState<TopImage | null>(null);
  const key = geo + rot.join() + color;
  useEffect(() => {
    if (!geo) return;
    let live = true;
    view().then((v) => v.topImage([{ id: "", geo, rot, pos: [0, 0, 0], color }], [], 4)).then((i) => live && setImg(i), () => {});
    return () => {
      live = false;
    };
  }, [key]);
  return img;
}

/** Product picture for the parts catalogue. */
export function useThumbnail(geo: string | undefined, color: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!geo) return;
    let live = true;
    view().then((v) => v.thumbnail(geo, color)).then((u) => live && setUrl(u), () => {});
    return () => {
      live = false;
    };
  }, [geo, color]);
  return geo ? url : null;
}
