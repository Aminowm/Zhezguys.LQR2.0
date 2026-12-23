import { Matrix4 } from "three";
import type { M3 } from "../../robot/pose";

export const matrixOf = (r: M3) => new Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1);
