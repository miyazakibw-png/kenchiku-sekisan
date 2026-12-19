import { describe, expect, it } from "vitest";
import {
  arcLength,
  closeShape,
  closeShapeAtEdge,
  columnNotches,
  cutCorner,
  deducts,
  edge,
  edgeTotals,
  floorArea,
  freeColumn,
  freeColumnTotals,
  growShape,
  lShape,
  mirrorShape,
  moveCorner,
  moveCorners,
  moveCornersInPlace,
  nextEdgeDirection,
  notchEdge,
  rectangleShape,
  roomQuantities,
  roomSymbols,
  rotateShape,
  scaleShape,
  setEdgeKinds,
  shapeExtents,
  solveShape,
  splitEdge,
  trimEdges,
  updateEdge,
  uShape,
  windingReversed,
  withFixedRoomSymbols,
} from "../../src/core/room/shape";

/** 2点間のベクトル・外積・長さ（辺の向きを比べる用） */
const sub = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: a.x - b.x,
  y: a.y - b.y,
});
const cross = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  a.x * b.y - a.y * b.x;
const len = (a: { x: number; y: number }) => Math.hypot(a.x, a.y);

/** 形の向きを見るために、左上を原点にそろえた頂点の並び */
function cornerSet(shape: ReturnType<typeof rectangleShape>): string[] {
  const points = solveShape(shape).points;
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  return points
    .map(
      (point) => `${(point.x - left).toFixed(2)},${(point.y - top).toFixed(2)}`,
    )
    .sort();
}

describe("部屋形状（単線図）", () => {
  it("左右反転・上下反転しても面積・壁長さは変わらず、形だけが裏返る", () => {
    const shape = lShape(6, 4, 2, 1.5);
    const solved = solveShape(shape);
    for (const axis of ["x", "y"] as const) {
      const flipped = mirrorShape(shape, axis);
      const after = solveShape(flipped);
      expect(after.error).toBeNull();
      expect(floorArea(after)).toBe(floorArea(solved));
      expect(roomQuantities(after, 2.5).wallLength).toBe(
        roomQuantities(solved, 2.5).wallLength,
      );
      // 頂点の並びは変わる（元と同じ形のままではない）
      expect(cornerSet(flipped)).not.toEqual(cornerSet(shape));
      // 2回反転すれば元の形に戻る
      expect(cornerSet(mirrorShape(flipped, axis))).toEqual(cornerSet(shape));
    }
  });

  it("長方形の床面積と壁長さを算出する", () => {
    const solved = solveShape(rectangleShape(3, 3));
    expect(floorArea(solved)).toBe(9);
    expect(roomQuantities(solved, 2.5).wallLength).toBe(12);
  });

  it("未入力の寸法は閉じた形になるように自動算出する", () => {
    const shape = {
      edges: [edge("E", 4.5), edge("S", 3), edge("W", null), edge("N", null)],
    };
    const solved = solveShape(shape);
    expect(solved.missing).toEqual([]);
    expect(solved.edges[2].resolved).toBe(4.5);
    expect(solved.edges[2].auto).toBe(true);
    expect(floorArea(solved)).toBe(13.5);
  });

  it("同じ方向に未入力が2辺あると寸法不足として印を返す", () => {
    const shape = {
      edges: [edge("E", null), edge("S", 3), edge("W", null), edge("N", 3)],
    };
    const solved = solveShape(shape);
    expect(solved.missing).toHaveLength(2);
    expect(solved.points).toEqual([]);
  });

  it("L型は欠き取り分を差し引いた床面積になる", () => {
    const solved = solveShape(lShape(5, 4, 2, 1));
    expect(floorArea(solved)).toBe(5 * 4 - 2 * 1);
  });

  it("コ型は凹み分を差し引いた床面積になる", () => {
    const solved = solveShape(uShape(6, 4, 2, 1, 1));
    expect(floorArea(solved)).toBe(6 * 4 - 2 * 1);
  });

  it("指定した角をL型に欠き取っても他の辺の寸法は残る", () => {
    const shape = rectangleShape(5, 4);
    const cut = cutCorner(shape, 2, 1, 2);
    expect(cut.error).toBeNull();
    expect(cut.shape.edges).toHaveLength(6);
    expect(cut.shape.edges[0].length).toBe(5);
    expect(floorArea(solveShape(cut.shape))).toBe(5 * 4 - 2 * 1);
  });

  it("角を続けて欠き取っても先の欠き取りは残る", () => {
    const first = cutCorner(rectangleShape(6, 4), 2, 1, 2);
    const second = cutCorner(first.shape, 0, 1, 1);
    expect(second.error).toBeNull();
    expect(second.shape.edges).toHaveLength(8);
    expect(floorArea(solveShape(second.shape))).toBe(6 * 4 - 2 * 1 - 1 * 1);
  });

  it("欠き取りが元の辺より長いときは辺の長さに合わせて欠き取る", () => {
    const shape = rectangleShape(5, 4);
    const cut = cutCorner(shape, 2, 9, 2);
    expect(cut.error).toBeNull();
    expect(cut.adjusted).toBe(true);
    expect(solveShape(cut.shape).error).toBeNull();
    expect(floorArea(solveShape(cut.shape))).toBeCloseTo(5 * 4 - 4 * 2, 1);
  });

  it("両隣の辺いっぱいに欠き取っても形がつぶれない", () => {
    const cut = cutCorner(rectangleShape(6, 4), 1, 10, 10);
    expect(cut.error).toBeNull();
    expect(cut.adjusted).toBe(true);
    const solved = solveShape(cut.shape);
    expect(solved.error).toBeNull();
    expect(floorArea(solved) ?? 0).toBeGreaterThan(0);
  });

  it("短い辺どうしの角でもL型に欠き取れる", () => {
    const shape = {
      edges: [
        edge("E", 1.1),
        edge("S", 1),
        edge("E", 1.7),
        edge("S", 3.8),
        edge("W", 2.8),
        edge("N", 4.8),
      ],
    };
    expect(solveShape(shape).error).toBeNull();
    const cut = cutCorner(shape, 1, 1, 1);
    expect(cut.error).toBeNull();
    expect(solveShape(cut.shape).error).toBeNull();
    expect(floorArea(solveShape(cut.shape))).toBeLessThan(
      floorArea(solveShape(shape)) ?? 0,
    );
  });

  it("斜め辺に接する角もL型に欠き取れる", () => {
    const moved = moveCorner(rectangleShape(6, 4), 1, -1, -1);
    expect(moved.error).toBeNull();
    const cut = cutCorner(moved.shape, 3, 1, 1);
    expect(cut.error).toBeNull();
    const solved = solveShape(cut.shape);
    expect(solved.error).toBeNull();
    expect(solved.points).toHaveLength(cut.shape.edges.length);
  });

  it("斜めどうしの角のL型は、つなぐ辺と平行な脚になる", () => {
    // 角1を動かすと、角1の両側の辺がどちらも斜めになる
    const moved = moveCorner(rectangleShape(6, 4), 1, -1, -1);
    expect(moved.error).toBeNull();
    const before = solveShape(moved.shape);
    expect(before.error).toBeNull();
    const cut = cutCorner(moved.shape, 1, 0.5, 0.5);
    expect(cut.error).toBeNull();
    const after = solveShape(cut.shape);
    expect(after.error).toBeNull();
    // 角1に入る辺・出る辺の向き（元の形）
    const inUnit = sub(before.points[1], before.points[0]);
    const outUnit = sub(before.points[2], before.points[1]);
    // 欠き取り後：角1の所は 折れ点(back) → 真ん中 → 折れ点(forward) の3点になる
    const back = after.points[1];
    const middle = after.points[2];
    const forward = after.points[3];
    // 真ん中の点は「つなぐ2辺と平行な平行四辺形」の頂点（座標の丸め分だけずれるので近いかを見る）
    const expectMiddle = sub(
      { x: back.x + forward.x, y: back.y + forward.y },
      before.points[1],
    );
    expect(len(sub(middle, expectMiddle))).toBeLessThan(0.02);
    // 2本の脚がそれぞれ元の出る辺・入る辺と平行（丸め誤差を含めてほぼ0）
    expect(cross(sub(middle, back), outUnit)).toBeCloseTo(0, 1);
    expect(cross(sub(forward, middle), inUnit)).toBeCloseTo(0, 1);
    // 脚の長さは欠き取り寸法のまま
    expect(len(sub(middle, back))).toBeCloseTo(0.5, 1);
    expect(len(sub(forward, middle))).toBeCloseTo(0.5, 1);
  });

  it("斜め辺を作ったあとでも角の欠き取りを何度でも続けられる", () => {
    const moved = moveCorner(rectangleShape(8, 6), 1, -1, -1);
    let shape = moved.shape;
    for (const corner of [3, 0, 4]) {
      const cut = cutCorner(shape, corner, 0.3, 0.3);
      expect(cut.error).toBeNull();
      shape = cut.shape;
      expect(solveShape(shape).error).toBeNull();
    }
  });

  it("閉じていない寸法を自動で合わせる", () => {
    const shape = {
      edges: [edge("E", 4), edge("S", 3), edge("W", 3.5), edge("N", 3)],
    };
    expect(solveShape(shape).error).toBe(
      "横方向の寸法が閉じていません（← 左へ 0.50 足りません）",
    );
    const closed = closeShape(shape);
    expect(closed.changed).toBe(true);
    expect(solveShape(closed.shape).error).toBeNull();
    expect(floorArea(solveShape(closed.shape))).toBe(12);
  });

  it("選んだ辺だけを直して形を閉じる", () => {
    const shape = {
      edges: [edge("E", 4), edge("S", 3), edge("W", 3.5), edge("N", 3)],
    };

    const fixed = closeShapeAtEdge(shape, shape.edges[0].id);
    expect(fixed.error).toBeNull();
    expect(fixed.length).toBe(3.5);
    expect(solveShape(fixed.shape).error).toBeNull();
    // 選んだ辺以外は変えない
    expect(fixed.shape.edges[2].length).toBe(3.5);

    const other = closeShapeAtEdge(shape, shape.edges[2].id);
    expect(other.length).toBe(4);

    // 別の向きに空欄（自動算出）があっても合わせられる
    const withBlank = {
      edges: [edge("E", 4), edge("S", 3), edge("W", 3.5), edge("N", null)],
    };
    const blankFixed = closeShapeAtEdge(withBlank, withBlank.edges[0].id);
    expect(blankFixed.error).toBeNull();
    expect(blankFixed.length).toBe(3.5);

    // 縦の辺は縦方向が合っているので変わらない
    const vertical = closeShapeAtEdge(shape, shape.edges[1].id);
    expect(vertical.error).toBeNull();
    expect(vertical.shape).toBe(shape);
  });

  it("斜め辺を選んでも、横・縦の値で形を閉じる", () => {
    // 左の縦の辺を伸ばしたあと、反対側の斜め辺で合わせる
    const shape = {
      edges: [
        edge("S", 4),
        edge("E", 6),
        edge("N", 5),
        { ...edge("D", null), dx: -6, dy: 0 },
      ],
    };
    const fixed = closeShapeAtEdge(shape, shape.edges[3].id);
    expect(fixed.error).toBeNull();
    const diagonal = fixed.shape.edges[3];
    expect(diagonal.dx).toBe(-6);
    expect(diagonal.dy).toBe(1);
    expect(solveShape(fixed.shape).error).toBeNull();

    // 縦の辺を選ぶと、横方向は別の辺で合わせられないので寸法だけ変わる
    const vertical = closeShapeAtEdge(shape, shape.edges[2].id);
    expect(vertical.error).toBeNull();
    expect(vertical.shape.edges[2].length).toBe(4);
  });

  it("閉じている形は自動補正しない", () => {
    const shape = rectangleShape(3, 3);
    expect(closeShape(shape).changed).toBe(false);
    expect(closeShape(shape).shape).toBe(shape);
  });

  it("斜め辺もコ型に凹ませられる", () => {
    const moved = moveCorner(rectangleShape(6, 4), 1, -1, -1);
    const index = moved.shape.edges.findIndex((row) => row.direction === "D");
    expect(index).toBeGreaterThanOrEqual(0);
    const notched = notchEdge(moved.shape, index, 0.5, 0.5);
    expect(notched.error).toBeNull();
    expect(solveShape(notched.shape).error).toBeNull();
    expect(notched.shape.edges.length).toBeGreaterThan(
      moved.shape.edges.length,
    );
  });

  it("斜め辺のコ型は辺と直角に部屋の内側へ凹む", () => {
    const moved = moveCorner(rectangleShape(6, 4), 1, -1, -1);
    const index = moved.shape.edges.findIndex((row) => row.direction === "D");
    const before = floorArea(solveShape(moved.shape)) ?? 0;
    const notched = notchEdge(moved.shape, index, 1, 0.5);
    expect(notched.error).toBeNull();
    const solved = solveShape(notched.shape);
    // 内側へ凹むので床面積が幅×深さぶん減る
    expect(floorArea(solved)).toBeCloseTo(before - 1 * 0.5, 2);
    // 凹みの両わきの壁は斜め辺と直角（内積が0）
    const points = solved.points;
    const vec = (i: number): { x: number; y: number } => ({
      x: points[(i + 1) % points.length].x - points[i].x,
      y: points[(i + 1) % points.length].y - points[i].y,
    });
    const diag = vec(index);
    for (const armIndex of [index + 1, index + 3]) {
      const arm = vec(armIndex);
      // 寸法はcm単位で丸めるので、内積は丸め誤差（数mmぶん）以内で0になる
      expect(Math.abs(diag.x * arm.x + diag.y * arm.y)).toBeLessThan(0.02);
    }
    // 凹みの奥の辺は斜め辺と平行（内積の大きさが辺同士の長さの積）
    const back = vec(index + 2);
    const diagLen = Math.hypot(diag.x, diag.y);
    const backLen = Math.hypot(back.x, back.y);
    expect(Math.abs(diag.x * back.x + diag.y * back.y)).toBeGreaterThan(
      diagLen * backLen - 0.05,
    );
  });

  it("斜め辺も途中で分けて角を足せる", () => {
    const moved = moveCorner(rectangleShape(6, 4), 1, -1, -1);
    const diagonal = moved.shape.edges.find((row) => row.direction === "D");
    expect(diagonal).toBeDefined();
    const split = splitEdge(moved.shape, diagonal!.id, 0.5);
    expect(split.edges).toHaveLength(moved.shape.edges.length + 1);
    expect(solveShape(split).error).toBeNull();
    expect(floorArea(solveShape(split))).toBeCloseTo(
      floorArea(solveShape(moved.shape)) ?? 0,
      1,
    );
  });

  it("指定した辺の途中をコ型に凹ませる", () => {
    const shape = rectangleShape(6, 4);
    const notched = notchEdge(shape, 2, 2, 1);
    expect(notched.error).toBeNull();
    expect(notched.shape.edges).toHaveLength(8);
    expect(floorArea(solveShape(notched.shape))).toBe(6 * 4 - 2 * 1);
  });

  it("凹み位置を指定できる", () => {
    const notched = notchEdge(rectangleShape(6, 4), 2, 2, 1, 1);
    expect(notched.shape.edges[2].length).toBe(1);
    expect(notched.shape.edges[6].length).toBe(3);
    expect(floorArea(solveShape(notched.shape))).toBe(6 * 4 - 2 * 1);
  });

  it("逆まわり（反転して作った形）でもコ型は部屋の内側へ凹む", () => {
    // 同じ長方形を逆向きにたどった形（一周する向きだけ逆）
    const reversed = {
      edges: [edge("S", 4), edge("E", 6), edge("N", 4), edge("W", 4)],
    };
    const before = floorArea(solveShape(reversed)) ?? 0;
    const notched = notchEdge(reversed, 0, 2, 0.5);
    expect(notched.error).toBeNull();
    // 内側へ凹むので床面積が幅×深さぶん減る（外へ膨らむと増える）
    expect(floorArea(solveShape(notched.shape))).toBeCloseTo(
      before - 2 * 0.5,
      2,
    );
  });

  it("逆まわりの斜め辺でもコ型は部屋の内側へ凹む", () => {
    const reversed = {
      edges: [
        { ...edge("D", null), dx: 0, dy: 4 },
        edge("E", 6),
        edge("N", 4),
        edge("W", 4),
      ],
    };
    const before = floorArea(solveShape(reversed)) ?? 0;
    const notched = notchEdge(reversed, 0, 1, 0.5);
    expect(notched.error).toBeNull();
    expect(floorArea(solveShape(notched.shape))).toBeCloseTo(
      before - 1 * 0.5,
      2,
    );
  });

  it("壁の辺に柱のコ型を入れても、凹みの前後の壁は壁のまま", () => {
    const notched = notchEdge(rectangleShape(6, 4), 2, 2, 1, undefined, "column");
    expect(notched.error).toBeNull();
    // 凹みの内側3辺だけ柱。前後の辺は元の壁の続き
    expect(notched.shape.edges.map((row) => row.kind)).toEqual([
      "wall",
      "wall",
      "wall",
      "column",
      "column",
      "column",
      "wall",
      "wall",
    ]);
  });

  it("斜めの壁の辺に柱のコ型を入れても、凹みの前後の壁は壁のまま", () => {
    const moved = moveCorner(rectangleShape(6, 4), 1, -1, -1);
    const index = moved.shape.edges.findIndex((row) => row.direction === "D");
    const notched = notchEdge(moved.shape, index, 1, 0.5, undefined, "column");
    expect(notched.error).toBeNull();
    const kinds = notched.shape.edges.map((row) => row.kind);
    expect(kinds[index]).toBe("wall");
    expect(kinds.slice(index + 1, index + 4)).toEqual([
      "column",
      "column",
      "column",
    ]);
    expect(kinds[index + 4]).toBe("wall");
    expect(solveShape(notched.shape).error).toBeNull();
  });

  it("壁の無い開口は壁長さに入れない", () => {
    const shape = rectangleShape(3, 3);
    const opened = updateEdge(shape, shape.edges[0].id, { kind: "opening" });
    const quantities = roomQuantities(solveShape(opened), 2.5);
    expect(quantities.wallLength).toBe(9);
    expect(quantities.wallArea).toBe(22.5);
  });

  it("柱は柱長さ・柱面積として分けて数える", () => {
    const shape = rectangleShape(3, 3);
    const withColumn = updateEdge(shape, shape.edges[1].id, { kind: "column" });
    const quantities = roomQuantities(solveShape(withColumn), 2.5);
    expect(quantities.wallLength).toBe(9);
    expect(quantities.columnLength).toBe(3);
    expect(quantities.columnArea).toBe(7.5);
    expect(quantities.baseboardLength).toBe(12);
  });

  it("記号表に合計と辺ごとの記号を作る", () => {
    const solved = solveShape(rectangleShape(3, 2));
    const symbols = roomSymbols(solved, 2.5);
    expect(symbols.find((row) => row.symbol === "FA")?.value).toBe(6);
    expect(symbols.find((row) => row.symbol === "HL")?.value).toBe(10);
    expect(symbols.find((row) => row.symbol === "WA")?.value).toBe(25);
    expect(symbols.find((row) => row.symbol === "WA1")?.value).toBe(7.5);
    expect(
      symbols.filter(
        (row) => row.symbol.startsWith("HL") && row.symbol !== "HL",
      ),
    ).toHaveLength(4);
  });

  it("天井高さが未入力なら面積の記号は空にする", () => {
    const symbols = roomSymbols(solveShape(rectangleShape(3, 2)), null);
    expect(symbols.find((row) => row.symbol === "WA")?.value).toBeNull();
    expect(symbols.find((row) => row.symbol === "FA")?.value).toBe(6);
  });

  it("辺を分割すると残りは自動算出になる", () => {
    const shape = rectangleShape(10, 3);
    const split = splitEdge(shape, shape.edges[0].id, 5.5);
    expect(split.edges).toHaveLength(5);
    expect(split.edges[0].length).toBe(5.5);
    expect(split.edges[1].length).toBe(4.5);
    expect(floorArea(solveShape(split))).toBe(30);
  });

  it("取り合いの欠除は0.5m2以下を差し引かない", () => {
    expect(deducts(0.49)).toBe(false);
    expect(deducts(0.5)).toBe(false);
    expect(deducts(0.51)).toBe(true);
    expect(deducts(0.4, 0.3)).toBe(true);
  });

  it("上段の建具は壁面積と巾木長さから差し引く（数の分だけ）", () => {
    const solved = solveShape(rectangleShape(4, 3));
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 2,
        area: 3.6,
        baseboardDeduction: 1.8,
        edgeId: null,
      },
    ];
    const plain = roomQuantities(solved, 2.5);
    const withFittings = roomQuantities(solved, 2.5, fittings);

    expect(plain.wallArea).toBe(35);
    expect(withFittings.wallArea).toBe(27.8);
    expect(withFittings.baseboardLength).toBe(10.4);
    expect(withFittings.fittingArea).toBe(7.2);
  });

  it("取り付く壁を指定した建具はその壁の記号からも差し引く", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape(shape);
    const fittings = [
      {
        symbol: "SD1",
        multiplier: 1,
        area: 1.89,
        baseboardDeduction: 0.9,
        edgeId: shape.edges[0].id,
      },
    ];
    const symbols = roomSymbols(solved, 2.5, fittings);
    expect(symbols.find((row) => row.symbol === "WA1")?.value).toBe(8.11);
    expect(symbols.find((row) => row.symbol === "HL1")?.value).toBe(3.1);
    expect(symbols.find((row) => row.symbol === "WA2")?.value).toBe(7.5);
    expect(symbols.find((row) => row.symbol === "DL")?.value).toBe(0.9);
  });

  it("寸法が閉じていない場合はエラーを返す", () => {
    const shape = {
      edges: [edge("E", 3), edge("S", 3), edge("W", 2), edge("N", 3)],
    };
    expect(solveShape(shape).error).toBe(
      "横方向の寸法が閉じていません（← 左へ 1.00 足りません）",
    );
  });

  it("縦の寸法が合っていれば閉じていないと言わない", () => {
    // 1.45+0.50+3.50+9.45 = 14.90（戻りが14.90なので閉じている）
    const shape = {
      edges: [
        edge("S", 14.9),
        edge("W", 1.9),
        edge("N", 1.45),
        edge("E", 0.3),
        edge("N", 0.5),
        edge("N", 3.5),
        edge("N", 9.45),
        edge("E", 1.6),
      ],
    };
    expect(solveShape(shape).error).toBeNull();
  });

  it("辺追加は閉じていない方向へ戻る向きを選ぶ", () => {
    // 縦は 14.90 下って 5.45 戻った状態。次の辺は「↑ 上」になる
    const shape = {
      edges: [
        edge("S", 14.9),
        edge("W", 1.9),
        edge("N", 1.45),
        edge("E", 0.3),
        edge("N", 0.5),
        edge("N", 3.5),
      ],
    };
    expect(nextEdgeDirection(shape)).toBe("N");
  });

  it("曲面壁は弦の長さと矢から弧長を出して壁長さに使う", () => {
    // 半円（弦4.00・矢2.00）の弧長は 2π ≒ 6.28
    expect(arcLength(4, 2)).toBe(6.28);
    // 矢が無ければ直線として弦の長さを使う
    expect(arcLength(4, 0)).toBe(4);
    // 内側へ凹む（マイナス）でも弧長は同じ
    expect(arcLength(4, -2)).toBe(6.28);

    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curve"), bulge: 0.5 },
        edge("N", 3),
      ],
    };
    const solved = solveShape(shape);
    expect(solved.edges[2].measured).toBe(4.16);
    // 壁長さは曲面壁の弧長で数える（4 + 3 + 4.16 + 3）
    expect(roomQuantities(solved, 2.5).wallLength).toBe(14.16);
  });

  it("曲面壁の分はRHL・RWAに分けて出し、HL・WAからは引く", () => {
    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curve"), bulge: 0.5 },
        edge("N", 3),
      ],
    };
    const solved = solveShape(shape);
    // 曲面の辺に建具（面積1.0・巾木減0.4）を置いた場合も曲面側で差し引く
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 1,
        area: 1,
        baseboardDeduction: 0.4,
        edgeId: solved.edges[2].id,
      },
    ];
    const quantities = roomQuantities(solved, 2.5, fittings);
    // 壁合計14.16のうち曲面分4.16。HLは直線の壁だけ（4+3+3=10）
    expect(quantities.wallLength).toBe(14.16);
    expect(quantities.baseboardLength).toBe(10);
    // RHLは弧長から曲面の建具巾木減を引く（4.16-0.4）
    expect(quantities.curveLength).toBe(3.76);
    // WAは直線の壁×天井高さ（10×2.5）、RWAは弧長×天井高さ－建具（4.16×2.5-1.0）
    expect(quantities.wallArea).toBe(25);
    expect(quantities.curveArea).toBe(9.4);

    const symbols = roomSymbols(solved, 2.5, fittings);
    expect(symbols.find((row) => row.symbol === "HL")?.value).toBe(10);
    expect(symbols.find((row) => row.symbol === "RHL")?.value).toBe(3.76);
    expect(symbols.find((row) => row.symbol === "WA")?.value).toBe(25);
    expect(symbols.find((row) => row.symbol === "RWA")?.value).toBe(9.4);
    // RHLはHLの直下、RWAはWAの直下に並ぶ
    const order = symbols.map((row) => row.symbol);
    expect(order.indexOf("RHL")).toBe(order.indexOf("HL") + 1);
    expect(order.indexOf("RWA")).toBe(order.indexOf("WA") + 1);
  });

  it("R壁の建具は曲面壁があるとRWA・RHLから引き、WA・HLは変えない", () => {
    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curve"), bulge: 0.5 },
        edge("N", 3),
      ],
    };
    const solved = solveShape(shape);
    const plain = roomQuantities(solved, 2.5);
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 2,
        area: 1,
        baseboardDeduction: 0.4,
        edgeId: null,
        curveWall: true,
      },
    ];
    const quantities = roomQuantities(solved, 2.5, fittings);
    const symbols = roomSymbols(solved, 2.5, fittings);

    expect(quantities.wallArea).toBe(plain.wallArea);
    expect(quantities.baseboardLength).toBe(plain.baseboardLength);
    expect(quantities.curveArea).toBe(plain.curveArea! - 2);
    expect(quantities.curveLength).toBe(3.36);
    expect(symbols.find((row) => row.symbol === "DA")?.value).toBe(2);
    expect(symbols.find((row) => row.symbol === "DL")?.value).toBe(0.8);
  });

  it("R壁を指定しない建具は曲面壁があってもWA・HLから引く", () => {
    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curve"), bulge: 0.5 },
        edge("N", 3),
      ],
    };
    const solved = solveShape(shape);
    const plain = roomQuantities(solved, 2.5);
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 2,
        area: 1,
        baseboardDeduction: 0.4,
        edgeId: null,
        curveWall: false,
      },
    ];
    const quantities = roomQuantities(solved, 2.5, fittings);

    expect(quantities.wallArea).toBe(plain.wallArea! - 2);
    expect(quantities.baseboardLength).toBe(plain.baseboardLength! - 0.8);
  });

  it("曲面壁がない部屋のR壁建具はWA・HLから引く", () => {
    const solved = solveShape(rectangleShape(4, 3));
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 2,
        area: 1,
        baseboardDeduction: 0.4,
        edgeId: null,
        curveWall: true,
      },
    ];
    const quantities = roomQuantities(solved, 2.5, fittings);

    expect(quantities.wallArea).toBe(33);
    expect(quantities.baseboardLength).toBe(13.2);
  });

  it("曲面辺に付いたR壁建具は二重に差し引かない", () => {
    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curve"), bulge: 0.5 },
        edge("N", 3),
      ],
    };
    const solved = solveShape(shape);
    const plain = roomQuantities(solved, 2.5);
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 1,
        area: 1,
        baseboardDeduction: 0.4,
        edgeId: solved.edges[2].id,
        curveWall: true,
      },
    ];
    const quantities = roomQuantities(solved, 2.5, fittings);

    expect(quantities.wallArea).toBe(plain.wallArea);
    expect(quantities.baseboardLength).toBe(plain.baseboardLength);
    expect(quantities.curveArea).toBe(plain.curveArea! - 1);
    expect(quantities.curveLength).toBe(3.76);
  });

  it("Ｒ壁のふくらみは床面積に入る（半円・5/8の円・内側・Ｒ開口）", () => {
    // 弦2・矢1の半円（r=1）：床面積 = 4 + π/2
    const semicircle = {
      edges: [
        edge("E", 2),
        edge("S", 2),
        { ...edge("W", 2, "curve"), bulge: 1 },
        edge("N", 2),
      ],
    };
    expect(floorArea(solveShape(semicircle))).toBe(5.57);

    // 弦2・矢1.497の5/8の円：中心角225°の弓形（r²/2(θ−sinθ) ≒ 2.71）が足される
    const fiveEighths = {
      edges: [
        edge("E", 2),
        edge("S", 2),
        { ...edge("W", 2, "curve"), bulge: 1.497 },
        edge("N", 2),
      ],
    };
    expect(floorArea(solveShape(fiveEighths))).toBe(6.72);

    // ふくらみが「内」（凹み）なら弓形の分だけ引く
    const inward = {
      edges: [
        edge("E", 2),
        edge("S", 2),
        { ...edge("W", 2, "curve"), bulge: -1.497 },
        edge("N", 2),
      ],
    };
    expect(floorArea(solveShape(inward))).toBe(1.28);

    // Ｒ開口も同じく弓形の分だけ足す
    const opening = {
      edges: [
        edge("E", 2),
        edge("S", 2),
        { ...edge("W", 2, "curveOpening"), bulge: 1.497 },
        edge("N", 2),
      ],
    };
    expect(floorArea(solveShape(opening))).toBe(6.72);
  });

  it("一周の向きが逆の形でも、同じ側へふくらむＲ壁なら面積は同じ", () => {
    const shape = {
      edges: [
        edge("E", 2),
        edge("S", 2),
        { ...edge("W", 2, "curve"), bulge: 1.497 },
        edge("N", 2),
      ],
    };
    // 同じ2×2の部屋を逆まわり（S→E→N→W）に入れた形。
    // 逆まわりでは「外」は bulge がマイナスになる（bulgeFor と同じ対応）
    const reversed = {
      edges: [
        edge("S", 2),
        { ...edge("E", 2, "curve"), bulge: -1.497 },
        edge("N", 2),
        edge("W", 2),
      ],
    };
    expect(windingReversed(solveShape(reversed).points)).toBe(true);
    expect(floorArea(solveShape(reversed))).toBe(
      floorArea(solveShape(shape)),
    );
    // 逆まわりで「内」（凹み）なら同じく引く
    const reversedIn = {
      edges: [
        edge("S", 2),
        { ...edge("E", 2, "curve"), bulge: 1.497 },
        edge("N", 2),
        edge("W", 2),
      ],
    };
    expect(floorArea(solveShape(reversedIn))).toBe(1.28);
  });

  it("Ｒ開口は弧長を開口の長さに数え、壁・曲面には入れない", () => {
    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curveOpening"), bulge: 0.5 },
        edge("N", 3),
      ],
    };
    const solved = solveShape(shape);
    // Ｒ開口は弦の長さ＋矢から弧長（4.16）を出す
    expect(solved.edges[2].measured).toBe(4.16);
    const totals = edgeTotals(solved);
    // 開口と同じく開口長さに入る（壁長さ・柱長さには入らない）
    expect(totals.opening).toBe(4.16);
    expect(totals.wall).toBe(10);
    const quantities = roomQuantities(solved, 2.5);
    // 壁長さは直線の壁だけ（4＋3＋3）、壁面積・曲面の数量は出ない
    expect(quantities.wallLength).toBe(10);
    expect(quantities.wallArea).toBe(25);
    expect(quantities.curveLength).toBe(0);
    const symbols = roomSymbols(solved, 2.5);
    expect(symbols.find((row) => row.symbol === "RHL")).toBeUndefined();
    expect(symbols.find((row) => row.symbol === "RWA")).toBeUndefined();
  });

  it("曲面壁の無い部屋にはRHL・RWAを出さず、HL・WAは壁全体のまま", () => {
    const symbols = roomSymbols(solveShape(rectangleShape(3, 2)), 2.5);
    expect(symbols.find((row) => row.symbol === "RHL")).toBeUndefined();
    expect(symbols.find((row) => row.symbol === "RWA")).toBeUndefined();
    expect(symbols.find((row) => row.symbol === "HL")?.value).toBe(10);
    expect(symbols.find((row) => row.symbol === "WA")?.value).toBe(25);
  });

  it("縮尺合わせ：選んだ辺の実寸で図形全体を同じ比率にする", () => {
    const shape = {
      edges: [
        edge("E", 4),
        edge("S", 3),
        { ...edge("W", 4, "curve"), bulge: 0.5 },
        edge("N", 3),
      ],
      columns: [freeColumn(2, 1, 0.5, 0.5)],
    };
    // 辺1（4.00）を実寸8.00に → 全体2倍
    const next = scaleShape(shape, shape.edges[0].id, 8);
    expect(next).not.toBeNull();
    expect(next?.edges[0].length).toBe(8);
    expect(next?.edges[1].length).toBe(6);
    // 曲面壁は弦も矢も2倍
    expect(next?.edges[2].length).toBe(8);
    expect(next?.edges[2].bulge).toBe(1);
    // 独立柱の位置・大きさも2倍
    expect(next?.columns?.[0].x).toBe(4);
    expect(next?.columns?.[0].width).toBe(1);
    // 弧長も2倍（丸めを含めた実値）
    expect(solveShape(next!).edges[2].measured).toBe(8.33);
  });

  it("下敷きの図面と同じ倍率で図形を伸び縮みさせる（growShape）", () => {
    // なぞりに使った図面を縮尺合わせで伸び縮みさせたとき、図形も同じ倍率で伸びてずれない
    const shape = {
      edges: [
        edge("S", 4),
        { ...edge("D", 3), dx: 3, dy: -1 },
        { ...edge("N", 4), length: null },
        { ...edge("W", 3, "curve"), bulge: 0.5 },
      ],
      columns: [freeColumn(2, 1, 0.5, 0.5)],
    };
    const grown = growShape(shape, 2);
    expect(grown.edges[0].length).toBe(8);
    expect(grown.edges[1].dx).toBe(6);
    expect(grown.edges[1].dy).toBe(-2);
    // 自動算出（寸法なし）の辺は寸法なしのまま
    expect(grown.edges[2].length).toBeNull();
    expect(grown.edges[3].length).toBe(6);
    expect(grown.edges[3].bulge).toBe(1);
    expect(grown.columns?.[0].x).toBe(4);
    expect(grown.columns?.[0].width).toBe(1);
    // 壁の高さは図面の縮尺とは関係ないので変えない
  });

  it("縮尺合わせ：斜め辺・自動算出の辺も基準にできる", () => {
    // 斜め辺を基準にする（解決した長さ3.16を6.32へ → 2倍）
    const moved = moveCorner(rectangleShape(4, 3), 1, 1, 0).shape;
    const scaled = scaleShape(moved, moved.edges[1].id, 6.32);
    expect(scaled?.edges[1].dx).toBe(-2);
    expect(scaled?.edges[1].dy).toBe(6);
    expect(solveShape(scaled!).edges[1].resolved).toBeCloseTo(6.32, 2);
    expect(scaled?.edges[0].length).toBe(10);

    // 自動算出（寸法なし）の辺を基準にすると、その辺に実寸が入る
    const shape = rectangleShape(4, 3);
    const withAuto = updateEdge(shape, shape.edges[2].id, { length: null });
    const next = scaleShape(withAuto, shape.edges[2].id, 8);
    expect(next?.edges[2].length).toBe(8);
    expect(next?.edges[0].length).toBe(8);
    expect(solveShape(next!).edges[2].resolved).toBe(8);
  });

  it("回転：選んだ辺を水平・垂直にして図形全体を回し、柱も同じ関係に留める", () => {
    const shape = {
      ...rectangleShape(4, 3),
      columns: [freeColumn(4, 3, 0.5, 0.5)],
    };
    // 辺2（↓下 3.00）を水平に → 全部 -90°回る
    const turned = rotateShape(shape, shape.edges[1].id, "horizontal");
    expect(turned).not.toBeNull();
    const next = turned!.shape;
    // S(0,3)→E(3,0)：辺2が水平になる
    expect(next.edges[1]).toMatchObject({ direction: "E", length: 3 });
    // E4→N4、W4→S4、N3→W3
    expect(next.edges[0]).toMatchObject({ direction: "N", length: 4 });
    expect(next.edges[2]).toMatchObject({ direction: "S", length: 4 });
    expect(next.edges[3]).toMatchObject({ direction: "W", length: 3 });
    // 形は閉じたまま・面積は回る前と同じ
    const solvedNext = solveShape(next);
    expect(solvedNext.error).toBeNull();
    expect(floorArea(solvedNext)).toBe(floorArea(solveShape(shape)));
    // 右下の角（4,3）にあった柱は、回ったあとの右下の角（3,-4）に来る
    expect(next.columns?.[0].x).toBe(3);
    expect(next.columns?.[0].y).toBe(-4);
    // 起点（辺2の始点）は (4,0) → (0,-4) に移る
    expect(turned!.pivot).toEqual({ x: 4, y: 0 });
    expect(turned!.pivotTo).toEqual({ x: 0, y: -4 });
  });

  it("回転：45°に傾いた形は、1辺を水平にすると全部の辺が縦横にそろう", () => {
    // 45°回った四角（斜め辺だけの形）
    const shape = {
      edges: [
        { ...edge("D", null), dx: 1, dy: 1 },
        { ...edge("D", null), dx: -1, dy: 1 },
        { ...edge("D", null), dx: -1, dy: -1 },
        { ...edge("D", null), dx: 1, dy: -1 },
      ],
    };
    const turned = rotateShape(shape, shape.edges[0].id, "horizontal");
    const next = turned!.shape;
    // 辺1は水平（E）に、残りも縦横にそろう（面積も閉じたまま）
    expect(next.edges[0]).toMatchObject({ direction: "E", length: 1.41 });
    expect(next.edges[1]).toMatchObject({ direction: "S", length: 1.41 });
    expect(next.edges[2]).toMatchObject({ direction: "W", length: 1.41 });
    expect(next.edges[3]).toMatchObject({ direction: "N", length: 1.41 });
    expect(solveShape(next).error).toBeNull();
    // 斜め辺1.4142…を2桁に丸めた 1.41×1.41 の面積になる
    expect(floorArea(solveShape(next))).toBe(1.99);
  });

  it("頂点を上下左右へ動かすと両隣の辺の寸法が変わる", () => {
    const shape = rectangleShape(4, 3);
    const moved = moveCorner(shape, 1, 1, 0);
    expect(moved.error).toBeNull();
    const solved = solveShape(moved.shape);
    // 右上の角から右へ1.00動かすと上辺が5.00、下辺は斜めになる
    expect(solved.edges[0].length).toBe(5);
    expect(solved.edges[1].direction).toBe("D");
    expect(solved.edges[1].dx).toBe(-1);
    expect(solved.edges[1].dy).toBe(3);
    expect(solved.edges[1].resolved).toBe(3.16);
  });

  it("斜め辺を含む形でも閉じた形として面積を出せる", () => {
    const shape = rectangleShape(4, 3);
    const moved = moveCorner(shape, 1, 1, 0);
    const solved = solveShape(moved.shape);
    expect(solved.error).toBeNull();
    expect(solved.points).toHaveLength(4);
    // 台形（上辺5.00・下辺4.00・高さ3.00）
    expect(floorArea(solved)).toBe(13.5);
  });

  it("複数の角をいっしょに動かすと、つながる辺は形のままずれる", () => {
    const shape = rectangleShape(4, 3);
    // 下辺の両端（右下・左下）をいっしょに1.00下げる
    const moved = moveCorners(shape, [2, 3], 0, 1);
    expect(moved.error).toBeNull();
    const solved = solveShape(moved.shape);
    expect(solved.error).toBeNull();
    // 右・左の辺だけ伸びて、下辺はそのまま
    expect(solved.edges[1].length).toBe(4);
    expect(solved.edges[2].length).toBe(4);
    expect(solved.edges[3].length).toBe(4);
    expect(floorArea(solved)).toBe(16);
  });

  it("下がり出っぱりのある下辺を全部いっしょに下げられる", () => {
    // 下辺の真ん中が 4.00×0.50 だけ下がった形
    const shape = {
      edges: [
        edge("E", 6),
        edge("S", 3),
        edge("W", 1),
        edge("S", 0.5),
        edge("W", 4),
        edge("N", 0.5),
        edge("W", 1),
        edge("N", 3),
      ],
    };
    // 下辺側の6角（頂点2〜7）をいっしょに0.50下げる
    const moved = moveCorners(shape, [2, 3, 4, 5, 6, 7], 0, 0.5);
    expect(moved.error).toBeNull();
    const solved = solveShape(moved.shape);
    expect(solved.error).toBeNull();
    // 左右の外壁だけ伸びて、出っぱりの形はそのまま
    expect(solved.edges[1].length).toBe(3.5);
    expect(solved.edges[2].length).toBe(1);
    expect(solved.edges[3].length).toBe(0.5);
    expect(solved.edges[4].length).toBe(4);
    expect(solved.edges[5].length).toBe(0.5);
    expect(solved.edges[6].length).toBe(1);
    expect(solved.edges[7].length).toBe(3.5);
    // 6.00×3.50＋出っぱり4.00×0.50
    expect(floorArea(solved)).toBe(23);
  });

  it("複数選択の1点だけの移動は1点移動と同じ結果になる", () => {
    const shape = rectangleShape(4, 3);
    const single = moveCorners(shape, [1], 1, 0);
    const one = moveCorner(shape, 1, 1, 0);
    expect(single.error).toBeNull();
    expect(one.error).toBeNull();
    expect(single.shape.edges.map((row) => row.direction)).toEqual(
      one.shape.edges.map((row) => row.direction),
    );
    expect(single.shape.edges.map((row) => row.length)).toEqual(
      one.shape.edges.map((row) => row.length),
    );
  });

  it("始点以外の角移動は独立柱を保ち、既存の角移動と同じ辺になる", () => {
    const columns = [freeColumn(2, 1, 0.5, 0.5)];
    const shape = { ...rectangleShape(4, 3), columns };
    const expected = moveCorners(shape, [1], 1, 0);
    const moved = moveCornersInPlace(shape, [1], 1, 0);

    expect(moved.error).toBeNull();
    expect(moved.shift).toEqual({ x: 0, y: 0 });
    expect(moved.shape.edges).toEqual(expected.shape.edges);
    expect(moved.shape.columns).toBe(columns);
  });

  it("始点を動かすと図面に対する位置を保つため同じずれを返して独立柱も動かす", () => {
    const columns = [freeColumn(2, 1, 0.5, 0.5)];
    const shape = { ...rectangleShape(4, 3), columns };
    const original = solveShape(shape);
    const moved = moveCornersInPlace(shape, [0], 0.5, 0);
    const solved = solveShape(moved.shape);

    expect(moved.error).toBeNull();
    expect(moved.shift).toEqual({ x: -0.5, y: 0 });
    expect(moved.shape.columns).toEqual([{ ...columns[0], x: 1.5, y: 1 }]);
    expect(moved.shape.columns).toBeDefined();
    [1, 2, 3].forEach((index) => {
      expect({
        x: solved.points[index].x - moved.shift.x,
        y: solved.points[index].y - moved.shift.y,
      }).toEqual(original.points[index]);
    });
    expect({
      x: solved.points[0].x - moved.shift.x,
      y: solved.points[0].y - moved.shift.y,
    }).toEqual({ x: original.points[0].x + 0.5, y: original.points[0].y });
  });

  it("全角を動かしても始点分のずれを返す", () => {
    const shape = {
      ...rectangleShape(4, 3),
      columns: [freeColumn(2, 1, 0.5, 0.5)],
    };
    const moved = moveCornersInPlace(shape, [0, 1, 2, 3], 0.5, 0.25);

    expect(moved.error).toBeNull();
    expect(moved.shift).toEqual({ x: -0.5, y: -0.25 });
    expect(moved.shape.edges).toEqual(shape.edges);
    expect(moved.shape.columns?.[0]).toEqual({
      ...shape.columns[0],
      x: 1.5,
      y: 0.75,
    });
  });

  it("選んだ角が全部のときは形は変わらない", () => {
    const shape = rectangleShape(4, 3);
    const moved = moveCorners(shape, [0, 1, 2, 3], 1, 1);
    expect(moved.error).toBeNull();
    expect(moved.shape.edges.map((row) => row.length)).toEqual([4, 3, 4, 3]);
  });

  it("移動で辺がつぶれるときはエラーにする", () => {
    const shape = rectangleShape(4, 3);
    // 右下の角だけ上げると右辺が0になる
    const moved = moveCorners(shape, [2], 0, -3);
    expect(moved.error).toBe("移動すると辺の長さが0以下になります");
  });

  it("外形寸法（X・Y の最大）を出せる", () => {
    // 6.90×3.45 の下側に 6.40×0.30 が付いた形（右下が 0.50×0.30 の欠き）
    const shape = {
      edges: [
        edge("E", 6.9),
        edge("S", 3.45),
        edge("W", 0.5, "column"),
        edge("S", 0.3, "column"),
        edge("W", 6.4),
        edge("N", 0.3, "column"),
        edge("N", 3.45),
      ],
    };
    const solved = solveShape(shape);
    expect(solved.error).toBeNull();
    expect(shapeExtents(solved)).toEqual({ x: 6.9, y: 3.75 });
    // 柱の欠き（0.50×0.30＝0.15）は取合欠除（0.5m2）以下なので引かない
    expect(columnNotches(solved).map((notch) => notch.area)).toEqual([0.15]);
    expect(floorArea(solved)).toBe(25.88);
    // 取合欠除を0にすると図形どおりに引く
    expect(floorArea(solved, 0)).toBe(25.73);
  });

  describe("範囲をまとめる（ここからここまで消してそろえる）", () => {
    it("L型の出っぱりをまとめて消すと、四角い形に戻る", () => {
      // 6×4の右下を2×2欠き取ったL型（辺は6本）
      const shape = lShape(6, 4, 2, 2);
      const ids = shape.edges.map((row) => row.id);
      const before = solveShape(shape);
      expect(before.error).toBeNull();

      // 欠き取っている3辺をまとめて消す
      const result = trimEdges(shape, ids[1], ids[3]);
      expect(result.error).toBeNull();
      const solved = solveShape(result.shape);
      expect(solved.error).toBeNull();
      expect(shapeExtents(solved)).toEqual({ x: 6, y: 4 });
      expect(floorArea(solved)).toBe(24);
    });

    it("消したあとも形は閉じたままで、寸法は自動で直さない", () => {
      const shape = rectangleShape(6, 4);
      const ids = shape.edges.map((row) => row.id);
      const result = trimEdges(shape, ids[0], ids[1]);
      expect(result.error).toBeNull();
      const solved = solveShape(result.shape);
      expect(solved.error).toBeNull();
      // 右へ6m・下へ4mの2辺が、始点と終点を結ぶ2辺に置き換わる（形は同じ）
      expect(floorArea(solved)).toBe(24);
    });

    it("一周をまたぐ範囲（最後の辺から最初の辺まで）も選んで消せる", () => {
      const shape = lShape(6, 4, 2, 2);
      const ids = shape.edges.map((row) => row.id);
      const count = ids.length;
      // 最後の辺から最初の辺までを選ぶ（表の並び順に一周をまたぐ）
      const result = trimEdges(shape, ids[count - 1], ids[0]);
      expect(result.error).toBeNull();
      const solved = solveShape(result.shape);
      expect(solved.error).toBeNull();
      // 形は変わらない（消した2辺の代わりに同じ位置を通る辺が入る）
      expect(floorArea(solved)).toBe(floorArea(solveShape(shape)));
    });

    it("辺が残らない範囲は消さない", () => {
      const shape = rectangleShape(6, 4);
      const ids = shape.edges.map((row) => row.id);
      const result = trimEdges(shape, ids[0], ids[3]);
      expect(result.error).not.toBeNull();
      expect(result.shape).toBe(shape);
    });
  });
});

describe("setEdgeKinds", () => {
  it("選んだ辺だけまとめて柱にする（複数・とびとびでも）", () => {
    const shape = rectangleShape(6, 4);
    const ids = shape.edges.map((row) => row.id);
    const next = setEdgeKinds(shape, [ids[0], ids[2]], "column");

    expect(next.edges.map((row) => row.kind)).toEqual([
      "column",
      "wall",
      "column",
      "wall",
    ]);
    // 形と寸法は変わらない
    expect(floorArea(solveShape(next))).toBe(floorArea(solveShape(shape)));
    // 柱にした分が柱長さになる
    const quantities = roomQuantities(solveShape(next), 2.5);
    expect(quantities.columnLength).toBe(12);
  });

  it("柱を壁に戻せる／選んでいないときと変わらないときは元のまま", () => {
    const shape = rectangleShape(6, 4);
    const ids = shape.edges.map((row) => row.id);
    const columns = setEdgeKinds(shape, [ids[1]], "column");

    expect(setEdgeKinds(columns, [ids[1]], "wall").edges[1].kind).toBe("wall");
    expect(setEdgeKinds(shape, [], "column")).toBe(shape);
    expect(setEdgeKinds(shape, [ids[1]], "wall")).toBe(shape);
    expect(setEdgeKinds(columns, [ids[1]], "column")).toBe(columns);
  });
});

describe("独立柱（部屋の中に置くＷ×Ｄの柱）", () => {
  it("柱として数える（床・天井は面積を引き、周長を柱長・柱面積・巾木・廻り縁へ足す）", () => {
    const shape = {
      ...rectangleShape(6, 4),
      columns: [freeColumn(2, 2, 0.6, 0.6), freeColumn(4, 2, 0.5, 0.8)],
    };
    const solved = solveShape(shape);
    const totals = freeColumnTotals(solved.columns, 2.5);
    expect(totals.count).toBe(2);
    expect(totals.perimeter).toBe(5);
    expect(totals.plan).toBe(0.76);

    const quantities = roomQuantities(solved, 2.5);
    // 床・天井は柱の平面の面積だけ減る
    expect(quantities.floorArea).toBe(23.24);
    expect(quantities.ceilingArea).toBe(23.24);
    // 周長は柱として足される
    expect(quantities.columnLength).toBe(5);
    // 柱面積ＨＡは壁に作った柱だけなので0、独立柱の見付はＨＤＡへ
    expect(quantities.columnArea).toBe(0);
    expect(quantities.freeColumnArea).toBe(12.5);
    expect(quantities.baseboardLength).toBe(25);
    expect(quantities.moldingLength).toBe(25);

    // 独立柱は合計のＨＤＡと1本ずつのＨＤＡ１・ＨＤＡ２で記号になる
    const symbols = roomSymbols(solved, 2.5);
    expect(symbols.find((row) => row.symbol === "HDA")?.value).toBe(12.5);
    expect(symbols.find((row) => row.symbol === "HDA1")?.value).toBe(6);
    expect(symbols.find((row) => row.symbol === "HDA2")?.value).toBe(6.5);
    expect(symbols.find((row) => row.symbol === "HA")?.value).toBe(0);
    // 独立柱がある部屋は柱長さの次に独立柱長さＤＣＬが出る（周長の合計5）
    expect(symbols.findIndex((row) => row.symbol === "DCL")).toBe(
      symbols.findIndex((row) => row.symbol === "CL") + 1,
    );
    expect(symbols.find((row) => row.symbol === "DCL")?.value).toBe(5);
  });

  it("独立柱が無い部屋ではＤＣＬは出ない", () => {
    const symbols = roomSymbols(solveShape(rectangleShape(6, 4)), 2.5);
    expect(symbols.find((row) => row.symbol === "DCL")).toBeUndefined();
  });

  it("壁にした独立柱は周長・見付を壁側（ＷＬ・ＷＡ・ＨＬ・ＭＬ）に数える", () => {
    const shape = {
      ...rectangleShape(6, 4),
      columns: [freeColumn(2, 2, 0.6, 0.6), freeColumn(4, 2, 0.5, 0.4, "wall")],
    };
    const solved = solveShape(shape);
    const quantities = roomQuantities(solved, 2.5);
    // 床・天井は柱・壁どちらの平面の面積も減る
    expect(quantities.floorArea).toBe(23.44);
    // 壁種の周長1.8は壁長・壁面積へ、柱種の2.4だけが柱長・独立柱面積へ
    expect(quantities.wallLength).toBe(21.8);
    expect(quantities.wallArea).toBe(54.5);
    expect(quantities.columnLength).toBe(2.4);
    expect(quantities.columnArea).toBe(0);
    expect(quantities.freeColumnArea).toBe(6);
    // ＤＣＬも柱種の柱だけ（壁種は入れない）
    expect(quantities.freeColumnLength).toBe(2.4);
    expect(quantities.baseboardLength).toBe(24.2);
    expect(quantities.moldingLength).toBe(24.2);
  });

  it("記号表にいつも出す記号は、無いときも0で計算式に使える", () => {
    const values = withFixedRoomSymbols({ FA: 24 });
    // 天井伏図を描いていない部屋でも BA・GA を式に書ける
    expect(values.BA).toBe(0);
    expect(values.GA).toBe(0);
    expect(values.CH).toBe(0);
    // すでにある値は書き換えない
    expect(values.FA).toBe(24);
  });

  it("独立柱が無い今までの図形は数量が変わらない", () => {
    const solved = solveShape(rectangleShape(6, 4));
    expect(solved.columns).toEqual([]);
    const quantities = roomQuantities(solved, 2.5);
    expect(quantities.floorArea).toBe(24);
    expect(quantities.columnLength).toBe(0);
    expect(quantities.moldingLength).toBe(20);
  });
});

describe("反転で一緒に裏返るもの", () => {
  it("独立柱も形と同じ向きに裏返る（2回で元に戻る）", () => {
    const shape = {
      ...lShape(6, 4, 2, 1.5),
      columns: [freeColumn(2, 2, 0.6, 0.6), freeColumn(4.5, 1, 0.5, 0.8)],
    };
    const once = mirrorShape(shape, "x");
    expect(once.columns?.[0].x).toBe(-2);
    expect(once.columns?.[0].y).toBe(2);
    expect(once.columns?.[1].x).toBe(-4.5);
    const twice = mirrorShape(once, "x");
    expect(twice.columns?.map((col) => [col.x, col.y])).toEqual(
      shape.columns.map((col) => [col.x, col.y]),
    );
    const flippedY = mirrorShape(shape, "y");
    expect(flippedY.columns?.[0].y).toBe(-2);
    expect(flippedY.columns?.[0].x).toBe(2);
  });
});
