import { describe, expect, it } from "vitest";
import {
  beamAttachPoint,
  beamFootprintArea,
  beamFootprints,
  ceilingBoundaries,
  ceilingElement,
  ceilingLines,
  ceilingQuantities,
  isPrintableCeilingItem,
  elementCenterline,
  pointOnPath,
  resolveCeilingAnchor,
  ceilingRegions,
  mirrorCeiling,
  scaleCeiling,
  shiftCeiling,
  ceilingSymbols,
  normalizeCeilingHeights,
  noteRegionHeight,
  parseCeilingCodes,
  splitDropCeiling,
  wallEdgeHeights,
  type CeilingElement,
} from "../../src/core/room/ceiling";
import {
  edge,
  freeColumn,
  lShape,
  mirrorShape,
  rectangleShape,
  roomQuantities,
  roomSymbols,
  solveShape,
} from "../../src/core/room/shape";

function shape() {
  return solveShape(rectangleShape(4, 3));
}

function element(
  kind: CeilingElement["kind"],
  edgeId: string | null,
  patch: Partial<CeilingElement>,
): CeilingElement {
  return { ...ceilingElement(kind, edgeId), ...patch };
}

describe("天井伏図", () => {
  it("梁型の梁底が下がり天井の区画面積からも引かれる", () => {
    const solvedShape = solveShape({
      edges: [
        edge("E", 0.25),
        edge("N", 0.3),
        edge("E", 3.85),
        edge("S", 0.6),
        edge("S", 0.86),
        edge("S", 1.24),
        edge("W", 4.1),
        edge("N", 2.4),
      ],
    });
    const solved = {
      ...solvedShape,
      points: solvedShape.points.map((point) => ({
        x: point.x,
        y: point.y + 0.3,
      })),
    };
    const beam8 = element("wallBeam", solved.edges[7].id, {
      width: 0.6,
      height: 0.65,
      baseHeight: null,
      offset: 0,
    });
    const beam2 = element("wallBeam", solved.edges[1].id, {
      width: 0.35,
      height: 0.65,
      baseHeight: null,
      offset: 0,
    });
    const baseDrop = element("dropCeiling", solved.edges[2].id, {
      length: null,
      range: null,
      offset: 0.6,
      width: null,
      height: null,
      baseHeight: null,
    });
    const unboundBeam = element("wallBeam", null, {
      width: 0.65,
      height: 0.25,
    });
    const elements = [
      beam8,
      beam2,
      { ...baseDrop, ceilingHeight: 2.1 },
      unboundBeam,
    ];
    const quantities = ceilingQuantities(elements, solved, 2.46);
    const regions = ceilingRegions(elements, solved, 2.46);
    const beamArea = beamFootprintArea(elements, solved, 2.46);

    expect(
      quantities.items.find((row) => row.element.id === baseDrop.id)?.length,
    ).toBe(3.5);
    expect(
      quantities.items.find((row) => row.element.id === beam8.id)?.baseHeight,
    ).toBe(2.46);
    expect(
      quantities.items.find((row) => row.element.id === beam2.id)?.baseHeight,
    ).toBe(2.1);
    expect(
      beamFootprints(elements, solved, 2.46).some(
        (row) => row.elementId === unboundBeam.id,
      ),
    ).toBe(false);
    expect(regions.map(({ code, area }) => [code, area])).toEqual([
      ["C1", 2.1],
      ["C2", 7.35],
    ]);
    expect(
      roomQuantities(solved, 2.46, [], undefined, beamArea).ceilingArea,
    ).toBe(9.44);
  });

  it("印刷に出す下がり天井・梁型の行を数量から判定する", () => {
    const solved = shape();
    const free = {
      a: { edgeId: solved.edges[0].id, rate: 0 },
      b: { edgeId: solved.edges[1].id, rate: 1 },
    };
    const items = ceilingQuantities(
      [
        element("dropCeiling", null, { free: null, length: null }),
        element("dropCeiling", null, { free: null, length: 1.5 }),
        element("dropCeiling", null, { free }),
        element("dropCeiling", solved.edges[0].id, {
          free: null,
          length: null,
        }),
      ],
      solved,
      2.7,
    ).items;

    expect(items.map(isPrintableCeilingItem)).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it("壁付き梁型は沿う壁の長さを引き継ぎ、面積は梁底＋見付1面", () => {
    const solved = shape();
    const wall = solved.edges[0];
    const result = ceilingQuantities(
      [element("wallBeam", wall.id, { width: 0.4, ceilingHeight: 2.2 })],
      solved,
      2.7,
    );
    expect(result.items[0].length).toBe(4);
    expect(result.items[0].drop).toBe(0.5);
    expect(result.totals.wallBeamLength).toBe(4);
    // 梁底（Ｗ幅0.40）＋見付1面（Ｈ0.50）
    expect(result.totals.wallBeamArea).toBe(3.6);
  });

  it("天井付梁型は壁までの長さを自動で使い、梁底＋見付2面で数える", () => {
    const solved = shape();
    const wall = solved.edges[0];
    const result = ceilingQuantities(
      [
        element("ceilingBeam", wall.id, {
          width: 0.4,
          ceilingHeight: 2.4,
        }),
      ],
      solved,
      2.7,
    );
    // 2本の見付線それぞれが壁から壁まで（4m）
    expect(result.totals.ceilingBeamLength).toBe(4);
    // 梁底（Ｗ幅0.40）＋見付2面（Ｈ0.30×2）
    expect(result.totals.ceilingBeamArea).toBe(4);
  });

  it("下がり壁は下がり高さ分の面積になる", () => {
    const solved = shape();
    const wall = solved.edges[1];
    const result = ceilingQuantities(
      [element("dropWall", wall.id, { ceilingHeight: 2.3 })],
      solved,
      2.7,
    );
    expect(result.totals.dropWallLength).toBe(3);
    expect(result.totals.dropWallArea).toBe(1.2);
  });

  it("下がり天井は高さごとに長さをまとめる", () => {
    const solved = shape();
    const result = ceilingQuantities(
      [
        element("dropCeiling", solved.edges[0].id, {
          ceilingHeight: 2.4,
          area: 4,
        }),
        element("dropCeiling", solved.edges[2].id, { ceilingHeight: 2.4 }),
        element("dropCeiling", solved.edges[1].id, { ceilingHeight: 2.2 }),
      ],
      solved,
      2.7,
    );
    // 段差の高さごとの長さ（0.5の線は、0.3に下がった所に面する2mが差0.2になる）
    expect(result.dropCeilingByHeight).toEqual([
      { drop: 0.2, length: 2 },
      { drop: 0.3, length: 6 },
      { drop: 0.5, length: 1 },
    ]);
    // 面積は入れた分（4）＋入れていない2本は見付（3×0.3＝0.9、1×0.5＋2×0.2＝0.9）
    expect(result.totals.dropCeilingArea).toBe(5.8);
  });

  it("下がり天井の線は壁に当たるところで止まり、その長さを自動で使う", () => {
    // 6×4の部屋の右下を2×2欠き取ったL型
    const solved = solveShape({
      edges: [
        { id: "e1", direction: "E", length: 6, kind: "wall" },
        { id: "e2", direction: "S", length: 2, kind: "wall" },
        { id: "e3", direction: "W", length: 2, kind: "wall" },
        { id: "e4", direction: "S", length: 2, kind: "wall" },
        { id: "e5", direction: "W", length: 4, kind: "wall" },
        { id: "e6", direction: "N", length: 4, kind: "wall" },
      ],
    });
    // 上の壁から3m下がった位置＝欠き取りの外なので、壁から壁まで4mになる
    const deep = ceilingQuantities(
      [element("dropCeiling", "e1", { offset: 3 })],
      solved,
      2.7,
    );
    expect(deep.items[0].length).toBe(4);
    // 上の壁から1m下がった位置は欠き取りより上なので6mのまま（○～○）
    const shallow = ceilingQuantities(
      [element("dropCeiling", "e1", { offset: 1 })],
      solved,
      2.7,
    );
    expect(shallow.items[0].length).toBe(6);
  });

  it("壁付き梁型は壁の長さのままで、他の線では切らない", () => {
    const solved = shape();
    const result = ceilingQuantities(
      [
        element("wallBeam", solved.edges[0].id, { width: 0.3, height: 0.4 }),
        // 直交してぶつかる、より低い下がり天井
        element("dropCeiling", solved.edges[1].id, { offset: 2, height: 0.6 }),
      ],
      solved,
      2.7,
    );
    expect(result.items[0].length).toBe(4);
  });

  it("下がり天井は自分より低くなる線のところで止まる", () => {
    const solved = shape();
    const low = element("dropCeiling", solved.edges[1].id, {
      offset: 1.5,
      height: 0.6,
    });
    const high = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.3,
    });
    const result = ceilingQuantities([high, low], solved, 2.7);
    // 4mの壁沿いだが、低い下がり天井（右から1.5m）に当たって止まる
    expect(result.items[0].length).toBe(2.5);
    // 低い方は高い線では切られない
    expect(result.items[1].length).toBe(3);
  });

  it("下がり天井の線は自分より低い梁型のところで止まり、高い梁型は通す", () => {
    const solved = shape();
    // 4mの壁に沿う下がり天井（下がり0.6）と、直交する壁に沿う幅0.5の梁型
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.6,
    });
    const deep = element("wallBeam", solved.edges[1].id, {
      width: 0.5,
      height: 0.9,
    });
    // 壁までの4mではなく、梁の見付（壁から0.5m）で止まる
    expect(ceilingQuantities([drop, deep], solved, 2.7).items[0].length).toBe(
      3.5,
    );

    // 梁底が下がり天井より高い（Ｈ0.3）梁型は下がり天井の中では見えないので通す
    const shallow = { ...deep, height: 0.3 };
    expect(
      ceilingQuantities([drop, shallow], solved, 2.7).items[0].length,
    ).toBe(4);

    // Ｈが空の梁型は天井より低いものとして止める
    const unknown = { ...deep, height: null };
    expect(
      ceilingQuantities([drop, unknown], solved, 2.7).items[0].length,
    ).toBe(3.5);
  });

  it("下がり天井より高い天井付梁型は下がり天井で止まり、下がり天井は通る", () => {
    const solved = solveShape(rectangleShape(8, 4));
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 0.91,
      height: 0.67,
    });
    const beam = element("ceilingBeam", solved.edges[1].id, {
      offset: 5.55,
      width: 0.9,
      height: 0.62,
    });
    const lines = ceilingLines([beam, drop], solved, 3.77);
    expect(
      lines
        .filter((line) => line.elementId === drop.id)
        .map((line) => line.length),
    ).toEqual([8]);
    // 梁型の2本の見付線は下がり天井の線（壁から0.91）で止まる
    expect(
      lines
        .filter((line) => line.elementId === beam.id)
        .map((line) => line.length),
    ).toEqual([3.09, 3.09]);

    // 同じ深さなら先に入れた行が通し
    const same = { ...beam, height: 0.67 };
    expect(
      ceilingLines([same, drop], solved, 3.77)
        .filter((line) => line.elementId === drop.id)
        .map((line) => line.length)
        .sort(),
    ).toEqual([1.55, 5.55]);
    expect(
      ceilingLines([drop, same], solved, 3.77)
        .filter((line) => line.elementId === drop.id)
        .map((line) => line.length),
    ).toEqual([8]);
  });

  it("梁型で分かれた下がり天井を別々の行にすると片側だけ消せて数量もその分だけになる", () => {
    const solved = solveShape(rectangleShape(8, 4));
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 0.91,
      height: 0.67,
    });
    const beam = element("ceilingBeam", solved.edges[1].id, {
      offset: 5.55,
      width: 0.9,
      height: 1.07,
    });
    // 高い梁型（下がり天井より低い梁底）は下がり天井を2本に分ける
    const parts = splitDropCeiling(drop, [beam, drop], solved, 3.77);
    expect(parts).not.toBeNull();
    if (parts === null) return;
    expect(
      parts.map((part) => [
        Math.round((part.range?.from ?? -1) * 100) / 100,
        Math.round((part.range?.to ?? -1) * 100) / 100,
      ]),
    ).toEqual([
      [0, 1.55],
      [2.45, 8],
    ]);
    expect(parts.map((part) => part.height)).toEqual([0.67, 0.67]);
    expect(new Set(parts.map((part) => part.id)).size).toBe(2);

    // 分けた直後は元と同じ長さ・面積
    const both = ceilingQuantities([beam, ...parts], solved, 3.77);
    expect(both.items.slice(1).map((item) => item.length)).toEqual([
      1.55, 5.55,
    ]);
    expect(both.totals.dropCeilingLength).toBe(7.1);
    expect(both.totals.dropCeilingArea).toBe(4.76);
    // 区画は梁底の分を除いた両側で別々（面積は範囲の分だけ）。
    // 下がっていない天井も梁底で左右に分かれる（1.55×3.09／5.55×3.09）
    const regions = ceilingRegions([beam, ...parts], solved, 3.77);
    expect(regions.map((region) => [region.drop, region.area])).toEqual([
      [0.67, 1.41],
      [0.67, 5.05],
      [0, 4.79],
      [0, 17.15],
    ]);

    // 片側を消すと、その分だけ線・長さ・面積・区画から無くなる
    const one = ceilingQuantities([beam, parts[1]], solved, 3.77);
    expect(one.items[1].length).toBe(5.55);
    expect(one.totals.dropCeilingLength).toBe(5.55);
    expect(one.totals.dropCeilingArea).toBe(3.72);
    expect(
      ceilingLines([beam, parts[1]], solved, 3.77)
        .filter((line) => line.kind === "dropCeiling")
        .map((line) => [line.a.x, line.b.x]),
    ).toEqual([[2.45, 8]]);
    expect(
      ceilingRegions([beam, parts[1]], solved, 3.77).map((region) => [
        region.drop,
        region.area,
      ]),
    ).toEqual([
      [0.67, 5.05],
      [0, 6.2],
      [0, 17.15],
    ]);

    // 分かれていない下がり天井は分けられない
    expect(splitDropCeiling(drop, [drop], solved, 3.77)).toBeNull();
  });

  it("天井付梁型をまたぐ下がり天井は梁底の分を抜いて両側の2本になる", () => {
    const solved = shape();
    // 4mの壁に沿う下がり天井（離れ1）と、直交する3mの壁に沿う幅0.8の天井付梁型（離れ1.3）
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.67,
    });
    const beam = element("ceilingBeam", solved.edges[1].id, {
      offset: 1.3,
      width: 0.8,
      height: 1.07,
    });
    const lines = ceilingLines([drop, beam], solved, 3.77).filter(
      (line) => line.elementId === drop.id,
    );
    expect(lines.map((line) => line.length).sort()).toEqual([1.3, 1.9]);
    // 長さは両側を合わせた 4 − 0.8、見付面積はその長さ×段差
    const result = ceilingQuantities([drop, beam], solved, 3.77);
    expect(result.items[0].length).toBe(3.2);
    expect(result.items[0].area).toBe(2.14);
    // 梁型自体は壁から壁まで（3m）のまま
    expect(result.items[1].length).toBe(3);
  });

  it("下がり0の線でも、反対側との段差で見付面積が出る", () => {
    const solved = solveShape(rectangleShape(10, 10));
    const deep = element("dropCeiling", solved.edges[3].id, {
      offset: 3,
      height: 1,
    });
    const flat = element("dropCeiling", solved.edges[0].id, {
      offset: 2,
      height: 0,
    });
    const result = ceilingQuantities([deep, flat], solved, 4);
    // 長さ3×段差1.0
    expect(result.items[1].area).toBe(3);
  });

  it("ほかの下がり天井と交わっても、その先の段差の長さが出る", () => {
    const solved = solveShape(rectangleShape(10, 10));
    // 縦の下がり天井（下がり1.0）と交わる、下がり0の横の線
    const deep = element("dropCeiling", solved.edges[3].id, {
      offset: 3,
      height: 1,
    });
    const flat = element("dropCeiling", solved.edges[0].id, {
      offset: 2,
      height: 0,
    });
    const result = ceilingQuantities([deep, flat], solved, 4);
    // 交わった先（下がっている側に面する3m）が段差として残る
    expect(result.items[1].length).toBe(3);
  });

  it("梁型はＨ（梁せい）を入れれば壁の高さを入れなくても面積が出る", () => {
    const solved = shape();
    const result = ceilingQuantities(
      [element("wallBeam", solved.edges[0].id, { width: 0.4, height: 0.5 })],
      solved,
      2.7,
    );
    expect(result.items[0].drop).toBe(0.5);
    expect(result.totals.wallBeamArea).toBe(3.6);
  });

  it("梁の前に下がり天井があれば、取りつく天井は下がった天井になる", () => {
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.4,
    });
    const beam = element("wallBeam", solved.edges[0].id, {
      width: 0.4,
      height: 0.35,
    });
    const result = ceilingQuantities([drop, beam], solved, 2.7);
    const row = result.items[1];
    // 取りつく天井＝2.70−0.40、壁高さ＝2.30−0.35
    expect(row.baseHeight).toBe(2.3);
    expect(row.wallHeight).toBe(1.95);
    expect(row.drop).toBe(0.35);
  });

  it("取りつく天井高さは手で入れた値が優先される", () => {
    const solved = shape();
    const result = ceilingQuantities(
      [
        element("wallBeam", solved.edges[0].id, {
          width: 0.4,
          height: 0.35,
          baseHeight: 3.0,
        }),
      ],
      solved,
      3.82,
    );
    expect(result.items[0].baseHeight).toBe(3.0);
    expect(result.items[0].wallHeight).toBe(2.65);
  });

  it("部屋の天井高さを変えると壁高さも付いてくる（コピーした計算書）", () => {
    const solved = shape();
    const beam = element("wallBeam", solved.edges[0].id, {
      width: 0.2,
      height: 0.35,
    });
    expect(ceilingQuantities([beam], solved, 5.1).items[0].wallHeight).toBe(
      4.75,
    );
    expect(ceilingQuantities([beam], solved, 3.82).items[0].wallHeight).toBe(
      3.47,
    );
  });

  it("保存済みの壁高さはＨに直して読み込む（元の天井高さを持ち込まない）", () => {
    const solved = shape();
    const saved = element("wallBeam", solved.edges[0].id, {
      width: 0.2,
      ceilingHeight: 4.75,
      height: null,
    });
    const [fixed] = normalizeCeilingHeights([saved], 5.1);
    expect(fixed.height).toBe(0.35);
    expect(fixed.ceilingHeight).toBeNull();
    // 部屋の天井高さを3.82に変えると壁高さは3.47
    expect(ceilingQuantities([fixed], solved, 3.82).items[0].wallHeight).toBe(
      3.47,
    );
  });

  it("記号は合計と線ごとに作る", () => {
    const solved = shape();
    const result = ceilingQuantities(
      [
        element("wallBeam", solved.edges[0].id, {
          width: 0.4,
          ceilingHeight: 2.2,
        }),
      ],
      solved,
      2.7,
    );
    const symbols = ceilingSymbols(result);
    expect(symbols.find((row) => row.symbol === "GA")?.value).toBe(3.6);
    expect(symbols.find((row) => row.symbol === "GL1")?.value).toBe(4);
    expect(symbols.find((row) => row.symbol === "GA1")?.value).toBe(3.6);
  });

  it("Ｗ幅が未入力なら面積は出さない（長さだけ数える）", () => {
    const solved = shape();
    const result = ceilingQuantities(
      [element("wallBeam", solved.edges[0].id, { width: null })],
      solved,
      2.7,
    );
    expect(result.items[0].area).toBeNull();
    expect(result.totals.wallBeamLength).toBe(4);
    expect(result.totals.wallBeamArea).toBe(0);
  });

  it("線で囲まれた天井の区画すべてに番号（C1・C2…）を振る", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [
        element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 }),
        element("dropCeiling", solved.edges[1].id, {
          offset: 1.5,
          height: 0.6,
        }),
      ],
      solved,
      2.7,
    );
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2", "C3"]);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(12, 6);
    // 区画ごとに天井高さが出る（部屋2.7−下がり）
    expect(regions.map((row) => row.height).sort()).toEqual([2.1, 2.4, 2.7]);
  });

  it("下がり0を入れた下がり天井は、重なっている下がり天井より後の行が優先される", () => {
    const solved = shape();
    const elements = [
      element("dropCeiling", solved.edges[0].id, { offset: 2, height: 0.5 }),
      element("dropCeiling", solved.edges[1].id, { offset: 0.5, height: 0 }),
    ];
    const regions = ceilingRegions(elements, solved, 2.7);
    // 下がり0の帯は部屋と同じ高さに戻り、下がっている区画との境目に線が出る
    expect(regions.map((row) => row.drop).sort()).toEqual([0, 0.5]);
    const codes = ceilingBoundaries(elements, solved, 2.7).map(
      (edge) => edge.codes,
    );
    expect(codes.length).toBeGreaterThan(0);
    codes.forEach(([left, right]) => expect(left).not.toBe(right));
  });

  it("天井高さが同じでつながる区画（コ型の下がり天井）は1つにまとめて番号も1つ", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [
        element("dropCeiling", solved.edges[0].id, {
          offset: 0.5,
          height: 0.2,
        }),
        element("dropCeiling", solved.edges[1].id, {
          offset: 0.5,
          height: 0.2,
        }),
        element("dropCeiling", solved.edges[2].id, {
          offset: 0.5,
          height: 0.2,
        }),
      ],
      solved,
      2.7,
    );
    // コ型の下がり天井（1つ）＋真ん中の天井（1つ）
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    const drop = regions.find((row) => row.drop === 0.2);
    expect(drop?.height).toBe(2.5);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(12, 6);
  });

  it("梁型の梁底で天井は分かれ、両側が別々の区画になる（梁底そのものは区画にしない）", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [
        element("wallBeam", solved.edges[0].id, { width: 0.4, height: 0.4 }),
        element("dropWall", solved.edges[1].id, { width: 0.3, height: 0.3 }),
        element("ceilingBeam", solved.edges[0].id, {
          offset: 1,
          width: 0.4,
          height: 0.4,
        }),
      ],
      solved,
      2.7,
    );
    // 壁付き梁型と天井付梁型の間（4.00×0.60）と、天井付梁型の向こう（4.00×1.60）。
    // 梁底（壁付き4.00×0.40＋天井付4.00×0.40）は天井ではないので番号は付かない
    expect(regions.map((row) => [row.code, row.area])).toEqual([
      ["C1", 2.4],
      ["C2", 6.4],
    ]);
    expect(regions.map((row) => row.height)).toEqual([2.7, 2.7]);
  });

  it("梁型で分断された天井範囲はそれぞれC記号が付き、別々に天井高さを入れられる", () => {
    // 8×6の部屋。縦の天井付梁型2本（x 2.4〜2.8・5.2〜5.6）と横の天井付梁型1本（y 2.8〜3.2）
    // → 天井は 3列×2段＝6つに分かれる（UP図の C1〜C6）
    const solved = solveShape(rectangleShape(8, 6));
    const left = solved.edges[3]; // 左壁（x=0）
    const bottom = solved.edges[0]; // 下壁（y=0）
    const elements = [
      element("ceilingBeam", left.id, { offset: 2.4, width: 0.4, height: 0.6 }),
      element("ceilingBeam", left.id, { offset: 5.2, width: 0.4, height: 0.6 }),
      element("ceilingBeam", bottom.id, {
        offset: 2.8,
        width: 0.4,
        height: 0.6,
      }),
    ];
    const regions = ceilingRegions(elements, solved, 2.7);
    expect(regions.map((row) => row.code)).toEqual([
      "C1",
      "C2",
      "C3",
      "C4",
      "C5",
      "C6",
    ]);
    // 右側の梁と壁の間（x 5.6〜8）にも区画がある
    expect(regions.map((row) => row.area)).toEqual([
      6.72, 6.72, 6.72, 6.72, 6.72, 6.72,
    ]);
    expect(regions.every((row) => row.height === 2.7)).toBe(true);
    // 下がり天井が無いので、高さの入れ先は区画そのもの（覚えた高さ）
    expect(regions.every((row) => row.elementIds.length === 0)).toBe(true);

    // C6（右下…右上の区画）だけ天井高さを2.4にする
    const target = regions[5];
    const heights = noteRegionHeight([], target, 0.3);
    expect(heights).toHaveLength(1);
    expect(heights[0].drop).toBe(0.3);
    const noted = ceilingRegions(elements, solved, 2.7, false, false, heights);
    expect(noted.map((row) => row.height)).toEqual([
      2.7, 2.7, 2.7, 2.7, 2.7, 2.4,
    ]);
    // ほかの区画・梁型の行は変わらない
    expect(noted.slice(0, 5).map((row) => row.area)).toEqual(
      regions.slice(0, 5).map((row) => row.area),
    );
    // 空にすると元に戻る（0は「部屋と同じ高さ」として覚える）
    expect(noteRegionHeight(heights, noted[5], null)).toEqual([]);
    expect(
      noteRegionHeight(heights, noted[5], 0).map((row) => row.drop),
    ).toEqual([0]);
    // 別の区画に入れても、その区画の分だけが足される
    const two = noteRegionHeight(heights, noted[0], 0.2);
    expect(two).toHaveLength(2);
    expect(
      ceilingRegions(elements, solved, 2.7, false, false, two).map(
        (row) => row.height,
      ),
    ).toEqual([2.5, 2.7, 2.7, 2.7, 2.7, 2.4]);

    // 保存形式（ceilingCodesJson）は昔の「移動だけ」の形も読める
    expect(parseCeilingCodes(JSON.stringify({ moves: {}, heights }))).toEqual({
      moves: {},
      heights,
    });
    expect(parseCeilingCodes(JSON.stringify({ a: { x: 1, y: 2 } }))).toEqual({
      moves: { a: { x: 1, y: 2 } },
      heights: [],
    });
    expect(parseCeilingCodes("x")).toEqual({ moves: {}, heights: [] });
  });

  it("下がり天井で下がる区画も、区画ごとに別の天井高さを入れられる（隣は連動しない）", () => {
    // 8×6の部屋。下壁沿いの下がり天井（離れ2.0・H0.77）を、縦の天井付梁型（x 3.8〜4.2・H0.77）がまたぐ
    // → 下がり天井側2つ（左右）・残りの天井2つ（左右）。梁底は同じ深さでも区画にしない
    const solved = solveShape(rectangleShape(8, 6));
    const left = solved.edges[3];
    const bottom = solved.edges[0];
    const lowered = element("dropCeiling", bottom.id, {
      offset: 2,
      height: 0.77,
    });
    const elements = [
      element("ceilingBeam", left.id, {
        offset: 3.8,
        width: 0.4,
        height: 0.77,
      }),
      lowered,
    ];
    const regions = ceilingRegions(elements, solved, 3.77, false, true);
    expect(regions.map((row) => [row.code, row.drop, row.area])).toEqual([
      ["C1", 0.77, 7.6],
      ["C2", 0.77, 7.6],
      ["C3", 0, 15.2],
      ["C4", 0, 15.2],
    ]);
    expect(regions[0].elementIds).toEqual([lowered.id]);
    expect(regions[1].elementIds).toEqual([lowered.id]);

    // 下がり天井の右側（C2）だけ 3.67（下がり0.10）、上の天井の左（C3）だけ 3.0（下がり0.77）にする
    let heights = noteRegionHeight([], regions[1], 0.1);
    heights = noteRegionHeight(heights, regions[2], 0.77);
    const noted = ceilingRegions(elements, solved, 3.77, false, true, heights);
    expect(noted.map((row) => [row.code, row.height])).toEqual([
      ["C1", 3],
      ["C2", 3.67],
      ["C3", 3],
      ["C4", 3.77],
    ]);
    // 下がり天井の行のＨは変えていない（左側C1は行のＨのまま）
    expect(lowered.height).toBe(0.77);
    // 下がる側に部屋と同じ高さ（下がり0）を入れると、その区画だけ元の高さに戻る
    const flat = noteRegionHeight(heights, noted[0], 0);
    expect(
      ceilingRegions(elements, solved, 3.77, false, true, flat).map(
        (row) => row.height,
      ),
    ).toEqual([3.77, 3.67, 3, 3.77]);
    // 空欄にすると行のＨ（既定）に戻る
    const back = noteRegionHeight(flat, noted[1], null);
    expect(
      ceilingRegions(elements, solved, 3.77, false, true, back).map(
        (row) => row.height,
      ),
    ).toEqual([3.77, 3, 3, 3.77]);
    // 見付面積SAも区画ごとの高さで数える。右側の段差は 3.77−3.67＝0.10、
    // 左側は両側とも3.0なので段差なし（線も消える）
    const quantities = ceilingQuantities(elements, solved, 3.77, heights);
    expect(quantities.totals.dropCeilingArea).toBe(0.38);
    expect(quantities.dropCeilingByHeight).toEqual([
      { drop: 0.1, length: 3.8 },
    ]);
    // 境目の線も同じ高さで見る：左（3.0と3.0）は同じ区画になり線は出ず、右は段差0.10の実線だけ
    expect(
      ceilingBoundaries(elements, solved, 3.77, false, heights).map((row) => [
        row.length,
        row.step,
        row.solid,
      ]),
    ).toEqual([[3.8, 0.1, true]]);
    // back：左は 3.77 と 3.0、右は 3.0 と 3.77 → 両側とも段差0.77
    expect(
      ceilingQuantities(elements, solved, 3.77, back).totals.dropCeilingArea,
    ).toBe(2 * (Math.round(3.8 * 0.77 * 100) / 100));
  });

  it("下がり天井より高い（Ｈが浅い）梁型は下がり天井の区画を分けない", () => {
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.6,
    });
    const shallow = element("wallBeam", solved.edges[1].id, {
      width: 0.5,
      height: 0.3,
    });
    const regions = ceilingRegions([drop, shallow], solved, 2.7);
    // 下がり天井（壁から壁まで4.00×1.00）と、残りの天井（梁底3.50×0.50を除く）
    expect(regions.map((row) => [row.code, row.drop, row.area])).toEqual([
      ["C1", 0.6, 4],
      ["C2", 0, 7],
    ]);
    // 下がり天井の線は、梁底（2.40）との段差0.30の所も含めて壁まで
    const boundaries = ceilingBoundaries([drop, shallow], solved, 2.7);
    expect(boundaries.map((row) => [row.length, row.step])).toEqual([
      [3.5, 0.6],
      [0.5, 0.3],
    ]);
  });

  it("L型でも下がり天井の線で区画を2つに分ける", () => {
    const solved = solveShape(lShape(6, 5, 2, 2));
    const wall = solved.edges[3]; // 欠き取りの縦壁（この壁に沿う下がり天井）
    const regions = ceilingRegions(
      [element("dropCeiling", wall.id, { offset: 1.5, height: 0.4 })],
      solved,
      2.7,
    );
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    expect(regions.map((row) => row.height).sort()).toEqual([2.3, 2.7]);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(26, 6);
  });

  it("高さの違う下がり天井は区画を2つに分ける", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 })],
      solved,
      2.7,
    );
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(12, 6);
  });

  it("区画には天井高さを入れる先（下がり天井の行）が付く", () => {
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.3,
    });
    const regions = ceilingRegions([drop], solved, 2.7);
    // 壁側（下がる側）の区画は、その下がり天井の行へ高さを入れる
    const lowered = regions.filter((row) => row.elementIds.length > 0);
    expect(lowered).toHaveLength(1);
    expect(lowered[0].elementIds).toEqual([drop.id]);
    // 下がっていない側の区画にも、ふちの下がり天井が付く（そちらにも高さを入れられる）
    const other = regions.filter((row) => row.elementIds.length === 0);
    expect(other).toHaveLength(1);
    expect(other[0].boundaryIds).toEqual([drop.id]);
  });

  it("Ｈ高さが空の下がり天井は、高さが決まるまで区画を分ける", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [element("dropCeiling", solved.edges[0].id, { offset: 1 })],
      solved,
      2.7,
    );
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
  });

  it("同じ高さ（下がり0）を入れると隣とひと続きになり、線も引かない", () => {
    const solved = shape();
    const same = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0,
    });
    const regions = ceilingRegions([same], solved, 2.7);
    expect(regions.map((row) => row.code)).toEqual(["C1"]);
    expect(regions[0].height).toBe(2.7);
    // 線は図に残す（天井を分けていない線として薄く出す）
    expect(ceilingLines([same], solved, 2.7).map((line) => line.same)).toEqual([
      true,
    ]);
  });

  it("下がる側を線の向こう側に入れ替えられる", () => {
    const solved = shape();
    const wall = solved.edges[0];
    const near = ceilingRegions(
      [element("dropCeiling", wall.id, { offset: 1, height: 0.3 })],
      solved,
      2.7,
    );
    // 壁側（4×1）が下がる
    expect(near.find((row) => row.drop === 0.3)?.area).toBeCloseTo(4, 6);
    const far = ceilingRegions(
      [
        element("dropCeiling", wall.id, {
          offset: 1,
          height: 0.3,
          inner: true,
        }),
      ],
      solved,
      2.7,
    );
    // 線の向こう側（4×2）が下がる
    expect(far.find((row) => row.drop === 0.3)?.area).toBeCloseTo(8, 6);
  });

  it("梁型の線で下がり天井が短く切れていても、区画は壁まででで分ける", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [
        element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 }),
        // 下がり天井より低い壁付き梁型（下がり天井の線はこの線で切れる）
        element("wallBeam", solved.edges[1].id, { width: 0.2, height: 0.5 }),
      ],
      solved,
      2.7,
    );
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    // 梁底（3.00×0.20）を引いた面積
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(
      11.4,
      6,
    );
  });

  it("下がり天井より浅い梁型は重なる区画の面積から引かない", () => {
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[0].id, {
      offset: 1,
      height: 0.5,
    });
    const beam = element("wallBeam", solved.edges[1].id, {
      width: 0.4,
      height: 0.2,
    });
    const elements = [drop, beam];
    const footprint = beamFootprints(elements, solved, 2.7).find(
      (row) => row.elementId === beam.id,
    );
    const regions = ceilingRegions(elements, solved, 2.7);
    const lowered = regions.find((row) => row.drop === 0.5);

    expect(footprint?.poly).toHaveLength(4);
    expect(Math.min(...footprint!.poly!.map((point) => point.y))).toBe(0);
    expect(Math.max(...footprint!.poly!.map((point) => point.y))).toBe(3);
    expect(lowered?.area).toBe(4);
  });

  it("天井面積（CA）は梁型の梁底の分を引く", () => {
    const solved = shape();
    const beams = [
      element("wallBeam", solved.edges[0].id, { width: 0.2, height: 0.4 }),
      element("ceilingBeam", solved.edges[1].id, { offset: 1, width: 0.3 }),
    ];
    // 引くのは梁底だけ（壁付き4.00×0.20＋天井付（壁付き梁型で止まって2.80）×0.30）
    const beamArea = beamFootprintArea(beams, solved, 2.7);
    expect(beamArea).toBeCloseTo(4 * 0.2 + 2.8 * 0.3, 6);
    const quantities = roomQuantities(solved, 2.7, [], undefined, beamArea);
    expect(quantities.floorArea).toBe(12);
    expect(quantities.ceilingArea).toBe(10.36);
  });

  it("番号は区画の中（外まわりの線から離れたところ）に出す", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 })],
      solved,
      2.7,
    );
    const wide = regions.find((row) => row.drop === 0);
    expect(wide?.center.y).toBeGreaterThan(1);
    expect(wide?.center.y).toBeLessThan(3);
    expect(wide?.center.x).toBeGreaterThan(0.5);
    expect(wide?.center.x).toBeLessThan(3.5);
  });
});

describe("天井の区画は高さの種類ごとにまとめる", () => {
  it("離れていても同じ高さなら1つの番号にし、番号は離れた所にも出す", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [
        element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 }),
        element("dropCeiling", solved.edges[2].id, { offset: 1, height: 0.3 }),
      ],
      solved,
      2.7,
      true,
    );

    // 高さは2種類（2.40の下がり天井と2.70の天井）＝2行
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    const dropped = regions.find((row) => row.height === 2.4);
    expect(dropped?.parts).toHaveLength(2);
    // 離れている2か所それぞれに番号を出す
    expect(dropped?.centers).toHaveLength(2);
    expect(dropped?.area).toBeCloseTo(8, 6);
    expect(regions.find((row) => row.height === 2.7)?.centers).toHaveLength(1);
  });

  it("まとめないときは、離れた同じ高さの区画は別の番号にする", () => {
    const solved = shape();
    const regions = ceilingRegions(
      [
        element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 }),
        element("dropCeiling", solved.edges[2].id, { offset: 1, height: 0.3 }),
      ],
      solved,
      2.7,
    );

    expect(regions.map((row) => row.code)).toEqual(["C1", "C2", "C3"]);
  });
});

describe("区画の境目の線", () => {
  it("高さが違う所は実線、同じ高さの所は線を引かない", () => {
    const solved = shape();
    const dropped = ceilingBoundaries(
      [element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0.3 })],
      solved,
      2.7,
    );
    expect(dropped).toHaveLength(1);
    expect(dropped[0].solid).toBe(true);
    expect(dropped[0].length).toBeCloseTo(4, 6);

    const same = ceilingBoundaries(
      [element("dropCeiling", solved.edges[0].id, { offset: 1, height: 0 })],
      solved,
      2.7,
    );
    expect(same).toHaveLength(0);
  });

  it("Ｈ高さが空の下がり天井にも線を引く（高さが決まるまで）", () => {
    const solved = shape();
    const lines = ceilingBoundaries(
      [element("dropCeiling", solved.edges[0].id, { offset: 1 })],
      solved,
      2.7,
    );
    expect(lines).toHaveLength(1);
  });

  it("下がり天井の長さは段差になっている所だけ、面積は段差の見付で出す", () => {
    // 4×3の部屋。右の壁から1m入った所で下がる（区画は1×3）
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[1].id, {
      offset: 1,
      height: 0.5,
    });
    const result = ceilingQuantities([drop], solved, 2.7);
    expect(result.items[0].length).toBe(3);
    // 見付＝長さ3×段差0.5
    expect(result.items[0].area).toBe(1.5);
    // 高さを部屋と同じ（下がり0）にすると段差がないので長さも面積も出ない
    const flat = ceilingQuantities([{ ...drop, height: 0 }], solved, 2.7);
    expect(flat.totals.dropCeilingLength).toBe(0);
    expect(flat.totals.dropCeilingArea).toBe(0);
  });

  it("Ｈが空の下がり天井の側の区画（高さ未定）に既定と同じ高さを入れても、その区画の高さとして残る", () => {
    // 実際の部屋（凹凸のある形）で、左壁沿いのＨ空欄の下がり天井の側に C3（小さな帯）と C7 ができる
    const solved = solveShape({
      edges: [
        edge("E", 7.84),
        edge("S", 2.6),
        edge("W", 0.6),
        edge("S", 2.5),
        edge("W", 1.24),
        edge("N", 0.69),
        edge("W", 0.93),
        edge("S", 0.69),
        edge("W", 2.89),
        edge("N", 0.72),
        edge("W", 0.5),
        edge("W", 0.91),
        edge("S", 0.72),
        edge("W", 3.75),
        edge("N", 0.69),
        edge("W", 0.84),
        edge("N", 2.51),
        edge("E", 2.58),
        edge("N", 1.6),
        edge("E", 1.24),
        edge("N", 0.3),
      ],
    });
    const e = solved.edges;
    const elements: CeilingElement[] = [
      element("ceilingBeam", e[1].id, {
        width: 0.8,
        height: 1.07,
        offset: 1.3,
      }),
      element("dropCeiling", e[0].id, { height: 0.67, offset: 0.91 }),
      element("ceilingBeam", e[1].id, {
        width: 0.9,
        height: 0.62,
        offset: 5.55,
      }),
      element("wallBeam", e[16].id, { width: 0.84, height: 1.07, offset: 0 }),
      element("dropCeiling", e[16].id, { height: null, offset: 2.85 }),
      element("wallBeam", e[4].id, { width: 0.2, height: 1.07, offset: 0 }),
      element("wallBeam", e[8].id, { width: 0.2, height: 1.07, offset: 0 }),
      element("wallBeam", e[13].id, { width: 0.2, height: 1.07, offset: 0 }),
    ];
    const before = ceilingRegions(elements, solved, 3.77, false, true);
    expect(before.map((row) => [row.code, row.height, row.area])).toEqual([
      ["C1", 3.1, 5.82],
      ["C2", 3.1, 1.18],
      ["C3", null, 0.16],
      ["C4", 3.77, 3.81],
      ["C5", 3.77, 9.09],
      ["C6", 3.77, 13.03],
      ["C7", null, 6.3],
    ]);
    // 既定と同じ下がり（C3は0.67、C7は0）を入れても、高さ未定ではなくなる
    const c3 = before.find((row) => row.code === "C3")!;
    const c7 = before.find((row) => row.code === "C7")!;
    let heights = noteRegionHeight([], c3, c3.drop);
    heights = noteRegionHeight(heights, c7, c7.drop);
    const after = ceilingRegions(elements, solved, 3.77, false, true, heights);
    expect(after.map((row) => [row.code, row.height])).toEqual([
      ["C1", 3.1],
      ["C2", 3.1],
      ["C3", 3.1],
      ["C4", 3.77],
      ["C5", 3.77],
      ["C6", 3.77],
      ["C7", 3.77],
    ]);
    // 通常表示（同じ高さの隣をまとめる）でも C3・C7 の値は残る
    const merged = ceilingRegions(
      elements,
      solved,
      3.77,
      false,
      false,
      heights,
    );
    expect(merged.every((row) => row.height !== null)).toBe(true);
  });

  it("壁に沿わない自由線でも下がり天井を引き、区画を2つに分ける", () => {
    const solved = shape();
    const free = element("dropCeiling", null, {
      height: 0.5,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0 }, // (0,0)
        b: { edgeId: solved.edges[1].id, rate: 1 }, // (4,3)
      },
    });
    // (0,0)→(4,3) の対角線が1本引ける
    expect(
      ceilingLines([free], solved, 2.7)
        .filter((line) => line.elementId === free.id)
        .map((line) => line.length),
    ).toEqual([5]);
    const regions = ceilingRegions([free], solved, 2.7);
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    expect(regions.map((row) => row.drop).sort()).toEqual([0, 0.5]);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(12, 6);
    // 下がる側は ①→② の左側（この対角線では左下の三角、面積6）
    expect(regions.find((row) => row.drop === 0.5)?.area).toBeCloseTo(6, 6);
    // 段差の長さ・面積も段差が出来た所で数える
    const result = ceilingQuantities([free], solved, 2.7);
    expect(result.totals.dropCeilingLength).toBe(5);
    expect(result.totals.dropCeilingArea).toBe(2.5);
  });

  it("自由線の下がる側は「向き」で反対にできる", () => {
    const solved = shape();
    const free = {
      a: { edgeId: solved.edges[0].id, rate: 0 }, // (0,0)
      b: { edgeId: solved.edges[1].id, rate: 1 / 3 }, // (4,1)
    };
    const left = ceilingRegions(
      [element("dropCeiling", null, { height: 0.3, free })],
      solved,
      2.7,
    );
    // ①→② の左側（下の大きい方、面積10）が下がる
    expect(left.find((row) => row.drop === 0.3)?.area).toBeCloseTo(10, 6);
    const right = ceilingRegions(
      [
        element("dropCeiling", null, {
          height: 0.3,
          inner: true,
          free,
        }),
      ],
      solved,
      2.7,
    );
    // 反対側（右上の三角、面積2）が下がる
    expect(right.find((row) => row.drop === 0.3)?.area).toBeCloseTo(2, 6);
  });

  it("凹形の部屋では、自由線は部屋の内側の区間だけ引く", () => {
    const solved = solveShape(lShape(6, 5, 2, 2));
    const free = element("dropCeiling", null, {
      height: 0.5,
      free: {
        a: { edgeId: solved.edges[1].id, rate: 2 / 3 }, // (6,2)
        b: { edgeId: solved.edges[4].id, rate: 0.5 }, // (2,5)
      },
    });
    // 線は欠き取りの所で切れて、部屋の内側の2本になる（5/3 と 2.5）
    expect(
      ceilingLines([free], solved, 2.7)
        .filter((line) => line.elementId === free.id)
        .map((line) => line.length),
    ).toEqual([1.67, 2.5]);
    // 下がる側（①→②の左側）の区画も分かれる
    const regions = ceilingRegions([free], solved, 2.7);
    expect(regions.some((row) => row.drop === 0.5)).toBe(true);
  });

  it("折れ点を付けた自由線はL字で引けて、下がる側の区画が1つに分かれる", () => {
    const solved = shape();
    const free = element("dropCeiling", null, {
      height: 0.3,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.5 }, // (2,0)
        via: [{ x: 2, y: 1.5 }],
        b: { edgeId: solved.edges[1].id, rate: 0.5 }, // (4,1.5)
      },
    });
    // L字が (2,0)→(2,1.5)→(4,1.5) の2本の線分（1.5m＋2m）で引ける
    expect(
      ceilingLines([free], solved, 2.7)
        .filter((line) => line.elementId === free.id)
        .map((line) => line.length)
        .sort((left, right) => left - right),
    ).toEqual([1.5, 2]);
    const regions = ceilingRegions([free], solved, 2.7);
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    // 下がる側は最初の線分 (2,0)→(2,1.5) の左側（①→② の左側＝直線と同じルール）＝大きい方の区画
    expect(regions.find((row) => row.drop === 0.3)?.area).toBeCloseTo(9, 6);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(12, 6);
    // 下がり天井の長さ・見付面積はL字まるごと（3.5m）で数える
    const result = ceilingQuantities([free], solved, 2.7);
    expect(result.totals.dropCeilingLength).toBe(3.5);
    expect(result.totals.dropCeilingArea).toBeCloseTo(1.05, 6);
  });

  it("折れ点を2つ付けた自由線はコの字でも1本になる", () => {
    const solved = shape();
    const free = element("dropCeiling", null, {
      height: 0.3,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.25 }, // (1,0)
        via: [
          { x: 1, y: 2 },
          { x: 3, y: 2 },
        ],
        b: { edgeId: solved.edges[0].id, rate: 0.75 }, // (3,0)
      },
    });
    // コの字は3本の線分（2mずつ）
    expect(
      ceilingLines([free], solved, 2.7)
        .filter((line) => line.elementId === free.id)
        .map((line) => line.length),
    ).toEqual([2, 2, 2]);
    const regions = ceilingRegions([free], solved, 2.7);
    // 下がる側は最初の線分 (1,0)→(1,2) の左側＝コの字の外側（残り8㎡）
    expect(regions.find((row) => row.drop === 0.3)?.area).toBeCloseTo(8, 6);
    const result = ceilingQuantities([free], solved, 2.7);
    expect(result.totals.dropCeilingLength).toBe(6);
  });

  it("自由線は「分ける」対象にならない", () => {
    const solved = shape();
    const free = element("dropCeiling", null, {
      height: 0.5,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0 },
        b: { edgeId: solved.edges[2].id, rate: 0 },
      },
    });
    expect(splitDropCeiling(free, [free], solved, 2.7)).toBeNull();
  });
});

describe("低い天井の区画に面している壁の壁高さ", () => {
  it("まるごと低い区画に面する壁は区画の高さ、分かれる壁は長さで重み付け", () => {
    const solved = shape();
    // 右の壁(e2)に沿って2mの所に下がり天井 → 右側2×3の区画が2.0に下がる
    const elements = [
      element("dropCeiling", solved.edges[1].id, { offset: 2, height: 1.0 }),
    ];
    const heights = wallEdgeHeights(elements, solved, 3.0);
    // 右の壁はまるごと低い区画に面するので2.0
    expect(heights.get(solved.edges[1].id)).toBe(2.0);
    // 上・下の壁は4mのうち2mが低い区画に面するので重み付けで2.5
    expect(heights.get(solved.edges[0].id)).toBe(2.5);
    expect(heights.get(solved.edges[2].id)).toBe(2.5);
    // 左の壁は高い区画にまるごと面するので部屋の天井高さのまま
    expect(heights.has(solved.edges[3].id)).toBe(false);
    // 壁面積は面する区画の高さを長さで合わせて計算
    const quantities = roomQuantities(solved, 3.0, [], undefined, 0, heights);
    // 上4×2.5＋右3×2.0＋下4×2.5＋左3×3.0 = 35
    expect(quantities.wallArea).toBe(35);
    // 壁ごとの記号も同じ高さ（WA2は右の壁）
    const symbols = roomSymbols(solved, 3.0, [], undefined, 0, heights);
    expect(symbols.find((row) => row.symbol === "WA2")?.value).toBe(6);
    expect(symbols.find((row) => row.symbol === "WA1")?.value).toBe(10);
  });

  it("壁に付く梁型がある壁は梁底（取りつく天井高さ−Ｈ）の高さになる", () => {
    const solved = shape();
    // 右の壁にＨ0.6の壁付き梁型 → その壁の高さは 3.0−0.6 = 2.4
    const elements = [
      element("wallBeam", solved.edges[1].id, { width: 0.15, height: 0.6 }),
    ];
    const heights = wallEdgeHeights(elements, solved, 3.0);
    expect(heights.get(solved.edges[1].id)).toBe(2.4);
    // 梁型の無い壁は部屋の天井高さのまま
    expect(heights.has(solved.edges[0].id)).toBe(false);
    // 壁面積も梁底の高さで計算（右の壁だけ2.4）
    const quantities = roomQuantities(solved, 3.0, [], undefined, 0, heights);
    expect(quantities.wallArea).toBe(40.2);
  });

  it("Ｈも範囲の天井高さも空の梁型は壁の高さを変えない", () => {
    const solved = shape();
    const heights = wallEdgeHeights(
      [element("wallBeam", solved.edges[1].id, {})],
      solved,
      3.0,
    );
    expect(heights.size).toBe(0);
  });

  it("下がった天井に取りつく梁型は、その天井からＨ分だけ壁を下げる", () => {
    const solved = shape();
    // 右の壁から2mの所に下がり天井（区画2.0）＋右の壁にＨ0.6の壁付き梁型
    const elements = [
      element("dropCeiling", solved.edges[1].id, { offset: 2, height: 1.0 }),
      element("wallBeam", solved.edges[1].id, { height: 0.6 }),
    ];
    const heights = wallEdgeHeights(elements, solved, 3.0);
    // 梁の取りつく天井は下がった2.0。壁面は梁底（2.0−0.6＝1.4）まで
    expect(heights.get(solved.edges[1].id)).toBe(1.4);
  });

  it("下がり天井が無い部屋ではいつもどおり", () => {
    const solved = shape();
    const heights = wallEdgeHeights([], solved, 3.0);
    expect(heights.size).toBe(0);
  });

  it("区画一覧で入力した高い区画の高さを壁と梁型に反映する", () => {
    const solved = solveShape({
      edges: [
        edge("E", 1.97, "opening"),
        edge("S", 0.46),
        edge("S", 1.03, "opening"),
        edge("S", 4.2),
        edge("W", 4.11),
        edge("N", 2.39),
        edge("W", 0.38),
        edge("N", 0.96),
        edge("E", 1.85),
        edge("S", 0.15),
        edge("E", 1.08, "column"),
        edge("N", 0.95, "column"),
        edge("W", 0.41),
        edge("N", 1.54),
      ],
    });
    const edges = solved.edges;
    const elements = [
      element("wallBeam", null, { width: 0.5, height: 1.2 }),
      element("wallBeam", edges[13].id, { width: 0.3 }),
      element("dropCeiling", edges[0].id, { offset: 1.8, length: 1.56 }),
    ];
    const c1 = ceilingRegions(elements, solved, 2.7).find(
      (region) => region.code === "C1",
    )!;
    expect(c1.area).toBe(2.98);
    const heights = noteRegionHeight([], c1, -1.28);
    const edgeHeights = wallEdgeHeights(elements, solved, 2.7, heights);

    expect(
      edges
        .map((row, index) => ({
          no: index + 1,
          height: edgeHeights.get(row.id),
        }))
        .filter((row) => row.height !== undefined),
    ).toEqual([
      { no: 1, height: 3.98 },
      { no: 2, height: 3.98 },
      { no: 3, height: 3.98 },
      { no: 4, height: 2.79 },
      { no: 12, height: 3.05 },
      { no: 13, height: 3.98 },
      { no: 14, height: 3.98 },
    ]);
    expect(edges.slice(4, 11).every((row) => !edgeHeights.has(row.id))).toBe(
      true,
    );

    const quantities = roomQuantities(
      solved,
      2.7,
      [],
      undefined,
      0,
      edgeHeights,
    );
    expect(quantities.wallArea).toBe(47.88);
    expect(quantities.columnArea).toBe(5.81);
    const ceiling = ceilingQuantities(elements, solved, 2.7, heights);
    expect(ceiling.items[1].baseHeight).toBe(3.98);
    expect(ceiling.items[0].baseHeight).toBe(2.7);
  });

  it("高い区画と通常区画に面する壁の高さを長さで重み付けする", () => {
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[1].id, {
      offset: 2,
      height: null,
    });
    const right = ceilingRegions([drop], solved, 3.0).find(
      (region) => region.center.x > 2.5,
    )!;
    const heights = noteRegionHeight([], right, -1.0);
    const edgeHeights = wallEdgeHeights([drop], solved, 3.0, heights);

    expect(edgeHeights.get(solved.edges[1].id)).toBe(4.0);
    expect(edgeHeights.get(solved.edges[0].id)).toBe(3.5);
    expect(edgeHeights.get(solved.edges[2].id)).toBe(3.5);
    expect(edgeHeights.has(solved.edges[3].id)).toBe(false);
  });

  it("高い区画に付く壁梁型は高い取りつく天井からＨを引く", () => {
    const solved = shape();
    const drop = element("dropCeiling", solved.edges[1].id, {
      offset: 2,
      height: null,
    });
    const right = ceilingRegions([drop], solved, 3.0).find(
      (region) => region.center.x > 2.5,
    )!;
    const heights = noteRegionHeight([], right, -1.0);
    const beam = element("wallBeam", solved.edges[1].id, {
      width: 0.15,
      height: 0.6,
    });
    const elements = [drop, beam];
    const edgeHeights = wallEdgeHeights(elements, solved, 3.0, heights);

    expect(edgeHeights.get(solved.edges[1].id)).toBe(3.4);
    expect(
      ceilingQuantities(elements, solved, 3.0, heights).items[1].baseHeight,
    ).toBe(4.0);
  });

  it("壁高さを手で入れた辺は形の計算でもその値を持つ", () => {
    const solved = solveShape({
      edges: [
        edge("E", 4),
        { ...edge("S", 3), height: 2.0 },
        edge("W", 4),
        edge("N", 3),
      ],
    });
    expect(solved.edges[1].height).toBe(2.0);
    expect(solved.edges[0].height).toBeUndefined();
  });

  it("柱の辺も区画の高さを拾い、手入力の高さは柱面積HAに効く", () => {
    // 下の辺を柱にした4×3。右の壁に沿って2mの所に下がり天井
    const solved = solveShape({
      edges: [edge("E", 4), edge("S", 3), edge("W", 4, "column"), edge("N", 3)],
    });
    const elements = [
      element("dropCeiling", solved.edges[1].id, { offset: 2, height: 1.0 }),
    ];
    const heights = wallEdgeHeights(elements, solved, 3.0);
    // 柱の辺は4mのうち2mが低い区画に面するので重み付けで2.5
    expect(heights.get(solved.edges[2].id)).toBe(2.5);
    const quantities = roomQuantities(solved, 3.0, [], undefined, 0, heights);
    expect(quantities.columnArea).toBe(10);
    const symbols = roomSymbols(solved, 3.0, [], undefined, 0, heights);
    expect(symbols.find((row) => row.symbol === "HA1")?.value).toBe(10);
    // 手で入れた高さはそのまま柱面積に効く
    const manual = new Map(heights);
    manual.set(solved.edges[2].id, 2.2);
    expect(
      roomQuantities(solved, 3.0, [], undefined, 0, manual).columnArea,
    ).toBe(8.8);
  });
});

describe("手入力の辺高さ", () => {
  it("天井高さが空でも全ての壁に高さがあればWAを計算し、建具面積を引く", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape({
      ...shape,
      edges: shape.edges.map((row, index) => ({
        ...row,
        height: [1, 2, 3, 4][index],
      })),
    });
    const fittings = [
      {
        symbol: "AW1",
        multiplier: 1,
        area: 1.2,
        baseboardDeduction: 0,
        edgeId: solved.edges[0].id,
      },
    ];

    const quantities = roomQuantities(solved, null, fittings);
    const symbols = roomSymbols(solved, null, fittings);
    const wallSymbol = (symbol: string) =>
      symbols.find((row) => row.symbol === symbol)?.value;

    expect(quantities.wallArea).toBe(32.8);
    expect(wallSymbol("WA")).toBe(32.8);
    expect(wallSymbol("WA1")).toBe(2.8);
    expect(
      roomQuantities(
        solved,
        null,
        fittings,
        undefined,
        0,
        new Map([[solved.edges[0].id, 9]]),
      ).wallArea,
    ).toBe(32.8);
  });

  it("測定した壁に高さが無いとWAを出さない", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape({
      ...shape,
      edges: shape.edges.map((row, index) =>
        index < 3 ? { ...row, height: 2 } : row,
      ),
    });
    const symbols = roomSymbols(solved, null);

    expect(roomQuantities(solved, null).wallArea).toBeNull();
    expect(symbols.find((row) => row.symbol === "WA")?.value).toBeNull();
    expect(symbols.find((row) => row.symbol === "WA4")?.value).toBeNull();
  });

  it("天井高さがあれば未入力辺は補い、手入力の壁高さを優先する", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape({
      ...shape,
      edges: shape.edges.map((row, index) =>
        index === 0 ? { ...row, height: 1.5 } : row,
      ),
    });
    const quantities = roomQuantities(solved, 3);
    const symbols = roomSymbols(solved, 3);

    expect(quantities.wallArea).toBe(36);
    expect(symbols.find((row) => row.symbol === "WA1")?.value).toBe(6);
  });

  it("曲面壁・柱の辺は天井高さが空でも手入力の高さで面積を出す", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape({
      ...shape,
      edges: shape.edges.map((row, index) =>
        index === 0
          ? { ...row, kind: "curve" as const, height: 2 }
          : index === 1
            ? { ...row, kind: "column" as const, height: 1.5 }
            : row,
      ),
    });
    const quantities = roomQuantities(solved, null);
    const symbols = roomSymbols(solved, null);

    expect(quantities.curveArea).toBe(8);
    expect(quantities.columnArea).toBe(4.5);
    expect(symbols.find((row) => row.symbol === "RWA")?.value).toBe(8);
    expect(symbols.find((row) => row.symbol === "HA1")?.value).toBe(4.5);
  });

  it("壁種の独立柱は天井高さが空なら壁面積を未確定にする", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape({
      ...shape,
      edges: shape.edges.map((row) => ({ ...row, height: 2 })),
      columns: [freeColumn(1, 1, 0.3, 0.3, "wall")],
    });

    expect(roomQuantities(solved, null).wallArea).toBeNull();
  });

  it("測定した壁が無く天井高さも空ならWAは未確定のまま", () => {
    const shape = rectangleShape(4, 3);
    const solved = solveShape({
      ...shape,
      edges: shape.edges.map((row) => ({ ...row, kind: "opening" as const })),
    });

    expect(roomQuantities(solved, null).wallArea).toBeNull();
  });
});

describe("独立柱に付く自由線", () => {
  it("自由線の端は独立柱の真ん中に付けられる（柱が消えたら辺の上に戻る）", () => {
    const solved = solveShape({
      ...rectangleShape(4, 3),
      columns: [
        { id: "col-a", x: 1, y: 1.5, width: 0.3, depth: 0.3 },
        { id: "col-b", x: 3, y: 1.5, width: 0.3, depth: 0.3 },
      ],
    });
    const free = element("dropCeiling", null, {
      height: 0.5,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.25, columnId: "col-a" },
        b: { edgeId: solved.edges[2].id, rate: 0.75, columnId: "col-b" },
      },
    });
    // 柱の真ん中（1,1.5）→（3,1.5）の2m線が引ける
    expect(
      ceilingLines([free], solved, 2.7)
        .filter((line) => line.elementId === free.id)
        .map((line) => line.length),
    ).toEqual([2]);
    // 柱が消えたら、控えてある辺の上の位置（1,0）→（1,3）に戻る
    const noCols = { ...solved, columns: [] };
    expect(
      ceilingLines([free], noCols, 2.7)
        .filter((line) => line.elementId === free.id)
        .map((line) => line.length),
    ).toEqual([3]);
  });

  it("自由線を天井付梁型に変えると、柱〜柱の間に帯2本の梁型が引けて数量が出る", () => {
    const solved = solveShape({
      ...rectangleShape(4, 3),
      columns: [
        { id: "col-a", x: 1, y: 1.5, width: 0.3, depth: 0.3 },
        { id: "col-b", x: 3, y: 1.5, width: 0.3, depth: 0.3 },
      ],
    });
    const beam = element("ceilingBeam", null, {
      width: 0.3,
      offset: 0,
      height: 0.4,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.25, columnId: "col-a" },
        b: { edgeId: solved.edges[2].id, rate: 0.75, columnId: "col-b" },
      },
    });
    const lines = ceilingLines([beam], solved, 2.7).filter(
      (line) => line.elementId === beam.id,
    );
    // 帯の両側の2本（離れ0 と 離れ＋Ｗ0.30）、各2m
    expect(lines.map((line) => [line.no, line.length])).toEqual([
      [0, 2],
      [1, 2],
    ]);
    // BL長さは見えている1本目の長さ、BA面積は 長さ×（Ｗ＋Ｈ×2）＝2×(0.3+0.8)
    const result = ceilingQuantities([beam], solved, 2.7);
    expect(result.totals.ceilingBeamLength).toBe(2);
    expect(result.totals.ceilingBeamArea).toBeCloseTo(2.2, 6);
  });

  it("自由線の梁型が通る帯は天井の区画から梁底分が引かれる", () => {
    const solved = shape();
    // 壁から壁まで通る天井付梁型（区画を2つに分ける）
    const beam = element("ceilingBeam", null, {
      width: 0.4,
      offset: 0,
      height: 0.4,
      free: {
        a: { edgeId: solved.edges[3].id, rate: 0.5 }, // (0,1.5)
        b: { edgeId: solved.edges[1].id, rate: 0.5 }, // (4,1.5)
      },
    });
    const regions = ceilingRegions([beam], solved, 2.7);
    // 梁底の帯（4×0.40＝1.6㎡）は天井ではないので区画から外れ、上下の2区画（10.4㎡）に分かれる
    expect(regions.map((row) => row.code)).toEqual(["C1", "C2"]);
    expect(regions.reduce((sum, row) => sum + row.area, 0)).toBeCloseTo(
      10.4,
      6,
    );
  });
});

describe("梁型に付く自由線", () => {
  it("自由線の端はすでに引いた梁型の線の真ん中に付けられる（梁型が消えたら辺の上に戻る）", () => {
    const solved = shape();
    const beam = element("wallBeam", solved.edges[0].id, { width: 0.4 });
    // 線の真ん中（帯の中央）に付く点を、クリックした所から求める
    const center = elementCenterline(beam, solved, [beam]);
    expect(center).not.toBeNull();
    const mid = pointOnPath(center!, 0.5)!;
    const hit = beamAttachPoint(beam, solved, [beam], {
      x: mid.x + 0.01,
      y: mid.y + 0.01,
    });
    expect(hit).not.toBeNull();
    expect(hit!.rate).toBeCloseTo(0.5, 1);
    // その点を端点に持つ自由線の解決は梁型の線の真ん中
    const anchor = {
      edgeId: solved.edges[3].id,
      rate: 0.5,
      elementId: beam.id,
      elementRate: hit!.rate,
    };
    const resolved = resolveCeilingAnchor(anchor, solved, [beam]);
    expect(resolved).not.toBeNull();
    // 押した所にいちばん近い、線の真ん中の上の点に付く
    expect(resolved!.x).toBeCloseTo(hit!.point.x, 6);
    expect(resolved!.y).toBeCloseTo(hit!.point.y, 6);
    // 梁型が消えたら、控えてある辺の上の位置に戻る
    expect(resolveCeilingAnchor(anchor, solved, [])).toEqual({
      x: 0,
      y: 1.5,
    });
  });

  it("梁型〜辺の間に天井付梁型が引けて帯2本の線が出る", () => {
    const solved = shape();
    // 先に引いた壁付き梁型（上辺沿い）
    const first = element("wallBeam", solved.edges[0].id, { width: 0.4 });
    const center = elementCenterline(first, solved, [first]);
    const mid = pointOnPath(center!, 0.5)!;
    // その線の真ん中から、向かい側の下辺へ天井付梁型
    const second = element("ceilingBeam", null, {
      width: 0.3,
      offset: -0.15,
      height: 0.4,
      free: {
        a: {
          edgeId: solved.edges[0].id,
          rate: 0.5,
          elementId: first.id,
          elementRate: 0.5,
        },
        b: { edgeId: solved.edges[2].id, rate: 0.5 },
      },
    });
    const lines = ceilingLines([first, second], solved, 2.7).filter(
      (line) => line.elementId === second.id,
    );
    // 帯の両側の2本が出る（線の真ん中から下辺の真ん中まで、長さは2本とも同じ）
    expect(lines.length).toBe(2);
    expect(lines[0].length).toBeCloseTo(lines[1].length, 6);
    // 先の梁型を消しても、辺の上の位置へ戻って線は残る（上辺の真ん中→下辺の真ん中）
    const fallback = ceilingLines([second], solved, 2.7).filter(
      (line) => line.elementId === second.id,
    );
    expect(fallback.length).toBe(2);
    expect(fallback[0].length).toBeCloseTo(3, 1);
    expect(mid).not.toBeNull();
  });

  it("梁型どうしが互いを指していても、辺の上の位置に戻って止まる", () => {
    const solved = shape();
    // 互いの線の真ん中を端点にする2本の自由線（循環）— 解決はループせず辺の上に戻る
    const first = element("dropCeiling", null, {
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.25 },
        b: {
          edgeId: solved.edges[2].id,
          rate: 0.5,
          elementId: "b-id",
          elementRate: 0.5,
        },
      },
    });
    const second = {
      ...element("dropCeiling", null, {}),
      id: "b-id",
      free: {
        a: { edgeId: solved.edges[1].id, rate: 0.5 },
        b: {
          edgeId: solved.edges[3].id,
          rate: 0.5,
          elementId: first.id,
          elementRate: 0.5,
        },
      },
    };
    const lines = ceilingLines([first, second], solved, 2.7);
    // どちらも辺の上の位置で線が出る（無限ループしない）
    expect(lines.filter((line) => line.elementId === first.id).length).toBe(1);
    expect(lines.filter((line) => line.elementId === second.id).length).toBe(1);
  });
});

describe("部屋の反転で一緒に裏返す", () => {
  it("自由線の端点・折れ点・下がる側が形と一緒に裏返る", () => {
    const room = rectangleShape(4, 3);
    const solved = solveShape(room); // 4×3 の四角
    const free = element("dropCeiling", null, {
      height: 0.3,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.5 }, // (2,0)
        via: [{ x: 2, y: 1.5 }],
        b: { edgeId: solved.edges[1].id, rate: 0.5 }, // (4,1.5)
      },
    });
    const before = ceilingRegions([free], solved, 2.7);
    const flippedShape = solveShape(mirrorShape(room, "x"));
    const mirrored = mirrorCeiling(
      [free],
      { moves: {}, heights: [] },
      solved,
      "x",
    );
    const after = ceilingRegions(mirrored.ceiling, flippedShape, 2.7);
    // 下がる側の区画面積・区画数が変わらない（形と線が揃って裏返った証拠）
    expect(after.map((row) => row.drop).sort()).toEqual(
      before.map((row) => row.drop).sort(),
    );
    expect(after.find((row) => row.drop === 0.3)?.area).toBeCloseTo(
      before.find((row) => row.drop === 0.3)?.area ?? -1,
      6,
    );
    // 辺の上の位置は反対側から測る（0.5→0.5、0→1）
    expect(mirrored.ceiling[0].free?.a.rate).toBe(0.5);
    expect(mirrored.ceiling[0].free?.via?.[0]).toEqual({ x: -2, y: 1.5 });
    // 進行方向の左右が入れ替わるので下がる側の指定も反対になる
    expect(mirrored.ceiling[0].inner).toBe(true);
    // 2回反転すれば線の引き方が元に戻る
    const back = mirrorCeiling(
      mirrored.ceiling,
      { moves: {}, heights: [] },
      flippedShape,
      "x",
    );
    expect(back.ceiling[0].inner).toBe(false);
    expect(back.ceiling[0].free?.a.rate).toBe(0.5);
    expect(back.ceiling[0].free?.via?.[0]).toEqual({ x: 2, y: 1.5 });
  });

  it("辺に沿う範囲・C番号の位置・区画高さの点も裏返る", () => {
    const room = rectangleShape(4, 3);
    const solved = solveShape(room);
    const drop = element("dropCeiling", solved.edges[0].id, {
      height: 0.4,
      range: { from: 0.5, to: 3 },
    });
    const codes = {
      moves: { C2: { x: 0.5, y: -0.2 } },
      heights: [{ at: { x: 2, y: 1 }, drop: 0.5 }],
    };
    const flippedShape = solveShape(mirrorShape(room, "x"));
    const mirrored = mirrorCeiling([drop], codes, solved, "x");
    // 壁4mの上の0.5〜3mは、反対側から測ると1〜3.5m（4−3〜4−0.5）
    expect(mirrored.ceiling[0].range).toEqual({ from: 1, to: 3.5 });
    expect(mirrored.codes.moves.C2).toEqual({ x: -0.5, y: -0.2 });
    expect(mirrored.codes.heights[0].at).toEqual({ x: -2, y: 1 });
    // 上下反転なら y が変わる
    const solvedY = solveShape(mirrorShape(room, "y"));
    const mirroredY = mirrorCeiling([drop], codes, solved, "y");
    expect(mirroredY.ceiling[0].range).toEqual({ from: 1, to: 3.5 });
    expect(mirroredY.codes.moves.C2).toEqual({ x: 0.5, y: 0.2 });
    expect(flippedShape.edges.length).toBe(4);
    expect(solvedY.edges.length).toBe(4);
  });
});

describe("図形の縮尺合わせで一緒に伸び縮みする", () => {
  it("自由線の折れ点・C番号のずらし・区画高さの点は同じ倍率、辺の上の位置と実寸はそのまま", () => {
    const room = rectangleShape(4, 3);
    const solved = solveShape(room);
    const free = element("dropCeiling", null, {
      height: 0.3,
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.5 },
        via: [{ x: 2, y: 1.5 }],
        b: { edgeId: solved.edges[1].id, rate: 0.5 },
      },
      offset: 0.45,
    });
    const wallBeam = element("wallBeam", solved.edges[0].id, {
      width: 0.4,
      range: { from: 0.5, to: 3 },
    });
    const codes = {
      moves: { C2: { x: 0.5, y: -0.2 } },
      heights: [{ at: { x: 2, y: 1 }, drop: 0.5 }],
    };
    const grown = scaleCeiling([free, wallBeam], codes, 2);
    // 図の中の位置は2倍
    expect(grown.ceiling[0].free?.via?.[0]).toEqual({ x: 4, y: 3 });
    expect(grown.codes.moves.C2).toEqual({ x: 1, y: -0.4 });
    expect(grown.codes.heights[0].at).toEqual({ x: 4, y: 2 });
    // 辺の上の位置（割合）と実寸の入力値はそのまま
    expect(grown.ceiling[0].free?.a.rate).toBe(0.5);
    expect(grown.ceiling[0].offset).toBe(0.45);
    expect(grown.ceiling[1].width).toBe(0.4);
    expect(grown.ceiling[1].range).toEqual({ from: 0.5, to: 3 });
  });

  it("図形のずれだけ自由線・C番号・天井区画の位置を動かす", () => {
    const solved = shape();
    const free = element("dropCeiling", null, {
      free: {
        a: { edgeId: solved.edges[0].id, rate: 0.25 },
        b: { edgeId: solved.edges[1].id, rate: 0.75 },
        via: [{ x: 2, y: 1.5 }],
      },
      range: { from: 0.5, to: 3 },
    });
    const wallBeam = element("wallBeam", solved.edges[0].id, { width: 0.4 });
    const elements = [free, wallBeam];
    const codes = {
      moves: { C2: { x: 0.5, y: -0.2 } },
      heights: [{ at: { x: 2, y: 1 }, drop: 0.5 }],
    };
    const shifted = shiftCeiling(elements, codes, -0.5, 0.25);

    expect(shifted.ceiling[0].free?.via).toEqual([{ x: 1.5, y: 1.75 }]);
    expect(shifted.ceiling[0].free?.a).toEqual(free.free?.a);
    expect(shifted.ceiling[0].free?.b).toEqual(free.free?.b);
    expect(shifted.ceiling[0].range).toEqual(free.range);
    expect(shifted.ceiling[1]).toBe(wallBeam);
    expect(shifted.codes.moves.C2).toEqual({ x: 0, y: 0.05 });
    expect(shifted.codes.heights[0].at).toEqual({ x: 1.5, y: 1.25 });
  });

  it("ずれが0なら同じ天井とコードを返す", () => {
    const elements = [element("wallBeam", null, {})];
    const codes = { moves: {}, heights: [] };
    const shifted = shiftCeiling(elements, codes, 0, 0);

    expect(shifted.ceiling).toBe(elements);
    expect(shifted.codes).toBe(codes);
  });
});
