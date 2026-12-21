/**
 * 天井伏図（平面図に梁型・下がり壁・下がり天井の線を足したもの）の計算。
 *
 * 平面図の辺をそのまま使い、追加した線が持つ「範囲の天井高さ」から
 * 部屋の天井高さとの差（下がり高さ）を自動算出して数量にする。
 * 数量根拠を追えるように、追加した線も作成時のIDと取り付く辺のIDを保持する。
 */

import { round2, type SolvedShape } from "./shape";

/**
 * wallBeam: 壁付き梁型（壁面に付く梁。GL/GA）
 * ceilingBeam: 天井付梁型（壁から離れた梁。BL/BA）
 * dropWall: 下がり壁（DWL/DWA）
 * dropCeiling: 下がり天井（SL/SA。高さごとに長さを出す）
 */
export type CeilingElementKind =
  "wallBeam" | "ceilingBeam" | "dropWall" | "dropCeiling";

export interface CeilingElement {
  /** 数量根拠の追跡用のID */
  id: string;
  kind: CeilingElementKind;
  /** どの壁沿いか（未入力の寸法・作図位置に使う） */
  edgeId: string | null;
  /** 長さ。未入力なら取り付く壁の長さ */
  length: number | null;
  /** 天井伏図に見える幅（梁幅・下がり天井の見付） */
  width: number | null;
  /** 壁からの離れ（天井付梁型・下がり天井の位置） */
  offset: number | null;
  /** その範囲の天井高さ。部屋の天井高さとの差が下がり高さ */
  ceilingHeight: number | null;
  /** Ｈ（梁せい・下がり壁の高さ）。入れると壁の高さ（範囲の天井高さ）は自動で決まる */
  height?: number | null;
  /**
   * 取りつく天井高さ。空なら自動（その線の位置の天井。下がり天井の中なら下がった天井）。
   * 壁高さ＝取りつく天井高さ − Ｈ。
   */
  baseHeight?: number | null;
  /** 下がるのは線の向こう側（壁と反対側）か。未指定は壁側が下がる。
   *  自由線では ①→② の進行方向左側が下がる。inner を付けると右側が下がる */
  inner?: boolean;
  /**
   * 壁に沿わない下がり天井の線（自由線）。両端は辺の上に取る。
   * 入っているときは沿う壁・離れは使わない。
   * via は途中の折れ点（部屋の中の点。L字・コの字にするとき）
   */
  free?: {
    a: CeilingAnchor;
    b: CeilingAnchor;
    via?: CeilingPoint[];
  } | null;
  /**
   * 下がり天井の線を出す範囲（沿う壁の始まりの角から、壁の向きに測った位置。m）。
   * 空なら壁から壁まで。梁型で分かれた下がり天井を別々の行にしたときに入る
   */
  range?: CeilingRange | null;
  /** 下がり天井の範囲面積（範囲の自動判定は次段階。ここでは入力値を使う） */
  area: number | null;
  note: string;
}

export interface CeilingElementResult {
  element: CeilingElement;
  /** 確定した長さ */
  length: number | null;
  /** 下がり高さ（取りつく天井高さ − 範囲の天井高さ＝Ｈ） */
  drop: number | null;
  /** 取りつく天井高さ（自動判定または入力値） */
  baseHeight: number | null;
  /** 壁高さ（取りつく天井高さ − Ｈ） */
  wallHeight: number | null;
  /** 見付面積（梁型は幅と下がり高さから、下がり壁は下がり高さから） */
  area: number | null;
}

/** 印刷に出す天井伏図の行か。沿う壁が無く（指定なし・無い壁）自由線でもなく長さも空の行は、線も数量も無いので出さない */
export function isPrintableCeilingItem(item: CeilingElementResult): boolean {
  return (item.element.free ?? null) !== null || item.length !== null;
}

export interface CeilingPoint {
  x: number;
  y: number;
}

/**
 * 自由線の端点（辺の上の位置）。
 * 割合で覚えるので、寸法の変更・縮尺合わせ・回転でも辺の上の同じ所につく
 */
export interface CeilingAnchor {
  /** どの辺の上か（壁・開口・柱・曲面壁すべて選べる。曲面壁は弦の上） */
  edgeId: string;
  /** 辺の始まりの角から終わりの角への割合（0=始まりの角、1=終わりの角） */
  rate: number;
  /**
   * 独立柱の真ん中に付けるときは柱のid。
   * 柱が消えたり読み込めないときは、辺の上の位置（edgeId+rate）に戻る
   */
  columnId?: string | null;
  /**
   * すでに引いた梁型（壁付き・天井付）の線の真ん中に付けるときは梁型のid。
   * その梁型が消えたり読み込めないときは、辺の上の位置（edgeId+rate）に戻る
   */
  elementId?: string | null;
  /** 梁型の線の真ん中に沿った割合（0=始まり、1=終わり。elementId があるとき使う） */
  elementRate?: number;
}

/** 沿う壁の始まりの角から壁の向きに測った範囲（from < to） */
export interface CeilingRange {
  from: number;
  to: number;
}

/**
 * 下がり天井が無い区画（梁型で分かれた天井など）に手で入れた天井高さ。
 * 区画の番号は線を足すと変わるので、その区画の中の点で覚える
 */
export interface CeilingRegionHeight {
  /** その区画の中の点（入れたときの番号の位置） */
  at: CeilingPoint;
  /** 部屋の天井高さからの下がり */
  drop: number;
}

/** 天井伏図のC番号に関する保存内容（ceilingCodesJson） */
export interface CeilingCodes {
  /** C番号を手で動かした位置（番号→ずらし量） */
  moves: Record<string, CeilingPoint>;
  /** 下がり天井が無い区画に入れた天井高さ */
  heights: CeilingRegionHeight[];
}

function isPoint(value: unknown): value is CeilingPoint {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { x?: unknown }).x === "number" &&
    typeof (value as { y?: unknown }).y === "number"
  );
}

/**
 * ceilingCodesJson を読む。古い形（番号→ずらし量だけ）もそのまま読める。
 * 壊れていれば空
 */
export function parseCeilingCodes(json: string): CeilingCodes {
  const empty: CeilingCodes = { moves: {}, heights: [] };
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return empty;
    const record = parsed as Record<string, unknown>;
    if ("moves" in record || "heights" in record) {
      const moves = record.moves;
      const heights = record.heights;
      return {
        moves:
          typeof moves === "object" && moves !== null && !Array.isArray(moves)
            ? Object.fromEntries(
                Object.entries(moves as Record<string, unknown>).filter(
                  (entry): entry is [string, CeilingPoint] => isPoint(entry[1]),
                ),
              )
            : {},
        heights: Array.isArray(heights)
          ? heights.filter(
              (row): row is CeilingRegionHeight =>
                typeof row === "object" &&
                row !== null &&
                isPoint((row as { at?: unknown }).at) &&
                typeof (row as { drop?: unknown }).drop === "number",
            )
          : [],
      };
    }
    return {
      moves: Object.fromEntries(
        Object.entries(record).filter(
          (entry): entry is [string, CeilingPoint] => isPoint(entry[1]),
        ),
      ),
      heights: [],
    };
  } catch {
    return empty;
  }
}

/** その点の、沿う辺の始まりの角から壁の向きに測った位置 */
export function alongWall(
  points: CeilingPoint[],
  index: number,
  target: CeilingPoint,
): number {
  const from = points[index];
  const to = points[(index + 1) % points.length];
  const size = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return (
    ((target.x - from.x) * (to.x - from.x) +
      (target.y - from.y) * (to.y - from.y)) /
    size
  );
}

/** 天井伏図に描く線（壁で止めた区間） */
export interface CeilingSegment {
  a: CeilingPoint;
  b: CeilingPoint;
  length: number;
}

function signedArea(points: CeilingPoint[]): number {
  return points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + (point.x * next.y - next.x * point.y);
  }, 0);
}

function cross(a: CeilingPoint, b: CeilingPoint): number {
  return a.x * b.y - a.y * b.x;
}

function inside(points: CeilingPoint[], target: CeilingPoint): boolean {
  let hit = false;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    const crosses = point.y > target.y !== next.y > target.y;
    if (!crosses) return;
    const x =
      point.x +
      ((target.y - point.y) / (next.y - point.y)) * (next.x - point.x);
    if (target.x < x) hit = !hit;
  });
  return hit;
}

/** 部屋の内側へ向く単位ベクトル（辺の法線） */
export function inwardNormal(
  points: CeilingPoint[],
  index: number,
): CeilingPoint {
  const from = points[index];
  const to = points[(index + 1) % points.length];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const size = Math.hypot(dx, dy) || 1;
  const sign = signedArea(points) >= 0 ? 1 : -1;
  return { x: (-dy / size) * sign, y: (dx / size) * sign };
}

/**
 * 辺から内側へ離した位置に引く線を、部屋の壁に当たるところで止める。
 * 下がり天井のように部屋を横切る線でも、○から○まで（壁から壁まで）になる。
 */
export function wallToWallLine(
  points: CeilingPoint[],
  index: number,
  distance: number,
): CeilingSegment | null {
  if (points.length < 3 || index < 0 || index >= points.length) return null;
  const from = points[index];
  const to = points[(index + 1) % points.length];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const size = Math.hypot(dx, dy);
  if (size === 0) return null;
  const dir = { x: dx / size, y: dy / size };
  const normal = inwardNormal(points, index);
  const base = {
    x: from.x + normal.x * distance,
    y: from.y + normal.y * distance,
  };
  if (Math.abs(distance) < 1e-6) {
    return { a: from, b: to, length: round2(size) };
  }

  const hits: number[] = [];
  points.forEach((point, no) => {
    const next = points[(no + 1) % points.length];
    const span = { x: next.x - point.x, y: next.y - point.y };
    const denom = cross(dir, span);
    if (Math.abs(denom) < 1e-9) return;
    const gap = { x: point.x - base.x, y: point.y - base.y };
    const u = cross(gap, dir) / denom;
    if (u < -1e-9 || u > 1 + 1e-9) return;
    const t = cross(gap, span) / denom;
    if (!hits.some((value) => Math.abs(value - t) < 1e-6)) hits.push(t);
  });
  hits.sort((a, b) => a - b);
  if (hits.length < 2) return null;

  const at = (t: number): CeilingPoint => ({
    x: base.x + dir.x * t,
    y: base.y + dir.y * t,
  });
  const middle = size / 2;
  let best: [number, number] | null = null;
  for (let no = 0; no + 1 < hits.length; no += 1) {
    const [start, end] = [hits[no], hits[no + 1]];
    if (end - start < 1e-6) continue;
    if (!inside(points, at((start + end) / 2))) continue;
    const holdsMiddle = start <= middle && middle <= end;
    if (holdsMiddle) {
      best = [start, end];
      break;
    }
    if (best === null || end - start > best[1] - best[0]) best = [start, end];
  }
  if (best === null) return null;
  return { a: at(best[0]), b: at(best[1]), length: round2(best[1] - best[0]) };
}

/** 辺の上の端点（rate は辺の始まりの角からの割合） */
function anchorPoint(
  points: CeilingPoint[],
  index: number,
  rate: number,
): CeilingPoint | null {
  if (index < 0 || index >= points.length) return null;
  const from = points[index];
  const to = points[(index + 1) % points.length];
  return {
    x: from.x + (to.x - from.x) * rate,
    y: from.y + (to.y - from.y) * rate,
  };
}

/** 経路に沿って rate（0=始まり、1=終わり）の所の点 */
export function pointOnPath(
  path: CeilingPoint[],
  rate: number,
): CeilingPoint | null {
  if (path.length < 2) return null;
  const spans: number[] = [];
  let total = 0;
  for (let no = 0; no + 1 < path.length; no += 1) {
    const span = Math.hypot(
      path[no + 1].x - path[no].x,
      path[no + 1].y - path[no].y,
    );
    spans.push(span);
    total += span;
  }
  if (total <= 0) return null;
  let left = Math.max(0, Math.min(1, rate)) * total;
  for (let no = 0; no < spans.length; no += 1) {
    if (left <= spans[no] || no === spans.length - 1) {
      const at = spans[no] <= 0 ? 0 : left / spans[no];
      return {
        x: path[no].x + (path[no + 1].x - path[no].x) * at,
        y: path[no].y + (path[no + 1].y - path[no].y) * at,
      };
    }
    left -= spans[no];
  }
  return null;
}

/**
 * 要素（梁型・下がり壁など）の「線の真ん中」の経路。
 * 自由線は引いた線そのもの、壁に沿うものは帯の真ん中の線（壁から壁まで）。
 * 別の梁型や線の端を付ける目印に使う
 */
export function elementCenterline(
  element: CeilingElement,
  solved: SolvedShape,
  elements: readonly CeilingElement[] = [],
  seen: ReadonlySet<string> = new Set<string>(),
): CeilingPoint[] | null {
  if (element.free !== null && element.free !== undefined) {
    if (seen.has(element.id)) return null;
    return freePath(
      element,
      solved,
      elements,
      new Set<string>([...seen, element.id]),
    );
  }
  const index = solved.edges.findIndex((row) => row.id === element.edgeId);
  if (index < 0 || solved.points.length < 3) return null;
  const width = element.width ?? 0;
  const offset = element.offset ?? 0;
  const distance =
    element.kind === "ceilingBeam"
      ? offset + width / 2
      : element.kind === "dropCeiling"
        ? offset
        : Math.max(width / 2, 0.01);
  const segment =
    element.kind === "wallBeam" || element.kind === "dropWall"
      ? offsetSegment(solved.points, index, distance)
      : wallToWallLine(solved.points, index, distance);
  return segment === null ? null : [segment.a, segment.b];
}

/**
 * 自由線の端点を座標にする。
 * 独立柱→すでに引いた梁型→辺の上、の順に探す（先のものが無くなっていれば辺の上に戻る）
 */
export function resolveCeilingAnchor(
  anchor: CeilingAnchor,
  solved: SolvedShape,
  elements: readonly CeilingElement[] = [],
  seen: ReadonlySet<string> = new Set<string>(),
): CeilingPoint | null {
  if ((anchor.columnId ?? null) !== null) {
    const column = solved.columns.find((row) => row.id === anchor.columnId);
    if (column !== undefined) return { x: column.x, y: column.y };
  }
  if ((anchor.elementId ?? null) !== null && !seen.has(anchor.elementId!)) {
    const target = elements.find((row) => row.id === anchor.elementId);
    if (target !== undefined) {
      // elementCenterline の中で target.id が seen に入る（先の循環はそこで切られる）
      const path = elementCenterline(target, solved, elements, seen);
      const point =
        path === null ? null : pointOnPath(path, anchor.elementRate ?? 0.5);
      if (point !== null) return point;
    }
  }
  const index = solved.edges.findIndex((row) => row.id === anchor.edgeId);
  return anchorPoint(solved.points, index, anchor.rate);
}

/** 自由線の両端（解決できない辺があれば null） */
function freeEnds(
  element: CeilingElement,
  solved: SolvedShape,
  elements: readonly CeilingElement[] = [],
  seen: ReadonlySet<string> = new Set<string>(),
): { a: CeilingPoint; b: CeilingPoint } | null {
  const free = element.free ?? null;
  if (free === null) return null;
  const seen2 = new Set<string>([...seen, element.id]);
  const a = resolveCeilingAnchor(free.a, solved, elements, seen2);
  const b = resolveCeilingAnchor(free.b, solved, elements, seen2);
  if (a === null || b === null) return null;
  return { a, b };
}

/** 自由線の経路（両端＋途中の折れ点。解決できない辺があれば null） */
function freePath(
  element: CeilingElement,
  solved: SolvedShape,
  elements: readonly CeilingElement[] = [],
  seen: ReadonlySet<string> = new Set<string>(),
): CeilingPoint[] | null {
  const ends = freeEnds(element, solved, elements, seen);
  if (ends === null) return null;
  return [ends.a, ...(element.free?.via ?? []), ends.b];
}

/**
 * 押した所にいちばん近い、その梁型の線の真ん中の上の位置。
 * 梁型に線の端を付けるときに使う（rate は線の真ん中に沿った割合）
 */
export function beamAttachPoint(
  element: CeilingElement,
  solved: SolvedShape,
  elements: readonly CeilingElement[],
  point: CeilingPoint,
): { rate: number; point: CeilingPoint; gap: number } | null {
  const path = elementCenterline(element, solved, elements, new Set<string>());
  if (path === null || path.length < 2) return null;
  const spans: number[] = [];
  let total = 0;
  for (let no = 0; no + 1 < path.length; no += 1) {
    const span = Math.hypot(
      path[no + 1].x - path[no].x,
      path[no + 1].y - path[no].y,
    );
    spans.push(span);
    total += span;
  }
  if (total <= 0) return null;
  let best: { rate: number; point: CeilingPoint; gap: number } | null = null;
  let traveled = 0;
  for (let no = 0; no < spans.length; no += 1) {
    const a = path[no];
    const b = path[no + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const span = spans[no];
    const rate =
      span <= 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.x - a.x) * dx + (point.y - a.y) * dy) / span ** 2,
            ),
          );
    const at = { x: a.x + dx * rate, y: a.y + dy * rate };
    const gap = Math.hypot(point.x - at.x, point.y - at.y);
    const along = (traveled + span * rate) / total;
    if (best === null || gap < best.gap) best = { rate: along, point: at, gap };
    traveled += span;
  }
  return best;
}

/**
 * 折れ線（端→折れ点→…→端）を部屋の中に入っているところで切った残り。
 * 凹んだ形では線がいったん外に出てまた入ることがあるので、ひと続きごとに返す。
 * 各ひと続きは外周から外周への折れ線（両端は部屋のふちの上）
 */
function pathInside(
  points: CeilingPoint[],
  path: CeilingPoint[],
): CeilingPoint[][] {
  const runs: CeilingPoint[][] = [];
  let current: CeilingPoint[] = [];
  const push = (point: CeilingPoint): void => {
    const last = current[current.length - 1];
    if (
      last !== undefined &&
      Math.hypot(point.x - last.x, point.y - last.y) < 1e-9
    )
      return;
    current.push(point);
  };
  for (let index = 0; index + 1 < path.length; index += 1) {
    const a = path[index];
    const b = path[index + 1];
    const span = { x: b.x - a.x, y: b.y - a.y };
    const size = Math.hypot(span.x, span.y);
    if (size < 1e-9) continue;
    const dir = { x: span.x / size, y: span.y / size };
    const hits: number[] = [0, size];
    points.forEach((point, no) => {
      const next = points[(no + 1) % points.length];
      const edge = { x: next.x - point.x, y: next.y - point.y };
      const denom = cross(dir, edge);
      if (Math.abs(denom) < 1e-9) return;
      const gap = { x: point.x - a.x, y: point.y - a.y };
      const rate = cross(gap, dir) / denom;
      if (rate < -1e-9 || rate > 1 + 1e-9) return;
      const t = cross(gap, edge) / denom;
      if (t < -1e-6 || t > size + 1e-6) return;
      if (!hits.some((value) => Math.abs(value - t) < 1e-6)) hits.push(t);
    });
    hits.sort((left, right) => left - right);
    const at = (t: number): CeilingPoint => ({
      x: a.x + dir.x * t,
      y: a.y + dir.y * t,
    });
    for (let no = 0; no + 1 < hits.length; no += 1) {
      const [start, end] = [hits[no], hits[no + 1]];
      if (end - start < 1e-6) continue;
      if (!inside(points, at((start + end) / 2))) continue;
      const startPoint = at(start);
      const endPoint = at(end);
      const last = current[current.length - 1];
      const joined =
        last !== undefined &&
        Math.hypot(startPoint.x - last.x, startPoint.y - last.y) < 1e-9;
      if (!joined && current.length >= 2) {
        runs.push(current);
        current = [];
      }
      push(startPoint);
      push(endPoint);
    }
  }
  if (current.length >= 2) runs.push(current);
  return runs;
}

/**
 * 線分を部屋の中に入っているところで切った残り。
 * 凹んだ形では線がいったん外に出てまた入ることがあるので、ひと続きごとに返す
 */
function chordInside(
  points: CeilingPoint[],
  a: CeilingPoint,
  b: CeilingPoint,
): CeilingSegment[] {
  const span = { x: b.x - a.x, y: b.y - a.y };
  const size = Math.hypot(span.x, span.y);
  if (size < 1e-9) return [];
  const dir = { x: span.x / size, y: span.y / size };
  const hits: number[] = [0, size];
  points.forEach((point, no) => {
    const next = points[(no + 1) % points.length];
    const edge = { x: next.x - point.x, y: next.y - point.y };
    const denom = cross(dir, edge);
    if (Math.abs(denom) < 1e-9) return;
    const gap = { x: point.x - a.x, y: point.y - a.y };
    const rate = cross(gap, dir) / denom;
    if (rate < -1e-9 || rate > 1 + 1e-9) return;
    const t = cross(gap, edge) / denom;
    if (t < -1e-6 || t > size + 1e-6) return;
    if (!hits.some((value) => Math.abs(value - t) < 1e-6)) hits.push(t);
  });
  hits.sort((left, right) => left - right);
  const at = (t: number): CeilingPoint => ({
    x: a.x + dir.x * t,
    y: a.y + dir.y * t,
  });
  const pieces: CeilingSegment[] = [];
  for (let no = 0; no + 1 < hits.length; no += 1) {
    const [start, end] = [hits[no], hits[no + 1]];
    if (end - start < 1e-6) continue;
    if (!inside(points, at((start + end) / 2))) continue;
    pieces.push({ a: at(start), b: at(end), length: round2(end - start) });
  }
  return pieces;
}

/**
 * 下がり天井の線（図に出る分）。
 * 自由線は両端を結んだ線を部屋の中で切ったもの、
 * 壁に沿う線は壁から壁まで（範囲が入っていればその範囲だけ）
 */
export function dropCeilingSegments(
  solved: SolvedShape,
  element: CeilingElement,
  elements: readonly CeilingElement[] = [],
): CeilingSegment[] {
  const points = solved.points;
  const ends = freeEnds(element, solved, elements);
  if (ends !== null) {
    const path = freePath(element, solved, elements) ?? [];
    if (path.length <= 2) return chordInside(points, ends.a, ends.b);
    return pathInside(points, path).flatMap((run) =>
      run.slice(0, -1).map((point, index) => ({
        a: point,
        b: run[index + 1],
        length: round2(
          Math.hypot(run[index + 1].x - point.x, run[index + 1].y - point.y),
        ),
      })),
    );
  }
  const line = dropCeilingLine(
    points,
    solved.edges.findIndex((row) => row.id === element.edgeId),
    element,
  );
  return line === null ? [] : [line];
}

/**
 * 自由線の経路（①→折れ点→②）を、部屋の中に入っている区間ごとに、
 * 線の進行方向の左側（inner が入っていれば右側）へ distance だけ離して返す。
 * 天井付梁型の帯（離れ〜離れ＋Ｗ）の両側の線を出すのに使う
 */
function offsetFreePathSegments(
  solved: SolvedShape,
  element: CeilingElement,
  distance: number,
  elements: readonly CeilingElement[] = [],
): CeilingSegment[] {
  const path = freePath(element, solved, elements);
  if (path === null || path.length < 2) return [];
  const side = element.inner === true ? -1 : 1;
  return pathInside(solved.points, path).flatMap((run) =>
    run.slice(0, -1).flatMap((point, index) => {
      const next = run[index + 1];
      const dx = next.x - point.x;
      const dy = next.y - point.y;
      const size = Math.hypot(dx, dy);
      if (size < 1e-9) return [];
      const nx = (-dy / size) * side;
      const ny = (dx / size) * side;
      return [
        {
          a: { x: point.x + nx * distance, y: point.y + ny * distance },
          b: { x: next.x + nx * distance, y: next.y + ny * distance },
          length: round2(size),
        },
      ];
    }),
  );
}

/**
 * 自由線の梁型が天井から取る帯（梁底）を、経路の一区間ごとの四角形で返す。
 * 帯は経路の左側（inner なら右側）の 離れ〜離れ＋Ｗ
 */
function freeBeamPolys(
  element: CeilingElement,
  solved: SolvedShape,
  elements: readonly CeilingElement[] = [],
): CeilingPoint[][] {
  const path = freePath(element, solved, elements);
  if (path === null || path.length < 2) return [];
  const [from, to] = barrierSpan(element);
  const side = element.inner === true ? -1 : 1;
  return pathInside(solved.points, path).flatMap((run) =>
    run.slice(0, -1).flatMap((point, index) => {
      const next = run[index + 1];
      const dx = next.x - point.x;
      const dy = next.y - point.y;
      const size = Math.hypot(dx, dy);
      if (size < 1e-9) return [];
      const nx = (-dy / size) * side;
      const ny = (dx / size) * side;
      return [
        [
          { x: point.x + nx * from, y: point.y + ny * from },
          { x: next.x + nx * from, y: next.y + ny * from },
          { x: next.x + nx * to, y: next.y + ny * to },
          { x: point.x + nx * to, y: point.y + ny * to },
        ],
      ];
    }),
  );
}

/**
 * 下がり天井の線（壁から壁）。範囲が入っていればその範囲だけに切る。
 * 範囲の外しか無ければ null
 */
export function dropCeilingLine(
  points: CeilingPoint[],
  index: number,
  element: CeilingElement,
): CeilingSegment | null {
  const line = wallToWallLine(points, index, element.offset ?? 0);
  const range = element.range ?? null;
  if (line === null || range === null) return line;
  const from = Math.max(alongWall(points, index, line.a), range.from);
  const to = Math.min(alongWall(points, index, line.b), range.to);
  if (to - from < 1e-6) return null;
  const start = points[index];
  const end = points[(index + 1) % points.length];
  const size = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  const dir = { x: (end.x - start.x) / size, y: (end.y - start.y) / size };
  const normal = inwardNormal(points, index);
  const offset = element.offset ?? 0;
  const at = (t: number): CeilingPoint => ({
    x: start.x + normal.x * offset + dir.x * t,
    y: start.y + normal.y * offset + dir.y * t,
  });
  return { a: at(from), b: at(to), length: round2(to - from) };
}

/** 沿う辺の位置 along を通る、壁に直角の線（部屋を十分に横切る長さ） */
function acrossWallLine(
  points: CeilingPoint[],
  index: number,
  along: number,
): CeilingSegment | null {
  if (points.length < 3 || index < 0 || index >= points.length) return null;
  const start = points[index];
  const end = points[(index + 1) % points.length];
  const size = Math.hypot(end.x - start.x, end.y - start.y);
  if (size === 0) return null;
  const dir = { x: (end.x - start.x) / size, y: (end.y - start.y) / size };
  const normal = inwardNormal(points, index);
  const reach =
    points.reduce(
      (best, point) =>
        Math.max(best, Math.hypot(point.x - start.x, point.y - start.y)),
      0,
    ) * 2;
  const base = { x: start.x + dir.x * along, y: start.y + dir.y * along };
  return {
    a: { x: base.x - normal.x * reach, y: base.y - normal.y * reach },
    b: { x: base.x + normal.x * reach, y: base.y + normal.y * reach },
    length: round2(reach * 2),
  };
}

/** 自由線の、下がる側へ向かう単位ベクトル（①→② の左側。inner なら右側） */
function freeLowerSide(
  a: CeilingPoint,
  b: CeilingPoint,
  element: CeilingElement,
): CeilingPoint | null {
  const span = { x: b.x - a.x, y: b.y - a.y };
  const size = Math.hypot(span.x, span.y);
  if (size < 1e-9) return null;
  const left = { x: -span.y / size, y: span.x / size };
  return element.inner === true ? { x: -left.x, y: -left.y } : left;
}

/** 形の外周の上にある点の位置（どの辺の、始めからの割合）。外周の上に無ければ null */
function boundaryPos(
  poly: CeilingPoint[],
  p: CeilingPoint,
): { index: number; t: number } | null {
  let best: { index: number; t: number; d2: number } | null = null;
  for (let index = 0; index < poly.length; index += 1) {
    const a = poly[index];
    const b = poly[(index + 1) % poly.length];
    const edge = { x: b.x - a.x, y: b.y - a.y };
    const size2 = edge.x * edge.x + edge.y * edge.y;
    if (size2 < 1e-12) continue;
    const t = Math.max(
      0,
      Math.min(1, ((p.x - a.x) * edge.x + (p.y - a.y) * edge.y) / size2),
    );
    const dx = p.x - (a.x + edge.x * t);
    const dy = p.y - (a.y + edge.y * t);
    const d2 = dx * dx + dy * dy;
    if (best === null || d2 < best.d2) best = { index, t, d2 };
  }
  return best !== null && best.d2 < 1e-8
    ? { index: best.index, t: best.t }
    : null;
}

/**
 * 形を、外周と外周を結ぶ折れ線で2つに分ける。
 * 折れ線の両端は形のふちの上にあること（pathInside で切ったひと続きを渡す）
 */
function splitPieceByPath(
  poly: CeilingPoint[],
  path: CeilingPoint[],
): CeilingPoint[][] {
  if (path.length < 2) return [poly];
  const first = path[0];
  const last = path[path.length - 1];
  const from = boundaryPos(poly, first);
  const to = boundaryPos(poly, last);
  if (from === null || to === null) return [poly];
  // 外周を from→to と to→from に歩いて2つに分け、間を折れ線で結ぶ。
  // 同じ辺の上のとき、割合の小さい方→大きい方は辺沿い（頂点なし）、
  // 大きい方→小さい方は外周を一周する
  const walk = (
    start: { index: number; t: number },
    end: { index: number; t: number },
  ): CeilingPoint[] => {
    if (start.index === end.index && start.t <= end.t) return [];
    const found: CeilingPoint[] = [];
    let index = start.index;
    do {
      index = (index + 1) % poly.length;
      found.push(poly[index]);
    } while (index !== end.index);
    return found;
  };
  const inner = path.slice(1, -1);
  const parts = [
    [first, ...walk(from, to), last, ...inner.slice().reverse()],
    [last, ...walk(to, from), first, ...inner],
  ];
  return parts.filter((row) => polygonArea(row) > 1e-6);
}

/**
 * 折れ線（ひと続きごと）で部屋を分けたときの、下がる側の形を全部返す。
 * 下がる側は「ひと続きの最初の線分の左側」（inner なら右側）にある区画
 */
function lowerSidePieces(
  points: CeilingPoint[],
  element: CeilingElement,
  runs: CeilingPoint[][],
): CeilingPoint[][] {
  let pieces = [points];
  runs.forEach((run) => {
    pieces = pieces.flatMap((poly) => splitPieceByPath(poly, run));
  });
  return runs.flatMap((run) => {
    const first = run[0];
    const second = run[1];
    const span = { x: second.x - first.x, y: second.y - first.y };
    const size = Math.hypot(span.x, span.y);
    if (size < 1e-9) return [];
    const left = { x: -span.y / size, y: span.x / size };
    const side = element.inner === true ? { x: -left.x, y: -left.y } : left;
    const probe = {
      x: (first.x + second.x) / 2 + side.x * 0.005,
      y: (first.y + second.y) / 2 + side.y * 0.005,
    };
    const piece = pieces.find((poly) => inside(poly, probe));
    return piece === undefined ? [] : [piece];
  });
}

/** その点がこの下がり天井の線より下がる側（壁側。inner なら線の向こう側。自由線は①→②の左側）か。範囲は見ない */
function loweredSide(
  solved: SolvedShape,
  element: CeilingElement,
  target: CeilingPoint,
  elements: readonly CeilingElement[] = [],
): boolean {
  const points = solved.points;
  const path = freePath(element, solved, elements);
  if (path !== null) {
    if (path.length > 2) {
      return lowerSidePieces(points, element, pathInside(points, path)).some(
        (poly) => inside(poly, target),
      );
    }
    const side = freeLowerSide(path[0], path[path.length - 1], element);
    if (side === null) return false;
    const distance =
      (target.x - path[0].x) * side.x + (target.y - path[0].y) * side.y;
    return distance >= -1e-6;
  }
  const index = solved.edges.findIndex((row) => row.id === element.edgeId);
  if (index < 0 || index >= points.length) return false;
  const from = points[index];
  const normal = inwardNormal(points, index);
  const reach = (target.x - from.x) * normal.x + (target.y - from.y) * normal.y;
  const far = element.offset ?? 0;
  return element.inner === true ? reach > far - 1e-6 : reach <= far + 1e-6;
}

/**
 * その点がこの下がり天井で下がっているか
 * （線より下がる側で、範囲があればその中）
 */
function loweredBy(
  solved: SolvedShape,
  element: CeilingElement,
  target: CeilingPoint,
  elements: readonly CeilingElement[] = [],
): boolean {
  if (!loweredSide(solved, element, target, elements)) return false;
  const range = element.range ?? null;
  if (range === null) return true;
  const index = solved.edges.findIndex((row) => row.id === element.edgeId);
  const along = alongWall(solved.points, index, target);
  return along > range.from - 1e-6 && along < range.to + 1e-6;
}

/** その線が取り付く辺から内側へ離す寸法 */
export function ceilingLineDistance(element: CeilingElement): number {
  if (element.kind === "wallBeam" || element.kind === "dropWall")
    return element.width ?? 0;
  return element.offset ?? 0;
}

/**
 * その要素が「取りつく天井」から下がる寸法（Ｈを入れていればそのまま使う）。
 * baseHeight には取りつく天井高さ（梁の前に下がり天井があればその高さ）を渡す。
 */
export function elementDrop(
  element: CeilingElement,
  baseHeight: number | null,
): number | null {
  if (element.height !== null && element.height !== undefined)
    return round2(element.height);
  if (baseHeight === null || element.ceilingHeight === null) return null;
  return round2(baseHeight - element.ceilingHeight);
}

/** その要素の代表点（梁底・下がり壁の真ん中）。取りつく天井を見るのに使う */
function elementCenter(
  element: CeilingElement,
  solved: SolvedShape,
  elements: readonly CeilingElement[] = [],
): CeilingPoint | null {
  const points = solved.points;
  const index = solved.edges.findIndex((row) => row.id === element.edgeId);
  if (points.length < 3 || index < 0) {
    // 自由線のときは帯（梁型）か線（それ以外）の真ん中
    const polys =
      element.kind === "ceilingBeam" || element.kind === "wallBeam"
        ? freeBeamPolys(element, solved, elements)
        : [];
    if (polys.length > 0)
      return polygonCenter(polys[Math.floor(polys.length / 2)]);
    const ends = freeEnds(element, solved, elements);
    if (ends === null) return null;
    return { x: (ends.a.x + ends.b.x) / 2, y: (ends.a.y + ends.b.y) / 2 };
  }
  const width = element.width ?? 0;
  const offset = element.offset ?? 0;
  const distance =
    element.kind === "ceilingBeam"
      ? offset + width / 2
      : Math.max(width / 2, 0.01);
  const segment =
    element.kind === "ceilingBeam"
      ? (wallToWallLine(points, index, distance) ??
        offsetSegment(points, index, distance))
      : offsetSegment(points, index, distance);
  if (segment === null) return null;
  return {
    x: (segment.a.x + segment.b.x) / 2,
    y: (segment.a.y + segment.b.y) / 2,
  };
}

/**
 * 要素ごとの「取りつく天井高さ」。
 * 入力があればその値、無ければその位置の天井（下がり天井の中なら下がった天井）を自動で使う。
 */
export function ceilingBaseHeights(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): Map<string, number | null> {
  const bases = new Map<string, number | null>();
  elements.forEach((element) => {
    if (element.baseHeight !== null && element.baseHeight !== undefined) {
      bases.set(element.id, round2(element.baseHeight));
      return;
    }
    if (roomCeilingHeight === null || element.kind === "dropCeiling") {
      bases.set(element.id, roomCeilingHeight);
      return;
    }
    const center = elementCenter(element, solved, elements);
    if (center === null) {
      bases.set(element.id, roomCeilingHeight);
      return;
    }
    const found = dropAt(elements, solved, roomCeilingHeight, center);
    bases.set(element.id, round2(roomCeilingHeight - found.drop));
  });
  return bases;
}

/**
 * 区画一覧で高さを入力した区画に取りつく梁型・下がり壁の天井高さを補う。
 * 手入力の高さと下がり天井の判定は、既存の取りつく天井高さを優先する。
 */
export function regionBaseHeights(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  heights: CeilingRegionHeight[] = [],
): Map<string, number | null> {
  const bases = ceilingBaseHeights(elements, solved, roomCeilingHeight);
  const points = solved.points;
  if (heights.length === 0 || roomCeilingHeight === null || points.length < 3)
    return bases;

  const notedRegions = ceilingRegions(
    elements,
    solved,
    roomCeilingHeight,
    false,
    false,
    heights,
  ).filter(
    (region) =>
      region.height !== null &&
      heights.some((height) =>
        region.parts.some((part) => inside(part, height.at)),
      ),
  );
  const heightAt = (target: CeilingPoint): number | null =>
    notedRegions.find((region) =>
      region.parts.some((part) => inside(part, target)),
    )?.height ?? null;

  elements.forEach((element) => {
    if (
      (element.baseHeight !== null && element.baseHeight !== undefined) ||
      (element.free ?? null) !== null ||
      (element.kind !== "wallBeam" &&
        element.kind !== "dropWall" &&
        element.kind !== "ceilingBeam") ||
      element.edgeId === null
    )
      return;
    const index = solved.edges.findIndex((row) => row.id === element.edgeId);
    if (index < 0 || index >= points.length) return;
    const from = points[index];
    const to = points[(index + 1) % points.length];
    const midpoint = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const normal = inwardNormal(points, index);
    const probeAt = (distance: number): CeilingPoint => ({
      x: midpoint.x + normal.x * distance,
      y: midpoint.y + normal.y * distance,
    });

    if (element.kind === "ceilingBeam") {
      const offset = element.offset ?? 0;
      const width = element.width ?? 0;
      const found = [offset - 0.005, offset + width + 0.005]
        .filter((distance) => distance > 0)
        .map((distance) => heightAt(probeAt(distance)))
        .filter((height): height is number => height !== null);
      if (found.length > 0) bases.set(element.id, Math.max(...found));
      return;
    }

    const height = heightAt(probeAt((element.width ?? 0) + 0.005));
    if (height !== null) bases.set(element.id, height);
  });

  return bases;
}

/**
 * 保存済みの「壁高さ（範囲の天井高さ）」をＨ（梁せい・下がり）に直す。
 * 計算書をコピーしたときに、元の部屋の天井高さで入れた壁高さが残らないようにする。
 */
export function normalizeCeilingHeights(
  elements: CeilingElement[],
  roomCeilingHeight: number | null,
): CeilingElement[] {
  if (roomCeilingHeight === null) return elements;
  return elements.map((element) => {
    if (element.height !== null && element.height !== undefined) return element;
    if (element.ceilingHeight === null) return element;
    return {
      ...element,
      height: round2(roomCeilingHeight - element.ceilingHeight),
      ceilingHeight: null,
    };
  });
}

/** 辺に沿って内側へ離した線（壁の長さいっぱい。切りません） */
function offsetSegment(
  points: CeilingPoint[],
  index: number,
  distance: number,
): CeilingSegment | null {
  if (points.length < 3 || index < 0 || index >= points.length) return null;
  const from = points[index];
  const to = points[(index + 1) % points.length];
  const size = Math.hypot(to.x - from.x, to.y - from.y);
  if (size === 0) return null;
  const normal = inwardNormal(points, index);
  return {
    a: { x: from.x + normal.x * distance, y: from.y + normal.y * distance },
    b: { x: to.x + normal.x * distance, y: to.y + normal.y * distance },
    length: round2(size),
  };
}

/**
 * 行き止まりになる線と、その線が天井から取っている場所（沿う壁からの離れの範囲）。
 * 梁型は梁底（壁付き＝壁〜Ｗ幅、天井付＝離れ〜離れ＋Ｗ幅）、下がり壁は壁〜Ｗ幅、
 * 下がり天井は壁〜離れ（そこは低い天井）。この範囲に入る線は消える
 */
interface CeilingBarrier {
  lines: CeilingSegment[];
  /** 沿う辺の番号 */
  index: number;
  /** 沿う辺からの離れの範囲（from < to） */
  from: number;
  to: number;
  /** 沿う辺の向きの範囲（下がり天井を範囲で分けたとき）。空なら壁から壁まで */
  along: CeilingRange | null;
  /**
   * 自由線のとき、線の位置と下がる側の向き（この向き側すべてがその線の取っている場所）。
   * 折れ線のときは下がる側の区画の形が pieces に入る
   */
  free: {
    a: CeilingPoint;
    side: CeilingPoint;
    pieces?: CeilingPoint[][];
  } | null;
}

/** 要素が天井から取っている場所（沿う辺からの離れの範囲） */
function barrierSpan(element: CeilingElement): [number, number] {
  const width = element.width ?? 0;
  const offset = element.offset ?? 0;
  if (element.kind === "ceilingBeam") return [offset, offset + width];
  if (element.kind === "dropCeiling") return [0, offset];
  return [0, width];
}

/** その点が、行き止まりの要素が取っている場所の中か */
function insideBarrier(
  points: CeilingPoint[],
  barrier: CeilingBarrier,
  target: CeilingPoint,
): boolean {
  if (barrier.free !== null) {
    if (barrier.free.pieces !== undefined)
      return barrier.free.pieces.some((poly) => inside(poly, target));
    const distance =
      (target.x - barrier.free.a.x) * barrier.free.side.x +
      (target.y - barrier.free.a.y) * barrier.free.side.y;
    return distance > 1e-6;
  }
  if (barrier.index < 0 || barrier.index >= points.length) return false;
  const from = points[barrier.index];
  const normal = inwardNormal(points, barrier.index);
  const distance =
    (target.x - from.x) * normal.x + (target.y - from.y) * normal.y;
  if (distance <= barrier.from + 1e-6 || distance >= barrier.to - 1e-6)
    return false;
  if (barrier.along === null) return true;
  const along = alongWall(points, barrier.index, target);
  return along > barrier.along.from + 1e-6 && along < barrier.along.to - 1e-6;
}

/**
 * 線を、当たった線のところで切り、行き止まりの要素が取っている場所
 * （梁底・下がり壁・低い天井）に入る区間を除いた残りを返す。
 * 梁型をまたぐ下がり天井は、梁の両側の2本に分かれる
 */
function cutByBarriers(
  points: CeilingPoint[],
  line: CeilingSegment,
  barriers: CeilingBarrier[],
): CeilingSegment[] {
  const span = { x: line.b.x - line.a.x, y: line.b.y - line.a.y };
  const size = Math.hypot(span.x, span.y);
  if (size === 0) return [line];
  const dir = { x: span.x / size, y: span.y / size };
  const cuts = [0, size];

  barriers.forEach((barrier) => {
    barrier.lines.forEach((segment) => {
      const other = {
        x: segment.b.x - segment.a.x,
        y: segment.b.y - segment.a.y,
      };
      const denom = cross(dir, other);
      if (Math.abs(denom) < 1e-9) return;
      const gap = { x: segment.a.x - line.a.x, y: segment.a.y - line.a.y };
      const u = cross(gap, dir) / denom;
      if (u < -1e-9 || u > 1 + 1e-9) return;
      const t = cross(gap, other) / denom;
      if (t < 1e-6 || t > size - 1e-6) return;
      if (!cuts.some((value) => Math.abs(value - t) < 1e-6)) cuts.push(t);
    });
  });

  cuts.sort((a, b) => a - b);
  const at = (t: number): CeilingPoint => ({
    x: line.a.x + dir.x * t,
    y: line.a.y + dir.y * t,
  });

  const pieces: CeilingSegment[] = [];
  for (let no = 0; no + 1 < cuts.length; no += 1) {
    const [start, end] = [cuts[no], cuts[no + 1]];
    if (end - start < 1e-6) continue;
    const middle = at((start + end) / 2);
    if (barriers.some((barrier) => insideBarrier(points, barrier, middle)))
      continue;
    pieces.push({ a: at(start), b: at(end), length: round2(end - start) });
  }
  return pieces;
}

/** 行き止まりになる要素（梁型・下がり壁、低い下がり天井）を線の形にする */
function barriersOf(
  solved: SolvedShape,
  rows: {
    element: CeilingElement;
    index: number;
    lines: (CeilingSegment | null)[];
  }[],
): CeilingBarrier[] {
  return rows.map((row) => {
    const [from, to] = barrierSpan(row.element);
    const elements = rows.map((row) => row.element);
    const ends = freeEnds(row.element, solved, elements);
    // 自由線の梁型が行き止まりになる所は、線の下がる側ではなく梁底の帯そのもの
    if (
      ends !== null &&
      (row.element.kind === "ceilingBeam" || row.element.kind === "wallBeam")
    ) {
      const polys = freeBeamPolys(row.element, solved, elements);
      return {
        element: row.element,
        index: row.index,
        lines: row.lines.filter(
          (line): line is CeilingSegment => line !== null,
        ),
        from: 0,
        to: 0,
        along: null,
        free: {
          a: ends.a,
          side: { x: 0, y: 0 },
          ...(polys.length > 0 ? { pieces: polys } : {}),
        },
      };
    }
    const free =
      ends === null
        ? null
        : (() => {
            const via = row.element.free?.via ?? [];
            if (via.length > 0) {
              const path = [ends.a, ...via, ends.b];
              return {
                a: ends.a,
                side: freeLowerSide(ends.a, ends.b, row.element) ?? {
                  x: 0,
                  y: 0,
                },
                pieces: lowerSidePieces(
                  solved.points,
                  row.element,
                  pathInside(solved.points, path),
                ),
              };
            }
            const side = freeLowerSide(ends.a, ends.b, row.element);
            return side === null ? null : { a: ends.a, side };
          })();
    return {
      lines: row.lines.filter((line): line is CeilingSegment => line !== null),
      index: row.index,
      from,
      to,
      along:
        row.element.kind === "dropCeiling" ? (row.element.range ?? null) : null,
      free,
    };
  });
}

/**
 * 立体で見た下がり（部屋の天井からの深さ）。
 * 取りつく天井が下がっていればその分も足す。Ｈが空なら null
 */
function ceilingDepths(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): Map<string, number | null> {
  const bases = ceilingBaseHeights(elements, solved, roomCeilingHeight);
  return new Map(
    elements.map((element) => {
      const base = bases.get(element.id) ?? roomCeilingHeight;
      const drop = elementDrop(element, base);
      if (drop === null) return [element.id, null];
      if (roomCeilingHeight === null || base === null)
        return [element.id, drop];
      return [element.id, round2(roomCeilingHeight - base + drop)];
    }),
  );
}

/**
 * other の線が row の行き止まりになるか。
 * 自分より低くなる（深い）線が行き止まり。同じ深さなら先に入れた行が通し。
 * 梁型・下がり壁にＨが無いときは天井より低いものとして下がり天井を止める
 */
function blocks(
  row: { element: CeilingElement; depth: number | null; order: number },
  other: { element: CeilingElement; depth: number | null; order: number },
): boolean {
  if (other.element.id === row.element.id) return false;
  if (other.depth === null) {
    return (
      row.element.kind === "dropCeiling" && other.element.kind !== "dropCeiling"
    );
  }
  if (row.depth === null) return true;
  if (other.depth > row.depth + 1e-6) return true;
  if (other.depth < row.depth - 1e-6) return false;
  // 同じ深さ。下がり天井どうしは両方とも通す（同じ高さの区画としてまとまる）
  if (
    row.element.kind === "dropCeiling" &&
    other.element.kind === "dropCeiling"
  )
    return false;
  return other.order < row.order;
}

/** 天井伏図に描く線（天井付梁型は両側の2本） */
export interface CeilingLine extends CeilingSegment {
  elementId: string;
  kind: CeilingElementKind;
  /** その要素の何本目の線か */
  no: number;
  /** 沿う辺からの離れ */
  distance: number;
  /** 両側が同じ高さ（下がり0）で、天井を分けていない線か */
  same: boolean;
}

/**
 * 天井伏図の線を作る。
 * 壁付き梁型・下がり壁は壁の長さのまま。
 * 下がり天井は、突き当たる壁か、梁型・下がり壁の線、自分より低い下がり天井で止める
 * （梁型は天井より低く見えるときだけ入れる線なので、端部は壁か梁になる）。
 * 天井付梁型は、突き当たる壁か、自分より低くなる線のところで止める。
 */
export function ceilingLines(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): CeilingLine[] {
  const points = solved.points;
  if (points.length < 3) return [];

  const distancesOf = (element: CeilingElement): number[] => {
    const width = element.width ?? 0;
    const offset = element.offset ?? 0;
    if (element.kind === "ceilingBeam") return [offset, offset + width];
    if (element.kind === "dropCeiling") return [offset];
    return [width];
  };

  const depths = ceilingDepths(elements, solved, roomCeilingHeight);

  const rough = elements.map((element, order) => {
    const index = solved.edges.findIndex((row) => row.id === element.edgeId);
    const crossing = element.kind === "wallBeam" || element.kind === "dropWall";
    const lines =
      element.kind === "dropCeiling"
        ? dropCeilingSegments(solved, element, elements).map((segment) => ({
            ...segment,
            elementId: element.id,
            kind: element.kind,
            no: 0,
            distance: element.offset ?? 0,
            same: elementDrop(element, roomCeilingHeight) === 0,
          }))
        : element.free !== null && element.free !== undefined
          ? distancesOf(element).flatMap((distance, no) =>
              offsetFreePathSegments(solved, element, distance, elements).map(
                (segment) => ({
                  ...segment,
                  elementId: element.id,
                  kind: element.kind,
                  no,
                  distance,
                  same: false,
                }),
              ),
            )
          : distancesOf(element).map((distance, no) => {
              const segment = crossing
                ? offsetSegment(points, index, distance)
                : wallToWallLine(points, index, distance);
              return segment === null
                ? null
                : {
                    ...segment,
                    elementId: element.id,
                    kind: element.kind,
                    no,
                    distance,
                    same: false,
                  };
            });
    return {
      element,
      index,
      order,
      lines,
      depth: depths.get(element.id) ?? null,
    };
  });

  return rough.flatMap((row) => {
    const clip =
      row.element.kind === "dropCeiling" || row.element.kind === "ceilingBeam";
    if (!clip)
      return row.lines.filter((line): line is CeilingLine => line !== null);

    // 自分より低くなる（下がりが大きい）線が行き止まりになる。
    // 下がり天井より梁底が高い梁型は下がり天井の中では見えないので、下がり天井が通し
    const barriers = barriersOf(
      solved,
      rough.filter((other) => blocks(row, other)),
    );

    return row.lines
      .filter((line): line is CeilingLine => line !== null)
      .flatMap((line) =>
        cutByBarriers(points, line, barriers).map((piece) => ({
          ...line,
          ...piece,
        })),
      );
  });
}

/**
 * 下がり天井の線を、自分より低い梁型・下がり壁のところで切る
 * （梁底に入る区間は消え、梁をまたぐ線は両側の2本になる）。
 * 梁底が下がり天井より高い梁型は下がり天井の中では見えないので切らない。ほかの下がり天井でも切らない
 */
export function cutByBeams(
  line: CeilingSegment,
  element: CeilingElement,
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): CeilingSegment[] {
  const points = solved.points;
  if (points.length < 3) return [line];
  const depths = ceilingDepths(elements, solved, roomCeilingHeight);
  const rowOf = (
    each: CeilingElement,
  ): { element: CeilingElement; depth: number | null; order: number } => ({
    element: each,
    depth: depths.get(each.id) ?? null,
    order: elements.indexOf(each),
  });
  const row = rowOf(element);
  const barriers = barriersOf(
    solved,
    elements
      .filter(
        (other) => other.kind !== "dropCeiling" && blocks(row, rowOf(other)),
      )
      .map((element) => {
        const index = solved.edges.findIndex(
          (row) => row.id === element.edgeId,
        );
        const width = element.width ?? 0;
        const offset = element.offset ?? 0;
        const distances =
          element.kind === "ceilingBeam" ? [offset, offset + width] : [width];
        return {
          element,
          index,
          lines: distances.map((distance) =>
            element.kind === "ceilingBeam"
              ? wallToWallLine(points, index, distance)
              : offsetSegment(points, index, distance),
          ),
        };
      }),
  );
  return cutByBarriers(points, line, barriers);
}

/** 線で囲まれた天井の区画（C1・C2…）。天井高さが同じ区画は1つにまとめる */
export interface CeilingRegion {
  /** 区画の番号（C1・C2…） */
  code: string;
  /** まとめた元の形（コ型・L型はいくつかに分かれる） */
  parts: CeilingPoint[][];
  /** 番号を出す位置（一番広いところの中央） */
  center: CeilingPoint;
  /** 番号を出す位置（離れている所にも1つずつ出す） */
  centers: CeilingPoint[];
  area: number;
  /** その区画の下がり（部屋の天井高さからの下がり） */
  drop: number;
  /** その区画の天井高さ */
  height: number | null;
  /** その区画を下げている下がり天井（壁に近い順）。天井高さはこの行に入る */
  elementIds: string[];
  /** その区画の境目になっている下がり天井（下がっていない側の区画でも高さを入れられる） */
  boundaryIds: string[];
}

/**
 * 区画の天井高さ（下がり）を、その区画の中の点で覚える。
 * 下がり天井の行のＨはその線で下がる側全体の既定で、こちらは区画1つだけの高さ（隣の区画は変わらない）。
 * 区画がいくつかの形をまとめたものなら、その形ごとに覚える（あとで別々に分かれても高さが残る）。
 * その区画の中に前から覚えていた高さがあれば置き換え、空なら消す（既定に戻る）
 */
export function noteRegionHeight(
  heights: CeilingRegionHeight[],
  region: CeilingRegion,
  drop: number | null,
): CeilingRegionHeight[] {
  const rest = heights.filter(
    (row) => !region.parts.some((part) => inside(part, row.at)),
  );
  if (drop === null) return rest;
  return [
    ...rest,
    ...region.parts.map((part) => ({
      at: labelPoint([part], polygonCenter(part)),
      drop: round2(drop),
    })),
  ];
}

/** 梁型（壁付き・天井付）が天井から取っている梁底の帯（見えている所だけ） */
interface BeamBand {
  element: CeilingElement;
  index: number;
  /** 沿う辺からの離れの範囲 */
  from: number;
  to: number;
  /** 見えている線（区画を切る線）と、その沿う辺の向きの範囲 */
  lines: { line: CeilingSegment; along: CeilingRange }[];
  /** 自由線の梁：帯の四角形（経路の一区間ごと）。これがあれば index は -1 */
  polys?: CeilingPoint[][];
}

/**
 * 梁型の梁底の帯。天井は梁型で分かれるので、区画もここで切る。
 * 線は下がり天井などで止まった所まで（見えていない所は切らない）
 */
function beamBands(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): BeamBand[] {
  const points = solved.points;
  const lines = ceilingLines(elements, solved, roomCeilingHeight);
  return elements.flatMap((element) => {
    if (element.kind !== "wallBeam" && element.kind !== "ceilingBeam")
      return [];
    const index = solved.edges.findIndex((row) => row.id === element.edgeId);
    const isFree = element.free !== null && element.free !== undefined;
    if (!isFree && index < 0) return [];
    const [from, to] = barrierSpan(element);
    if (to - from < 1e-6) return [];
    const own = lines
      .filter((line) => line.elementId === element.id)
      .map((line) => {
        const [start, end] =
          index < 0
            ? [0, 0]
            : [
                alongWall(points, index, line.a),
                alongWall(points, index, line.b),
              ].sort((left, right) => left - right);
        return { line, along: { from: start, to: end } };
      });
    if (own.length === 0) return [];
    // 自由線の梁は、帯を経路ごとの四角形で持つ（中に入る所はその四角形）
    if (isFree) {
      return [
        {
          element,
          index,
          from,
          to,
          lines: own,
          polys: freeBeamPolys(element, solved, elements),
        },
      ];
    }
    return [{ element, index, from, to, lines: own }];
  });
}

/** その点が梁底の帯の中（見えている所）か */
function insideBand(
  points: CeilingPoint[],
  band: BeamBand,
  target: CeilingPoint,
): boolean {
  // 自由線の梁は、経路ごとの四角形のどれかに入っているか
  if (band.polys !== undefined)
    return band.polys.some((poly) => inside(poly, target));
  const from = points[band.index];
  const normal = inwardNormal(points, band.index);
  const distance =
    (target.x - from.x) * normal.x + (target.y - from.y) * normal.y;
  if (distance <= band.from + 1e-6 || distance >= band.to - 1e-6) return false;
  const along = alongWall(points, band.index, target);
  return band.lines.some(
    (row) => along > row.along.from - 1e-6 && along < row.along.to + 1e-6,
  );
}

/** その点が多角形のどの辺のどこに乗っているか（乗っていなければnull） */
function boundaryAt(
  poly: CeilingPoint[],
  target: CeilingPoint,
): { edge: number; rate: number } | null {
  let best: { edge: number; rate: number } | null = null;
  let bestGap = 1e-6;
  poly.forEach((point, no) => {
    const next = poly[(no + 1) % poly.length];
    const span = { x: next.x - point.x, y: next.y - point.y };
    const size = span.x * span.x + span.y * span.y;
    if (size < 1e-18) return;
    const rate = Math.max(
      0,
      Math.min(
        1,
        ((target.x - point.x) * span.x + (target.y - point.y) * span.y) / size,
      ),
    );
    const near = { x: point.x + span.x * rate, y: point.y + span.y * rate };
    const gap = Math.hypot(target.x - near.x, target.y - near.y);
    if (gap <= bestGap) {
      bestGap = gap;
      best = { edge: no, rate };
    }
  });
  return best;
}

/**
 * 多角形をその線で切る。
 * 線がその多角形を横切っているところ（中を通るひと続き）だけで切るので、
 * L型・凹型でも、線が届いていないところはそのまま残る。
 */
function cutPolygon(
  poly: CeilingPoint[],
  line: CeilingSegment,
): CeilingPoint[][] {
  const span = { x: line.b.x - line.a.x, y: line.b.y - line.a.y };
  const size = Math.hypot(span.x, span.y);
  if (size < 1e-9) return [poly];
  const dir = { x: span.x / size, y: span.y / size };

  // 線の上で、外周と交わるところを並べる
  const hits: number[] = [0, size];
  poly.forEach((point, no) => {
    const next = poly[(no + 1) % poly.length];
    const edge = { x: next.x - point.x, y: next.y - point.y };
    const denom = cross(dir, edge);
    const gap = { x: point.x - line.a.x, y: point.y - line.a.y };
    if (Math.abs(denom) < 1e-9) return;
    const rate = cross(gap, dir) / denom;
    if (rate < -1e-9 || rate > 1 + 1e-9) return;
    const t = cross(gap, edge) / denom;
    if (t < -1e-6 || t > size + 1e-6) return;
    if (!hits.some((value) => Math.abs(value - t) < 1e-6)) hits.push(t);
  });
  hits.sort((left, right) => left - right);

  const at = (t: number): CeilingPoint => ({
    x: line.a.x + dir.x * t,
    y: line.a.y + dir.y * t,
  });

  // 中を通っているひと続きを探して、そこで切る
  for (let no = 0; no + 1 < hits.length; no += 1) {
    const [start, end] = [hits[no], hits[no + 1]];
    if (end - start < 1e-6) continue;
    if (!inside(poly, at((start + end) / 2))) continue;
    const halves = splitAtChord(poly, at(start), at(end));
    if (halves === null) continue;
    return halves.flatMap((half) => cutPolygon(half, line));
  }
  return [poly];
}

/** 両端が外周に乗っている線で多角形を2つに分ける */
function splitAtChord(
  poly: CeilingPoint[],
  head: CeilingPoint,
  tail: CeilingPoint,
): [CeilingPoint[], CeilingPoint[]] | null {
  const from = boundaryAt(poly, head);
  const to = boundaryAt(poly, tail);
  if (from === null || to === null || from.edge === to.edge) return null;

  const at = (place: { edge: number; rate: number }): CeilingPoint => {
    const point = poly[place.edge];
    const next = poly[(place.edge + 1) % poly.length];
    return {
      x: point.x + (next.x - point.x) * place.rate,
      y: point.y + (next.y - point.y) * place.rate,
    };
  };
  const start = at(from);
  const end = at(to);

  // 外周を「線の入口→出口」でたどって2つの輪にする
  const walk = (
    headEdge: number,
    tailEdge: number,
    headPoint: CeilingPoint,
    tailPoint: CeilingPoint,
  ): CeilingPoint[] => {
    const ring: CeilingPoint[] = [headPoint];
    let edge = headEdge;
    while (edge !== tailEdge) {
      edge = (edge + 1) % poly.length;
      ring.push(poly[edge]);
    }
    ring.push(tailPoint);
    return ring;
  };

  const halves: [CeilingPoint[], CeilingPoint[]] = [
    walk(from.edge, to.edge, start, end),
    walk(to.edge, from.edge, end, start),
  ];
  if (polygonArea(halves[0]) < 1e-6 || polygonArea(halves[1]) < 1e-6)
    return null;
  return halves;
}

function polygonArea(poly: CeilingPoint[]): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  poly.forEach((point, no) => {
    const next = poly[(no + 1) % poly.length];
    sum += point.x * next.y - next.x * point.y;
  });
  return Math.abs(sum) / 2;
}

function polygonIntersectionArea(
  subject: CeilingPoint[],
  clip: CeilingPoint[],
): number {
  if (subject.length < 3 || clip.length < 3) return 0;
  const clipOrientation =
    clip.reduce((sum, point, index) => {
      const next = clip[(index + 1) % clip.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0) >= 0
      ? 1
      : -1;
  let output = subject;

  const intersection = (
    start: CeilingPoint,
    end: CeilingPoint,
    clipStart: CeilingPoint,
    clipEnd: CeilingPoint,
  ): CeilingPoint => {
    const direction = { x: end.x - start.x, y: end.y - start.y };
    const clipDirection = {
      x: clipEnd.x - clipStart.x,
      y: clipEnd.y - clipStart.y,
    };
    const denominator =
      direction.x * clipDirection.y - direction.y * clipDirection.x;
    if (Math.abs(denominator) < 1e-12) return end;
    const gap = { x: clipStart.x - start.x, y: clipStart.y - start.y };
    const rate =
      (gap.x * clipDirection.y - gap.y * clipDirection.x) / denominator;
    return {
      x: start.x + direction.x * rate,
      y: start.y + direction.y * rate,
    };
  };

  for (let index = 0; index < clip.length; index += 1) {
    const clipStart = clip[index];
    const clipEnd = clip[(index + 1) % clip.length];
    const clipEdge = {
      x: clipEnd.x - clipStart.x,
      y: clipEnd.y - clipStart.y,
    };
    const isInside = (point: CeilingPoint): boolean => {
      const offset = {
        x: point.x - clipStart.x,
        y: point.y - clipStart.y,
      };
      return (
        (clipEdge.x * offset.y - clipEdge.y * offset.x) * clipOrientation >=
        -1e-9
      );
    };
    const input = output;
    output = [];
    if (input.length === 0) return 0;
    let start = input[input.length - 1];
    for (const end of input) {
      const startInside = isInside(start);
      const endInside = isInside(end);
      if (endInside) {
        if (!startInside)
          output.push(intersection(start, end, clipStart, clipEnd));
        output.push(end);
      } else if (startInside) {
        output.push(intersection(start, end, clipStart, clipEnd));
      }
      start = end;
    }
  }
  return polygonArea(output);
}

function polygonCenter(poly: CeilingPoint[]): CeilingPoint {
  let sum = 0;
  let x = 0;
  let y = 0;
  poly.forEach((point, no) => {
    const next = poly[(no + 1) % poly.length];
    const step = point.x * next.y - next.x * point.y;
    sum += step;
    x += (point.x + next.x) * step;
    y += (point.y + next.y) * step;
  });
  if (Math.abs(sum) < 1e-9) {
    const first = poly[0] ?? { x: 0, y: 0 };
    return { x: first.x, y: first.y };
  }
  return { x: x / (3 * sum), y: y / (3 * sum) };
}

/**
 * 形の中にある代表点（凹んだ形では重心が形の外に出るので、
 * そのときは角と両隣の真ん中へ寄った内側の点を使う）
 */
function insidePolyPoint(
  poly: CeilingPoint[],
  center: CeilingPoint,
): CeilingPoint {
  if (inside(poly, center)) return center;
  for (let no = 0; no < poly.length; no += 1) {
    const point = poly[no];
    const prev = poly[(no + poly.length - 1) % poly.length];
    const next = poly[(no + 1) % poly.length];
    const probe = {
      x: point.x + ((prev.x + next.x) / 2 - point.x) * 0.5,
      y: point.y + ((prev.y + next.y) / 2 - point.y) * 0.5,
    };
    if (inside(poly, probe)) return probe;
  }
  return center;
}

/** 梁型が天井から取る場所（梁底）。天井面積・区画の面積からはこの分を引く */
export interface CeilingBeamFootprint {
  /** その梁底の真ん中（どの区画に入るかを見る） */
  center: CeilingPoint;
  /** 長さ×Ｗ幅 */
  area: number;
  /** 梁底の形 */
  poly?: CeilingPoint[];
  /** 梁底の元の行 */
  elementId?: string;
}

/** 壁付き梁型・天井付梁型が天井から取る場所（長さ×Ｗ幅）とその中央 */
export function beamFootprints(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): CeilingBeamFootprint[] {
  const points = solved.points;
  if (points.length < 3) return [];
  const lines = ceilingLines(elements, solved, roomCeilingHeight);

  return elements.flatMap((element) => {
    if (element.kind !== "wallBeam" && element.kind !== "ceilingBeam")
      return [];
    const width = element.width ?? 0;
    if (width <= 0) return [];
    const index = solved.edges.findIndex((row) => row.id === element.edgeId);
    const isFree = element.free !== null && element.free !== undefined;
    if (!isFree && index < 0) return [];
    // 自由線の梁は、帯の四角形ごとの真ん中と面積（一区間ごと）
    if (isFree) {
      return freeBeamPolys(element, solved, elements).map((poly) => ({
        center: polygonCenter(poly),
        area: round2(Math.abs(polygonArea(poly))),
        poly,
        elementId: element.id,
      }));
    }
    const pieces = lines.filter(
      (row) => row.elementId === element.id && row.no === 0,
    );
    const normal = inwardNormal(points, index);
    // 壁付き梁型は壁と線の間、天井付梁型は2本の線の間が梁底
    const step = element.kind === "wallBeam" ? -width / 2 : width / 2;
    const footprintStep = element.kind === "wallBeam" ? -width : width;
    return pieces.map((line) => {
      const offset = {
        x: normal.x * footprintStep,
        y: normal.y * footprintStep,
      };
      return {
        center: {
          x: (line.a.x + line.b.x) / 2 + normal.x * step,
          y: (line.a.y + line.b.y) / 2 + normal.y * step,
        },
        area: round2(line.length * width),
        poly: [
          line.a,
          line.b,
          { x: line.b.x + offset.x, y: line.b.y + offset.y },
          { x: line.a.x + offset.x, y: line.a.y + offset.y },
        ],
        elementId: element.id,
      };
    });
  });
}

/** 梁型が天井から取る梁底の合計（長さ×Ｗ幅）。天井面積はこの分を引く */
export function beamFootprintArea(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): number {
  return round2(
    beamFootprints(elements, solved, roomCeilingHeight).reduce(
      (sum, beam) => sum + beam.area,
      0,
    ),
  );
}

/**
 * 天井を、下がり天井の線と梁型の梁底で区切った区画に分けて番号（C1・C2…）を振る。
 * 梁型で分断された天井は別々の区画（梁底そのものは天井ではないので区画にしない）。
 * 天井高さが同じで隣り合う区画（コ型・L型の下がり天井）は1つにまとめ、番号も1つ。
 * 番号は区画の中（一番ふところの広いところ）に出す。並びは左上から。
 * 下がり天井の無い区画の高さは heights（区画の中の点で覚えた天井高さ）から取る
 */
export function ceilingRegions(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  /** 同じ高さなら離れていても1つの区画にまとめるか（既定は隣り合う所だけまとめる） */
  mergeSameHeight = false,
  /** まとめずに、線で区切られた範囲すべてに番号を出すか（拡大して高さを入れるとき） */
  splitAll = false,
  heights: CeilingRegionHeight[] = [],
): CeilingRegion[] {
  return regionPieces(
    elements,
    solved,
    roomCeilingHeight,
    mergeSameHeight,
    splitAll,
    heights,
  )
    .filter((row) => !row.beam)
    .map(({ beam: _beam, ...row }, no) => ({ code: `C${no + 1}`, ...row }));
}

/**
 * 区画と梁底（beam）をまとめて出す。梁底の高さは梁底の高さ（部屋の天井高さ－梁の深さ）。
 * 下がり天井と梁底の境目の段差を見るときに使う
 */
function regionPieces(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  mergeSameHeight: boolean,
  splitAll: boolean,
  heights: CeilingRegionHeight[],
): (Omit<CeilingRegion, "code"> & { beam: boolean })[] {
  const points = solved.points;
  if (points.length < 3) return [];

  const dropOf = new Map(
    elements.map((element) => [
      element.id,
      elementDrop(element, roomCeilingHeight) ?? 0,
    ]),
  );
  // 区画を切るのは下がり天井の線だけ。梁型の線で切れて短くなっていても、
  // 天井の高さが変わる境目は壁から壁までなので、切るときは壁までの線を使う。
  // （範囲が入っていてもここでは壁から壁までで切り、範囲はあとで両端の壁直角の線で区切る。
  // 自由線は引いた線そのもので切る）
  // 低い線から先に区切る（低い線で止まっている線も、その区画は区切れる）
  const lines = elements
    .filter((element) => element.kind === "dropCeiling")
    .flatMap((element) => {
      const ends = freeEnds(element, solved, elements);
      const line =
        ends !== null
          ? null
          : wallToWallLine(
              points,
              solved.edges.findIndex((row) => row.id === element.edgeId),
              element.offset ?? 0,
            );
      const segments =
        ends !== null
          ? pathInside(points, freePath(element, solved, elements) ?? [])
          : line === null
            ? []
            : [[line.a, line.b]];
      return segments.map((path) => ({ element, path }));
    })
    .sort(
      (left, right) =>
        (dropOf.get(right.element.id) ?? 0) -
        (dropOf.get(left.element.id) ?? 0),
    );

  let polygons: CeilingPoint[][] = [points];
  lines.forEach((row) => {
    // 折れ線は外周から外周への経路で区切る。直線のときは従来の切り方のまま
    polygons = polygons.flatMap((poly) =>
      row.path.length <= 2
        ? cutPolygon(poly, {
            a: row.path[0],
            b: row.path[row.path.length - 1],
            length: 0,
          })
        : splitPieceByPath(poly, row.path),
    );
    // 範囲で分けた下がり天井は、下がる側を範囲の端（壁に直角の線）でも区切る。
    // 範囲の外は下がっていないので、隣の同じ高さの区画とまとまる
    const range = row.element.range ?? null;
    if (range === null) return;
    const index = solved.edges.findIndex(
      (each) => each.id === row.element.edgeId,
    );
    const cuts = [range.from, range.to]
      .map((along) => acrossWallLine(points, index, along))
      .filter((line): line is CeilingSegment => line !== null);
    polygons = polygons.flatMap((poly) =>
      loweredSide(
        solved,
        row.element,
        insidePolyPoint(poly, polygonCenter(poly)),
        elements,
      )
        ? cuts.reduce<CeilingPoint[][]>(
            (rows, cut) => rows.flatMap((each) => cutPolygon(each, cut)),
            [poly],
          )
        : [poly],
    );
  });

  // 梁型の梁底で天井は分かれるので、見えている梁の線でも区切る（梁底の帯は天井ではない）
  const bands = beamBands(elements, solved, roomCeilingHeight);
  bands.forEach((band) => {
    band.lines.forEach((row) => {
      polygons = polygons.flatMap((poly) => cutPolygon(poly, row.line));
    });
  });

  // 梁型（壁付き・天井付）が取る梁底が区画の中に残っていれば、その区画の天井面積から引く
  const beams = beamFootprints(elements, solved, roomCeilingHeight);
  const elementById = new Map(elements.map((element) => [element.id, element]));

  const piecesWithoutArea = polygons.map((poly) => {
    const center = polygonCenter(poly);
    const found = dropAt(
      elements,
      solved,
      roomCeilingHeight,
      insidePolyPoint(poly, center),
    );
    // 梁底が天井を取るのは、梁底がその所の天井と同じか低いとき
    // （下がり天井より高い梁型は下がり天井の中では見えない）
    const band =
      bands.find((row) => {
        if (!insideBand(points, row, center)) return false;
        const depth = elementDrop(row.element, roomCeilingHeight);
        return depth === null || depth >= found.drop - 1e-6;
      }) ?? null;
    const footprint = beams
      .filter((row) => inside(poly, row.center))
      .reduce((sum, row) => sum + row.area, 0);
    // 梁底に丸ごと取られている形も梁底（天井は残らない）
    const beam = band !== null || polygonArea(poly) - footprint < 1e-6;
    // その区画のふちになっている下がり天井（下がっていない側でも高さを入れられるように）
    const boundaryIds = lines
      .filter((row) =>
        row.path.slice(0, -1).some((point, index) =>
          onBoundary(poly, {
            a: point,
            b: row.path[index + 1],
            length: 0,
          }),
        ),
      )
      .map((row) => row.element.id);
    // 区画の中の点で覚えた天井高さがあればそれが優先（下がり天井の行のＨは既定）
    const noted = beam
      ? null
      : (heights.find((row) => inside(poly, row.at)) ?? null);
    // 梁底の高さは梁の深さ（梁底と下がり天井の境目の段差に使う。Ｈが空なら未定）
    const beamDepth =
      band === null ? null : elementDrop(band.element, roomCeilingHeight);
    return {
      poly,
      center,
      footprint,
      drop: beam
        ? (beamDepth ?? found.drop)
        : noted === null
          ? found.drop
          : round2(noted.drop),
      waiting: beam
        ? band !== null && beamDepth === null
          ? band.element.id
          : ""
        : noted === null
          ? found.waiting
          : "",
      elementIds: beam ? [] : found.elementIds,
      boundaryIds,
      beam,
    };
  });
  const nonBeamPieces = piecesWithoutArea.filter((piece) => !piece.beam);
  const pieces = piecesWithoutArea.map((piece) => {
    if (piece.beam) return { ...piece, area: polygonArea(piece.poly) };
    const missedFootprint = beams.reduce((sum, footprint) => {
      if (
        footprint.poly === undefined ||
        inside(piece.poly, footprint.center) ||
        nonBeamPieces.some((other) => inside(other.poly, footprint.center))
      ) {
        return sum;
      }
      const element =
        footprint.elementId === undefined
          ? undefined
          : elementById.get(footprint.elementId);
      if (element === undefined) return sum;
      const depth = elementDrop(element, roomCeilingHeight);
      if (depth !== null && depth < piece.drop - 1e-6) return sum;
      return sum + polygonIntersectionArea(piece.poly, footprint.poly);
    }, 0);
    const area = Math.max(
      0,
      polygonArea(piece.poly) - piece.footprint - missedFootprint,
    );
    return {
      ...piece,
      area:
        area +
        (missedFootprint > 0
          ? Number.EPSILON * Math.max(1, Math.abs(area)) * 2
          : 0),
    };
  });

  // 天井高さが同じ区画をまとめる。
  // 「同じ高さをまとめる」を入れていないときは、隣り合っている所だけまとめる（離れた所は別番号）。
  // Ｈ高さがまだ空の下がり天井のところは、高さが決まるまで別の区画にしておく（線も残す）。
  // 梁底は天井の区画とはまとめない
  const merged = new Map<string, typeof pieces>();
  pieces.forEach((piece) => {
    const key = `${piece.beam ? "b" : ""}${
      piece.waiting === "" ? `d${round2(piece.drop)}` : `w${piece.waiting}`
    }`;
    merged.set(key, [...(merged.get(key) ?? []), piece]);
  });
  const groups = splitAll
    ? pieces.map((piece) => [piece])
    : [...merged.values()].flatMap((rows) =>
        mergeSameHeight ? [rows] : clusterPieces(rows),
      );

  return groups
    .map((rows) => {
      const widest = rows.reduce((best, row) =>
        row.area > best.area ? row : best,
      );
      const parts = rows.map((row) => row.poly);
      return {
        parts,
        center: labelPoint(parts, widest.center),
        centers: clusters(parts).map((group) =>
          labelPoint(
            group,
            polygonCenter(
              group.reduce((best, poly) =>
                polygonArea(poly) > polygonArea(best) ? poly : best,
              ),
            ),
          ),
        ),
        area: round2(rows.reduce((sum, row) => sum + row.area, 0)),
        drop: widest.drop,
        elementIds: widest.elementIds,
        boundaryIds: [...new Set(rows.flatMap((row) => row.boundaryIds))],
        height:
          roomCeilingHeight === null || widest.waiting !== ""
            ? null
            : round2(roomCeilingHeight - widest.drop),
        beam: widest.beam,
      };
    })
    .sort((left, right) =>
      Math.abs(left.center.y - right.center.y) > 1e-6
        ? left.center.y - right.center.y
        : left.center.x - right.center.x,
    );
}

/**
 * 壁・曲面壁・柱ごとの高さ（その辺が面する天井区画の高さで重み付けした実効値）。
 * 天井区画に面する部分は区画の高さ（高い区画も含む）、区画の外や高さ未定部分は部屋の天井高さで壁面積・柱面積を計算する。
 * 区画の境目で分かれる辺（下がり天井が壁に直角に付くとき）は長さの割合で合わせる。
 * 梁型の帯の中は取りつく天井高さからＨを引いた高さにする。
 */
export function wallEdgeHeights(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  heights: CeilingRegionHeight[] = [],
): Map<string, number> {
  const result = new Map<string, number>();
  const points = solved.points;
  if (
    roomCeilingHeight === null ||
    points.length < 3 ||
    elements.length === 0
  ) {
    return result;
  }
  const regions = ceilingRegions(
    elements,
    solved,
    roomCeilingHeight,
    false,
    false,
    heights,
  );
  // 壁に付く梁型がある壁は、壁面が梁底（取りつく天井高さ−Ｈ）までなのでその高さにする
  // （梁は壁から壁までなので辺全体に効く。複数あればいちばん低い梁底に合わせる）
  const bases = regionBaseHeights(elements, solved, roomCeilingHeight, heights);
  const bands = beamBands(elements, solved, roomCeilingHeight);
  const beamHeightByEdge = new Map<string, number>();
  for (const element of elements) {
    if (
      element.kind !== "wallBeam" ||
      element.edgeId === null ||
      (element.free ?? null) !== null
    )
      continue;
    const base = bases.get(element.id) ?? null;
    const drop = elementDrop(element, base);
    if (base === null || drop === null) continue;
    const under = round2(base - drop);
    const previous = beamHeightByEdge.get(element.edgeId);
    if (previous === undefined || under < previous) {
      beamHeightByEdge.set(element.edgeId, under);
    }
  }
  for (const [index, edge] of solved.edges.entries()) {
    // 壁・Ｒ壁・柱のほか、開口・Ｒ開口も「壁があったとしたらの高さ」を出す
    // （数量には使われず、寸法入力表の平均高さの表示にだけ使う）
    if (
      edge.kind !== "wall" &&
      edge.kind !== "curve" &&
      edge.kind !== "column" &&
      edge.kind !== "opening" &&
      edge.kind !== "curveOpening"
    )
      continue;
    const from = points[index];
    const to = points[(index + 1) % points.length];
    const span = { x: to.x - from.x, y: to.y - from.y };
    if (Math.hypot(span.x, span.y) < 1e-9) continue;
    const normal = inwardNormal(points, index);
    // 辺と区画の境目が交わる位置（0〜1）で区切り、区間ごとの高さを長さで重み付けする
    const cuts: number[] = [];
    for (const region of regions) {
      for (const part of region.parts) {
        for (let i = 0; i < part.length; i += 1) {
          const a = part[i];
          const b = part[(i + 1) % part.length];
          const leg = { x: b.x - a.x, y: b.y - a.y };
          const denom = cross(span, leg);
          if (Math.abs(denom) < 1e-9) continue;
          const gap = { x: a.x - from.x, y: a.y - from.y };
          const t = cross(gap, leg) / denom;
          const u = cross(gap, span) / denom;
          if (
            t > 1e-6 &&
            t < 1 - 1e-6 &&
            u >= -1e-9 &&
            u <= 1 + 1e-9 &&
            !cuts.some((value) => Math.abs(value - t) < 1e-6)
          ) {
            cuts.push(t);
          }
        }
      }
    }
    cuts.sort((left, right) => left - right);
    const bounds = [0, ...cuts, 1];
    let weighted = 0;
    for (let i = 0; i < bounds.length - 1; i += 1) {
      const rate = (bounds[i] + bounds[i + 1]) / 2;
      const probe = {
        x: from.x + span.x * rate + normal.x * 0.005,
        y: from.y + span.y * rate + normal.y * 0.005,
      };
      const region = regions.find((row) =>
        row.parts.some((part) => inside(part, probe)),
      );
      // 区画内はその高さ、取付辺の壁付き梁型は梁底、ほかの帯は取りつく天井高さ
      let effective: number;
      if (region !== undefined) {
        effective = region.height ?? roomCeilingHeight;
      } else {
        const band = bands.find((row) => insideBand(points, row, probe));
        if (band === undefined) {
          effective = roomCeilingHeight;
        } else {
          const base = bases.get(band.element.id) ?? roomCeilingHeight;
          effective =
            band.element.kind === "wallBeam" && band.index === index
              ? base - (elementDrop(band.element, base) ?? 0)
              : base;
        }
      }
      weighted += (bounds[i + 1] - bounds[i]) * effective;
    }
    // 壁付き梁型の梁底より上は壁面に入らないので、梁底の高さまで下げる
    const beamHeight = beamHeightByEdge.get(edge.id);
    if (beamHeight !== undefined && beamHeight < weighted) {
      weighted = beamHeight;
    }
    if (Math.abs(weighted - roomCeilingHeight) > 1e-6) {
      result.set(edge.id, round2(weighted));
    }
  }
  return result;
}

/** 天井の区画どうしの境目に引く線 */
export interface CeilingBoundary extends CeilingSegment {
  elementId: string;
  /** 高さが違う区画の境目（実線）か、まだ高さが決まっていない境目（点線）か */
  solid: boolean;
  /** 両側の区画番号 */
  codes: [string, string];
  /** 両側の天井高さの差（段差の高さ。分からないときは null） */
  step: number | null;
}

/**
 * 区画のふちから、天井を分けている境目の線を作る。
 * 高さが違う区画どうしの境目だけを引き（同じ高さの境目は引かない）、
 * 高さが違うところは実線、まだ高さが決まっていないところは点線にする。
 */
export function ceilingBoundaries(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  mergeSameHeight = false,
  heights: CeilingRegionHeight[] = [],
): CeilingBoundary[] {
  const points = solved.points;
  if (points.length < 3) return [];

  // 梁底も入れて見る（下がり天井とそれより高い梁底の境目も段差になる）
  const pieces = regionPieces(
    elements,
    solved,
    roomCeilingHeight,
    mergeSameHeight,
    false,
    heights,
  );
  let count = 0;
  const regions = pieces.map((row) => {
    if (!row.beam) count += 1;
    return { ...row, code: row.beam ? "" : `C${count}` };
  });
  // 区画は梁底の帯でも分かれているので、梁の線と交わるところでも区切る
  const beamLines = beamBands(elements, solved, roomCeilingHeight).flatMap(
    (band) => band.lines.map((row) => row.line),
  );
  const lines = elements
    .filter((element) => element.kind === "dropCeiling")
    .flatMap((element) =>
      dropCeilingSegments(solved, element, elements).map((line) => ({
        element,
        line,
      })),
    );

  const regionAt = (at: CeilingPoint): (typeof regions)[number] | null =>
    regions.find((region) => region.parts.some((part) => inside(part, at))) ??
    null;

  const step = 1e-3;

  return lines.flatMap(({ element, line }) => {
    const span = { x: line.b.x - line.a.x, y: line.b.y - line.a.y };
    const size = Math.hypot(span.x, span.y);
    if (size < 1e-9) return [];
    const dir = { x: span.x / size, y: span.y / size };
    const normal = { x: -dir.y, y: dir.x };

    // ほかの線や壁と交わるところで区切る
    const cuts = [0, size];
    const addCut = (t: number): void => {
      if (t < 1e-6 || t > size - 1e-6) return;
      if (!cuts.some((value) => Math.abs(value - t) < 1e-6)) cuts.push(t);
    };
    const crossAt = (from: CeilingPoint, to: CeilingPoint): void => {
      const edge = { x: to.x - from.x, y: to.y - from.y };
      const denom = cross(dir, edge);
      if (Math.abs(denom) < 1e-9) return;
      const gap = { x: from.x - line.a.x, y: from.y - line.a.y };
      const rate = cross(gap, dir) / denom;
      if (rate < -1e-9 || rate > 1 + 1e-9) return;
      addCut(cross(gap, edge) / denom);
    };
    points.forEach((point, no) =>
      crossAt(point, points[(no + 1) % points.length]),
    );
    lines.forEach((other) => {
      if (other.element.id === element.id) return;
      crossAt(other.line.a, other.line.b);
    });
    beamLines.forEach((other) => crossAt(other.a, other.b));
    cuts.sort((left, right) => left - right);

    const at = (t: number): CeilingPoint => ({
      x: line.a.x + dir.x * t,
      y: line.a.y + dir.y * t,
    });

    const found: CeilingBoundary[] = [];
    for (let no = 0; no + 1 < cuts.length; no += 1) {
      const [start, end] = [cuts[no], cuts[no + 1]];
      if (end - start < 1e-6) continue;
      const middle = at((start + end) / 2);
      const one = regionAt({
        x: middle.x + normal.x * step,
        y: middle.y + normal.y * step,
      });
      const other = regionAt({
        x: middle.x - normal.x * step,
        y: middle.y - normal.y * step,
      });
      if (one === null || other === null || one === other) continue;
      const stepHeight =
        one.height === null || other.height === null
          ? null
          : round2(Math.abs(one.height - other.height));
      found.push({
        a: at(start),
        b: at(end),
        length: round2(end - start),
        elementId: element.id,
        solid: stepHeight !== null && stepHeight > 1e-6,
        codes: [one.code, other.code],
        step: stepHeight,
      });
    }
    return found;
  });
}

/** つながっている区画どうしをまとめる（離れている所は別の区画） */
function clusterPieces<T extends { poly: CeilingPoint[] }>(rows: T[]): T[][] {
  const found = new Map<string, T[]>();
  clusters(rows.map((row) => row.poly)).forEach((group, no) =>
    group.forEach((poly) => {
      const owner = rows.find((row) => row.poly === poly);
      if (owner === undefined) return;
      found.set(`${no}`, [...(found.get(`${no}`) ?? []), owner]);
    }),
  );
  return [...found.values()];
}

/** つながっている形どうしをまとめる（離れている所は別のかたまり） */
function clusters(parts: CeilingPoint[][]): CeilingPoint[][][] {
  const group = parts.map((_, no) => no);
  const rootOf = (no: number): number =>
    group[no] === no ? no : (group[no] = rootOf(group[no]));
  parts.forEach((left, no) => {
    parts.forEach((right, other) => {
      if (other <= no) return;
      if (!touching(left, right)) return;
      group[rootOf(other)] = rootOf(no);
    });
  });
  const found = new Map<number, CeilingPoint[][]>();
  parts.forEach((poly, no) => {
    const key = rootOf(no);
    found.set(key, [...(found.get(key) ?? []), poly]);
  });
  return [...found.values()];
}

/** 番号を出す位置（区画の中で、まわりの線から一番離れているところ） */
function labelPoint(
  parts: CeilingPoint[][],
  fallback: CeilingPoint,
): CeilingPoint {
  const all = parts.flat();
  if (all.length === 0) return fallback;
  const left = Math.min(...all.map((point) => point.x));
  const right = Math.max(...all.map((point) => point.x));
  const top = Math.min(...all.map((point) => point.y));
  const bottom = Math.max(...all.map((point) => point.y));

  const inParts = (target: CeilingPoint): boolean =>
    parts.some((poly) => inside(poly, target));

  // まとめた区画の外まわりの線だけを見る（中で接している線は境目にしない）
  const edges: [CeilingPoint, CeilingPoint][] = [];
  parts.forEach((poly) => {
    poly.forEach((point, no) => {
      const next = poly[(no + 1) % poly.length];
      const span = { x: next.x - point.x, y: next.y - point.y };
      const size = Math.hypot(span.x, span.y);
      if (size < 1e-9) return;
      const middle = { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
      const step = Math.min(size, right - left, bottom - top) * 1e-3 + 1e-6;
      const off = { x: (-span.y / size) * step, y: (span.x / size) * step };
      const outer =
        inParts({ x: middle.x + off.x, y: middle.y + off.y }) &&
        inParts({ x: middle.x - off.x, y: middle.y - off.y });
      if (!outer) edges.push([point, next]);
    });
  });

  const reach = (target: CeilingPoint): number =>
    edges.reduce((best, [from, to]) => {
      const span = { x: to.x - from.x, y: to.y - from.y };
      const size = span.x * span.x + span.y * span.y;
      const rate =
        size === 0
          ? 0
          : Math.max(
              0,
              Math.min(
                1,
                ((target.x - from.x) * span.x + (target.y - from.y) * span.y) /
                  size,
              ),
            );
      const near = { x: from.x + span.x * rate, y: from.y + span.y * rate };
      return Math.min(best, Math.hypot(target.x - near.x, target.y - near.y));
    }, Infinity);

  const steps = 24;
  let best: CeilingPoint | null = null;
  let bestReach = -1;
  for (let ix = 1; ix < steps; ix += 1) {
    for (let iy = 1; iy < steps; iy += 1) {
      const target = {
        x: left + ((right - left) * ix) / steps,
        y: top + ((bottom - top) * iy) / steps,
      };
      if (!inParts(target)) continue;
      const here = reach(target);
      if (here > bestReach) {
        bestReach = here;
        best = target;
      }
    }
  }
  return best ?? fallback;
}

/** その点の下がり（下がり天井の下になっていれば、その中で一番大きい下がり） */
function dropAt(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  target: CeilingPoint,
): { drop: number; waiting: string; elementIds: string[] } {
  let drop = 0;
  // 高さがまだ入っていない下がり天井。高さが決まるまで、その内と外は別の区画にする
  const waiting: string[] = [];
  // その区画を下げている下がり天井（壁に近い順）
  const covering: { id: string; offset: number }[] = [];
  elements.forEach((element) => {
    if (element.kind !== "dropCeiling") return;
    // 下がり天井が下げているのは、その線より壁側（innerなら線の向こう側。自由線は①→②の左側）。範囲があればその中
    if (!loweredBy(solved, element, target, elements)) return;
    covering.push({ id: element.id, offset: element.offset ?? 0 });
    const here = elementDrop(element, roomCeilingHeight);
    // 高さがまだ入っていないときは、決まるまで内と外を別の区画にしておく。
    // 同じ高さ（下がり0）を入れたときは高さが決まったので、隣とひと続きになる。
    if (here === null) {
      waiting.push(element.id);
      return;
    }
    // 同じ所が重なっているときは後の行が優先（下がり0を入れた所は部屋と同じ高さに戻る）
    drop = here;
  });
  return {
    drop: round2(drop),
    waiting: waiting.sort().join(","),
    elementIds: covering
      .sort((left, right) => left.offset - right.offset)
      .map((row) => row.id),
  };
}

/** その線が区画のふち（外周の辺）になっているか */
function onBoundary(poly: CeilingPoint[], line: CeilingSegment): boolean {
  const span = { x: line.b.x - line.a.x, y: line.b.y - line.a.y };
  const size = Math.hypot(span.x, span.y);
  if (size < 1e-9) return false;
  const dir = { x: span.x / size, y: span.y / size };
  return poly.some((point, no) => {
    const next = poly[(no + 1) % poly.length];
    const edge = { x: next.x - point.x, y: next.y - point.y };
    const length = Math.hypot(edge.x, edge.y);
    if (length < 1e-6) return false;
    if (Math.abs(cross(dir, { x: edge.x / length, y: edge.y / length })) > 1e-9)
      return false;
    // 同じ向きで、線の上に乗っているか
    const gap = { x: point.x - line.a.x, y: point.y - line.a.y };
    if (Math.abs(cross(dir, gap)) > 1e-6) return false;
    const from = gap.x * dir.x + gap.y * dir.y;
    const to = from + (edge.x * dir.x + edge.y * dir.y);
    return Math.min(from, to) < size - 1e-6 && Math.max(from, to) > 1e-6;
  });
}

/** 2つの区画が辺で接しているか（同じ直線の上で重なっているか） */
function touching(left: CeilingPoint[], right: CeilingPoint[]): boolean {
  return left.some((point, no) => {
    const next = left[(no + 1) % left.length];
    const span = { x: next.x - point.x, y: next.y - point.y };
    const size = Math.hypot(span.x, span.y);
    if (size < 1e-9) return false;
    const dir = { x: span.x / size, y: span.y / size };
    return right.some((other, index) => {
      const after = right[(index + 1) % right.length];
      const gap = { x: after.x - other.x, y: after.y - other.y };
      const length = Math.hypot(gap.x, gap.y);
      if (length < 1e-9) return false;
      if (Math.abs(cross(dir, { x: gap.x / length, y: gap.y / length })) > 1e-9)
        return false;
      if (
        Math.abs(cross(dir, { x: other.x - point.x, y: other.y - point.y })) >
        1e-6
      )
        return false;
      const alongOf = (mark: CeilingPoint): number =>
        (mark.x - point.x) * dir.x + (mark.y - point.y) * dir.y;
      const from = Math.max(0, Math.min(alongOf(other), alongOf(after)));
      const to = Math.min(size, Math.max(alongOf(other), alongOf(after)));
      return to - from > 1e-6;
    });
  });
}

/** その点から向きへ進んで壁に当たるまでの距離 */
export function insideDistance(
  points: CeilingPoint[],
  from: CeilingPoint,
  dir: CeilingPoint,
): number {
  let best = Infinity;
  points.forEach((point, no) => {
    const next = points[(no + 1) % points.length];
    const span = { x: next.x - point.x, y: next.y - point.y };
    const denom = cross(dir, span);
    if (Math.abs(denom) < 1e-9) return;
    const gap = { x: point.x - from.x, y: point.y - from.y };
    const u = cross(gap, dir) / denom;
    if (u < -1e-9 || u > 1 + 1e-9) return;
    const t = cross(gap, span) / denom;
    if (t > 1e-6 && t < best) best = t;
  });
  return best === Infinity ? 0 : best;
}

export interface CeilingTotals {
  /** GL 壁付き梁型の長さ */
  wallBeamLength: number;
  /** GA 壁付き梁型の面積 */
  wallBeamArea: number;
  /** BL 天井付梁型の長さ */
  ceilingBeamLength: number;
  /** BA 天井付梁型の面積 */
  ceilingBeamArea: number;
  /** DWL 下がり壁の長さ */
  dropWallLength: number;
  /** DWA 下がり壁の面積 */
  dropWallArea: number;
  /** SL 下がり天井の段差長さ */
  dropCeilingLength: number;
  /** SA 下がり天井の範囲面積 */
  dropCeilingArea: number;
}

export interface CeilingQuantities {
  items: CeilingElementResult[];
  totals: CeilingTotals;
  /** 下がり天井の高さごとの長さ（下がり高さ→長さ） */
  dropCeilingByHeight: { drop: number; length: number }[];
}

let sequence = 0;

export function ceilingElementId(): string {
  sequence += 1;
  return `c${Date.now().toString(36)}${sequence.toString(36)}`;
}

export function ceilingElement(
  kind: CeilingElementKind,
  edgeId: string | null,
): CeilingElement {
  return {
    id: ceilingElementId(),
    kind,
    edgeId,
    length: null,
    width: kind === "dropCeiling" ? null : 0.3,
    offset: kind === "wallBeam" || kind === "dropWall" ? 0 : 1,
    ceilingHeight: null,
    height: null,
    area: null,
    note: "",
  };
}

/**
 * 梁型・下がり壁で分かれている下がり天井を、分かれた本ごとの別々の下がり天井にする。
 * 各行には元の入力（Ｈ・離れ・備考など）をそのまま引き継ぎ、線を出す範囲だけが入る
 * （面積の手入力は範囲ごとに違うので引き継がない）。分かれていなければ null
 */
export function splitDropCeiling(
  element: CeilingElement,
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): CeilingElement[] | null {
  if (element.kind !== "dropCeiling") return null;
  // 自由線は壁の範囲ではなく両端で決まるので、分ける対象にならない
  if ((element.free ?? null) !== null) return null;
  const index = solved.edges.findIndex((row) => row.id === element.edgeId);
  if (index < 0) return null;
  const pieces = ceilingLines(elements, solved, roomCeilingHeight).filter(
    (line) => line.elementId === element.id && line.no === 0,
  );
  if (pieces.length < 2) return null;
  return pieces
    .map((piece) => {
      const [from, to] = [
        alongWall(solved.points, index, piece.a),
        alongWall(solved.points, index, piece.b),
      ].sort((left, right) => left - right);
      return { from, to };
    })
    .sort((left, right) => left.from - right.from)
    .map((range) => ({
      ...element,
      id: ceilingElementId(),
      range,
      area: null,
    }));
}

function edgeLength(solved: SolvedShape, edgeId: string | null): number | null {
  if (edgeId === null) return null;
  return solved.edges.find((row) => row.id === edgeId)?.resolved ?? null;
}

/**
 * 天井伏図の数量。
 * 梁型面積は仕上げる面。壁付き梁型は「長さ×（梁幅＋梁せい）」（梁底＋見付1面）、
 * 天井付梁型は「長さ×（梁幅＋梁せい×2）」（梁底＋見付2面）。
 * 下がり壁は見付「長さ×下がり高さ」。
 */
export function ceilingQuantities(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  /** 下がり天井の無い区画に入れた天井高さ（区画の高さの差を見るときに使う） */
  heights: CeilingRegionHeight[] = [],
): CeilingQuantities {
  const totals: CeilingTotals = {
    wallBeamLength: 0,
    wallBeamArea: 0,
    ceilingBeamLength: 0,
    ceilingBeamArea: 0,
    dropWallLength: 0,
    dropWallArea: 0,
    dropCeilingLength: 0,
    dropCeilingArea: 0,
  };
  const byHeight = new Map<number, number>();

  // 下がり天井・天井付梁型は壁や、自分より低くなる線のところで止まる
  const lines = ceilingLines(elements, solved, roomCeilingHeight);
  const bases = regionBaseHeights(elements, solved, roomCeilingHeight, heights);
  // 下がり天井は、段差になっている所の長さと、その見付面積（長さ×段差）で数える
  const spans = dropCeilingSpans(elements, solved, roomCeilingHeight, heights);

  const items = elements.map((element) => {
    // 壁や自分より低い線で止めた（梁をまたいで分かれていれば合わせた）実際の長さ
    const pieces =
      element.kind === "dropCeiling" || element.kind === "ceilingBeam"
        ? lines.filter((line) => line.elementId === element.id && line.no === 0)
        : [];
    const crossing =
      pieces.length === 0
        ? null
        : round2(pieces.reduce((sum, line) => sum + line.length, 0));
    // 下がり天井は段差になっている所だけ数える（両側が同じ高さなら0）
    const length =
      element.kind === "dropCeiling" && crossing !== null
        ? (spans.get(element.id)?.length ?? 0)
        : (crossing ?? element.length ?? edgeLength(solved, element.edgeId));
    // 梁型・下がり壁はＨ（梁せい）をそのまま下がりに使い、壁の高さは取りつく天井から自動で決める
    const baseHeight = bases.get(element.id) ?? roomCeilingHeight;
    const drop = elementDrop(element, baseHeight);
    const width = element.width ?? 0;
    let area: number | null = null;

    if (length !== null) {
      switch (element.kind) {
        case "wallBeam":
          totals.wallBeamLength += length;
          // 梁底＋見付1面
          if (element.width !== null)
            area = round2(length * (width + (drop ?? 0)));
          totals.wallBeamArea += area ?? 0;
          break;
        case "ceilingBeam":
          totals.ceilingBeamLength += length;
          // 梁底＋見付2面
          if (element.width !== null)
            area = round2(length * (width + (drop ?? 0) * 2));
          totals.ceilingBeamArea += area ?? 0;
          break;
        case "dropWall":
          totals.dropWallLength += length;
          if (drop !== null) area = round2(length * drop);
          totals.dropWallArea += area ?? 0;
          break;
        case "dropCeiling": {
          totals.dropCeilingLength += length;
          const span = spans.get(element.id) ?? null;
          area = element.area ?? span?.area ?? null;
          totals.dropCeilingArea += area ?? 0;
          // 段差の高さごとの長さ（自分のＨが0でも、反対側との差で数える）
          span?.steps.forEach((value, step) => {
            byHeight.set(step, round2((byHeight.get(step) ?? 0) + value));
          });
          break;
        }
      }
    }

    return {
      element,
      length,
      drop,
      baseHeight,
      wallHeight:
        baseHeight === null || drop === null ? null : round2(baseHeight - drop),
      area,
    };
  });

  return {
    items,
    totals: {
      wallBeamLength: round2(totals.wallBeamLength),
      wallBeamArea: round2(totals.wallBeamArea),
      ceilingBeamLength: round2(totals.ceilingBeamLength),
      ceilingBeamArea: round2(totals.ceilingBeamArea),
      dropWallLength: round2(totals.dropWallLength),
      dropWallArea: round2(totals.dropWallArea),
      dropCeilingLength: round2(totals.dropCeilingLength),
      dropCeilingArea: round2(totals.dropCeilingArea),
    },
    dropCeilingByHeight: [...byHeight.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([drop, length]) => ({ drop, length })),
  };
}

export interface CeilingSymbol {
  symbol: string;
  label: string;
  value: number | null;
  /** 元になった線（数量根拠の追跡用） */
  elementId?: string;
}

const KIND_SYMBOL: Record<
  CeilingElementKind,
  { length: string; area: string }
> = {
  wallBeam: { length: "GL", area: "GA" },
  ceilingBeam: { length: "BL", area: "BA" },
  dropWall: { length: "DWL", area: "DWA" },
  dropCeiling: { length: "SL", area: "SA" },
};

const KIND_LABEL: Record<CeilingElementKind, string> = {
  wallBeam: "壁付き梁型",
  ceilingBeam: "天井付梁型",
  dropWall: "下り壁",
  dropCeiling: "下り天井",
};

/** 計算式で使う天井伏図の記号（合計と線ごと） */
export function ceilingSymbols(quantities: CeilingQuantities): CeilingSymbol[] {
  const { totals } = quantities;
  const symbols: CeilingSymbol[] = [
    { symbol: "GL", label: "壁付き梁型 長さ", value: totals.wallBeamLength },
    { symbol: "GA", label: "壁付き梁型 面積", value: totals.wallBeamArea },
    { symbol: "BL", label: "天井付梁型 長さ", value: totals.ceilingBeamLength },
    { symbol: "BA", label: "天井付梁型 面積", value: totals.ceilingBeamArea },
    { symbol: "DWL", label: "下り壁 長さ", value: totals.dropWallLength },
    { symbol: "DWA", label: "下り壁 面積", value: totals.dropWallArea },
    { symbol: "SL", label: "下り天井 長さ", value: totals.dropCeilingLength },
    {
      symbol: "SA",
      label: "下り天井 見付面積",
      value: totals.dropCeilingArea,
    },
  ];

  const index: Record<CeilingElementKind, number> = {
    wallBeam: 0,
    ceilingBeam: 0,
    dropWall: 0,
    dropCeiling: 0,
  };
  for (const item of quantities.items) {
    const kind = item.element.kind;
    index[kind] += 1;
    const no = index[kind];
    symbols.push({
      symbol: `${KIND_SYMBOL[kind].length}${no}`,
      label: `${KIND_LABEL[kind]}${no} 長さ`,
      value: item.length,
      elementId: item.element.id,
    });
    symbols.push({
      symbol: `${KIND_SYMBOL[kind].area}${no}`,
      label: `${KIND_LABEL[kind]}${no} ${kind === "dropCeiling" ? "見付面積" : "面積"}`,
      value: item.area,
      elementId: item.element.id,
    });
  }

  for (const [no, row] of quantities.dropCeilingByHeight.entries()) {
    symbols.push({
      symbol: `SLH${no + 1}`,
      label: `下り天井 段差${row.drop.toFixed(2)} 長さ`,
      value: row.length,
    });
  }

  return symbols;
}

/**
 * 下がり天井の線を、壁から壁まで引き切ったもの（区画を切っている線そのもの）。
 * 大きく開いて高さを入れるときは、途中で止めずにこの線を出す。
 */
export function ceilingCutLines(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): CeilingLine[] {
  const points = solved.points;
  if (points.length < 3) return [];
  return elements.flatMap((element) => {
    if (element.kind !== "dropCeiling") return [];
    return dropCeilingSegments(solved, element, elements).flatMap((line) =>
      cutByBeams(line, element, elements, solved, roomCeilingHeight).map(
        (piece) => ({
          ...piece,
          elementId: element.id,
          kind: element.kind,
          no: 0,
          distance: 0,
          same: elementDrop(element, roomCeilingHeight) === 0,
        }),
      ),
    );
  });
}

/** 2つの線分が重なっている長さ（同じ向きに並んでいるとき） */
function overlapLength(base: CeilingSegment, other: CeilingSegment): number {
  const span = { x: base.b.x - base.a.x, y: base.b.y - base.a.y };
  const size = Math.hypot(span.x, span.y);
  if (size < 1e-9) return 0;
  const dir = { x: span.x / size, y: span.y / size };
  const gapA = { x: other.a.x - base.a.x, y: other.a.y - base.a.y };
  const gapB = { x: other.b.x - base.a.x, y: other.b.y - base.a.y };
  if (Math.abs(cross(dir, gapA)) > 1e-6 || Math.abs(cross(dir, gapB)) > 1e-6)
    return 0;
  const from = gapA.x * dir.x + gapA.y * dir.y;
  const to = gapB.x * dir.x + gapB.y * dir.y;
  const low = Math.max(0, Math.min(from, to));
  const high = Math.min(size, Math.max(from, to));
  return Math.max(0, high - low);
}

/** 下がり天井の、実際に段差になっている所の数量 */
export interface CeilingSpan {
  /** 段差になっている長さ */
  length: number;
  /** 段差の見付面積（長さ×段差の高さ） */
  area: number;
  /** 段差の高さごとの長さ */
  steps: Map<number, number>;
}

/**
 * 下がり天井の、実際に段差になっている長さ。
 * 図に出る線（区画のふちのうち、両側の高さが違う所）の長さで、
 * 突き当たる壁・自分より低い線・梁型で止まった分だけ数える。
 */
export function dropCeilingSpans(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
  heights: CeilingRegionHeight[] = [],
): Map<string, CeilingSpan> {
  // 梁型・下がり壁のところでは止める（梁底の分は抜き、またいでいれば両側を数える）が、
  // ほかの下がり天井では切らない。自分より低い線で切られた先にも、高さが違う所（段差）は残るため
  const drawn = elements
    .filter((element) => element.kind === "dropCeiling")
    .flatMap((element) =>
      dropCeilingSegments(solved, element, elements).flatMap((line) =>
        cutByBeams(line, element, elements, solved, roomCeilingHeight).map(
          (piece) => ({
            elementId: element.id,
            ...piece,
          }),
        ),
      ),
    );

  const spans = new Map<string, CeilingSpan>();
  ceilingBoundaries(
    elements,
    solved,
    roomCeilingHeight,
    false,
    heights,
  ).forEach((edge) => {
    const length = drawn
      .filter((line) => line.elementId === edge.elementId)
      .reduce((sum, line) => sum + overlapLength(line, edge), 0);
    if (length < 1e-6) return;
    const span = spans.get(edge.elementId) ?? {
      length: 0,
      area: 0,
      steps: new Map<number, number>(),
    };
    span.length = round2(span.length + length);
    // 見付面積は、その所の段差の高さ（両側の天井高さの差）で数える
    const step = edge.step ?? 0;
    span.area = round2(span.area + length * step);
    if (step > 1e-6)
      span.steps.set(step, round2((span.steps.get(step) ?? 0) + length));
    spans.set(edge.elementId, span);
  });
  return spans;
}

/** 下がり天井が下げている天井の面積（線で区切られた範囲から自動で出す） */
export function dropCeilingAreas(
  elements: CeilingElement[],
  solved: SolvedShape,
  roomCeilingHeight: number | null,
): Map<string, number> {
  const areas = new Map<string, number>();
  ceilingRegions(elements, solved, roomCeilingHeight, false, true).forEach(
    (region) => {
      if (region.drop <= 1e-6) return;
      // その範囲の高さを決めている下がり天井（重なっているときは後の行）
      const owner = elements
        .filter(
          (element) =>
            region.elementIds.includes(element.id) &&
            (elementDrop(element, roomCeilingHeight) ?? 0) > 1e-6,
        )
        .at(-1);
      if (owner === undefined) return;
      areas.set(owner.id, round2((areas.get(owner.id) ?? 0) + region.area));
    },
  );
  return areas;
}

/**
 * 部屋の形を反転（mirrorShape）したとき、天井伏図の線・区画高さ・C番号の位置も
 * 同じように裏返す。形は始点を通る軸で裏返るので、図の中の点は x（左右反転）か
 * y（上下反転）の符号が変わる。
 * 辺は反転後も同じIDだが進む向きが逆になるので、辺の上の位置（rate・範囲）は
 * 反対側から測り直す（rate→1−rate、範囲→壁の長さ−範囲）。
 */
export function mirrorCeiling(
  elements: CeilingElement[],
  codes: CeilingCodes,
  solved: SolvedShape,
  axis: "x" | "y",
): { ceiling: CeilingElement[]; codes: CeilingCodes } {
  const flip = (point: CeilingPoint): CeilingPoint =>
    axis === "x"
      ? { x: round2(-point.x), y: point.y }
      : { x: point.x, y: round2(-point.y) };
  const edgeLength = (edgeId: string | null): number | null =>
    solved.edges.find((row) => row.id === edgeId)?.resolved ?? null;
  const anchor = (a: CeilingAnchor): CeilingAnchor => ({
    ...a,
    rate: round2(1 - a.rate),
  });
  const ceiling = elements.map((element) => {
    const next = { ...element };
    if (next.range !== null && next.range !== undefined) {
      const length = edgeLength(next.edgeId);
      if (length !== null && length > 0) {
        next.range = {
          from: round2(length - next.range.to),
          to: round2(length - next.range.from),
        };
      }
    }
    if (next.free !== null && next.free !== undefined) {
      next.free = {
        a: anchor(next.free.a),
        b: anchor(next.free.b),
        ...(next.free.via !== undefined && next.free.via.length > 0
          ? { via: next.free.via.map(flip) }
          : {}),
      };
      // 自由線は「①→②の進行方向左側が下がる」。裏返ると左右が入れ替わるので
      // 下がる側の指定（inner）を反対にする
      next.inner = !(next.inner ?? false);
    }
    return next;
  });
  const moves: CeilingCodes["moves"] = {};
  Object.entries(codes.moves).forEach(([code, at]) => {
    moves[code] = flip(at);
  });
  const heights = codes.heights.map((row) => ({ ...row, at: flip(row.at) }));
  return { ceiling, codes: { moves, heights } };
}

/**
 * 図形の縮尺合わせ（scaleShape）と同じ倍率で、天井伏図の図の中の位置も
 * 伸び縮みさせる（貼った図面・なぞった線とずれないように）。
 * 辺の上の位置は割合（rate）で覚えるのでそのまま。梁の幅・離れ・天井高さなど
 * 実寸の入力値もそのまま（図形と同じく実寸は変えない）。
 */
export function scaleCeiling(
  elements: CeilingElement[],
  codes: CeilingCodes,
  factor: number,
): { ceiling: CeilingElement[]; codes: CeilingCodes } {
  const grow = (point: CeilingPoint): CeilingPoint => ({
    x: round2(point.x * factor),
    y: round2(point.y * factor),
  });
  const ceiling = elements.map((element) => {
    if (
      element.free === null ||
      element.free === undefined ||
      element.free.via === undefined ||
      element.free.via.length === 0
    )
      return element;
    return {
      ...element,
      free: { ...element.free, via: element.free.via.map(grow) },
    };
  });
  const moves: CeilingCodes["moves"] = {};
  Object.entries(codes.moves).forEach(([code, at]) => {
    moves[code] = grow(at);
  });
  const heights = codes.heights.map((row) => ({ ...row, at: grow(row.at) }));
  return { ceiling, codes: { moves, heights } };
}

export function shiftCeiling(
  elements: CeilingElement[],
  codes: CeilingCodes,
  dx: number,
  dy: number,
): { ceiling: CeilingElement[]; codes: CeilingCodes } {
  if (dx === 0 && dy === 0) return { ceiling: elements, codes };
  const shift = (point: CeilingPoint): CeilingPoint => ({
    x: round2(point.x + dx),
    y: round2(point.y + dy),
  });
  const ceiling = elements.map((element) => {
    const free = element.free;
    if (free?.via === undefined || free.via.length === 0) return element;
    return {
      ...element,
      free: { ...free, via: free.via.map(shift) },
    };
  });
  const moves: CeilingCodes["moves"] = {};
  Object.entries(codes.moves).forEach(([code, at]) => {
    moves[code] = shift(at);
  });
  const heights = codes.heights.map((row) => ({ ...row, at: shift(row.at) }));
  return { ceiling, codes: { ...codes, moves, heights } };
}
