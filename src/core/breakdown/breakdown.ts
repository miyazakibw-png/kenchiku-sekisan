/**
 * 内訳書。
 * 集計書兼工事マスターの明細を、提出先の書式に合わせて変換転記する。
 * 3層目＝工種科目の見出し、4層目＝その科目の明細。
 */

/** 内訳書の書式 */
export const BREAKDOWN_LAYOUT = {
  /** 2段1行（画面・印刷の基準） */
  twoLine: 1,
  /** 1段（名称は 部位＋半角スペース＋名称） */
  oneLine: 2,
  /** エクセル転記用（2段のまま1行に掃き出す） */
  excel: 3,
  /** 2段2行（集計書のまま。上段と下段を別の行にする） */
  twoRow: 4,
} as const;

/** 名称欄の作り方 */
export const NAME_PATTERN = {
  /** そのまま */
  asIs: 1,
  /** 部位＋半角スペース＋名称 */
  withPart: 2,
  /** 部位＋半角「：」＋名称 */
  withPartColon: 3,
  /** 部位＋全角「：」＋名称 */
  withPartFullColon: 4,
} as const;

/**
 * 名称欄の設定どおりに部位と名称をつなぐ。
 * 「そのまま」のときは null（つなげず上下に分けて出す）。
 */
function joinPartAndName(
  partName: string,
  name: string,
  namePattern: number,
): string | null {
  const separator =
    namePattern === NAME_PATTERN.withPart
      ? " "
      : namePattern === NAME_PATTERN.withPartColon
        ? ":"
        : namePattern === NAME_PATTERN.withPartFullColon
          ? "："
          : null;
  if (separator === null) return null;
  return partName === "" ? name : `${partName}${separator}${name}`.trim();
}

export interface TextReplacement {
  from: string;
  to: string;
}

/** 基本部位のタイトル行（部位番号が「始まり」以上の範囲の前へ出す文字） */
export interface PartTitle {
  /** 範囲の始まりの部位番号（次の始まり未満までがこの範囲） */
  from: number;
  /** 出す文字（「＜床＞」のようにそのまま出る） */
  title: string;
}

export interface BreakdownSettings {
  layout: number;
  namePattern: number;
  /** 名称（下段）の文字幅 half:半角 full:全角 raw:そのまま */
  nameWidth: string;
  /** 摘要（上段・下段）の文字幅 half / full / raw */
  descriptionCharWidth: string;
  /** 摘要を折り返す文字幅（全角2・半角1。0は折り返さない） */
  descriptionWidth: number;
  /** 数量の丸め：閾値1以上→桁数1、閾値2以上→桁数2、それ未満→桁数3 */
  roundThreshold1: number;
  roundDecimals1: number;
  roundThreshold2: number;
  roundDecimals2: number;
  roundDecimals3: number;
  /** 工種科目の並び（科目ID） */
  subjectOrder: number[];
  /** 摘要の文字置き換え */
  replacements: TextReplacement[];
  /** 単位の並び（集計書から抜き出す） */
  unitOrder: string[];
  /** 単位の置き換え（変更後が空なら集計書の単位のまま） */
  unitReplacements: TextReplacement[];
  /** 基本部位のタイトル行を出すかどうか（設定の表は残したまま出し入れできる） */
  partTitlesOn: boolean;
  /** エクセル掃き出しをページで区切らず続けて出すか */
  continuousPages: boolean;
  /** 基本部位のタイトル行（部位番号の範囲→出す文字。空なら出さない） */
  partTitles: PartTitle[];
  /** エクセル掃き出し：1ページ目の明細数（タイトル行を含む） */
  detailsPerPage: number;
  /** エクセル掃き出し：2ページ目以降の明細数（タイトル行が無い分） */
  detailsPerPageLater: number;
}

export const DEFAULT_BREAKDOWN_SETTINGS: BreakdownSettings = {
  layout: BREAKDOWN_LAYOUT.twoLine,
  namePattern: NAME_PATTERN.asIs,
  nameWidth: "raw",
  descriptionCharWidth: "raw",
  descriptionWidth: 0,
  roundThreshold1: 100,
  roundDecimals1: 0,
  roundThreshold2: 0,
  roundDecimals2: 1,
  roundDecimals3: 2,
  subjectOrder: [],
  replacements: [],
  unitOrder: [],
  unitReplacements: [],
  partTitlesOn: false,
  continuousPages: false,
  partTitles: [
    { from: 10, title: "＜床＞" },
    { from: 20, title: "＜巾木＞" },
    { from: 30, title: "＜壁＞" },
    { from: 40, title: "＜柱型＞" },
    { from: 50, title: "＜梁型＞" },
    { from: 60, title: "＜天井＞" },
    { from: 70, title: "＜その他＞" },
  ],
  detailsPerPage: 17,
  detailsPerPageLater: 16,
};

/** 内訳書の行の種類 */
export type BreakdownRowKind =
  "subject" | "title" | "detail" | "note" | "blank";

/** 内訳書の1行（画面の1明細＝2段1行） */
export interface BreakdownRow {
  rowKind: BreakdownRowKind;
  subjectId: number | null;
  subjectName: string;
  /** 集計書兼工事マスターの明細（数量根拠を追うため） */
  masterKey: string;
  aggregateItemId: number | null;
  partName: string;
  nameUpper: string;
  nameLower: string;
  descriptionUpper: string;
  descriptionLower: string;
  quantity: number | null;
  unit: string;
  unitPrice: number | null;
  amount: number | null;
  remarksUpper: string;
  remarksLower: string;
  /** 取り消し線（1＝この明細は無いものとして比較に出す。無い欄は0と同じ） */
  struck?: number;
  /** 科目の小計として自動で足した行（エクセル出力ではページの最後の行へ出す） */
  subtotal?: boolean;
  wrap?:
    | ""
    | "upper"
    | "lower"
    | "fill"
    | "pair"
    | "keepUpper"
    | "keepLower";
  wrapGlue?: string;
  wrapUpper?: BreakdownRow["wrap"];
  wrapGlueUpper?: string;
  wrapUpperSource?: string;
  wrapOrder?: number;
  wrapOrderUpper?: number;
}

/** 内訳書へ転記する集計書兼工事マスターの明細 */
export interface BreakdownSourceItem {
  id: number | null;
  masterKey: string;
  subjectId: number | null;
  /** 部位Ⅰ（集計書ではタイトル行になる） */
  part1: string;
  /** 部位Ⅱ（集計書では＜＞の見出し行になる） */
  part2?: string;
  /** 明細用部位の番号（基本部位のタイトル行を出す範囲の判断に使う） */
  partNumber: number | null;
  partName: string;
  name: string;
  descriptionUpper: string;
  descriptionLower: string;
  quantity: number;
  unit: string;
  remarksUpper: string;
  remarksLower: string;
}

export interface BreakdownSubject {
  id: number;
  name: string;
  displayOrder: number;
}

const FULL_WIDTH_OFFSET = 0xfee0;

export function textWidth(value: string): number {
  let width = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    width +=
      codePoint <= 0x7e || (codePoint >= 0xff61 && codePoint <= 0xff9f)
        ? 1
        : 2;
  }
  return width;
}

export function splitDescription(
  text: string,
  width: number,
): { text: string; glue: string }[] {
  if (!Number.isFinite(width) || width <= 0 || textWidth(text) <= width)
    return [{ text, glue: "" }];

  const chunks: { text: string; glue: string }[] = [];
  let remaining = Array.from(text);
  let glue = "";
  while (remaining.length > 0) {
    const rest = remaining.join("");
    if (textWidth(rest) <= width) {
      chunks.push({ text: rest, glue });
      break;
    }

    let prefixWidth = 0;
    let lastSpace = -1;
    remaining.forEach((character, index) => {
      if (
        index > 0 &&
        prefixWidth <= width &&
        (character === " " || character === "　")
      ) {
        lastSpace = index;
      }
      prefixWidth += textWidth(character);
    });

    if (lastSpace > 0) {
      chunks.push({ text: remaining.slice(0, lastSpace).join(""), glue });
      glue = remaining[lastSpace];
      remaining = remaining.slice(lastSpace + 1);
      continue;
    }

    let cut = 0;
    let usedWidth = 0;
    for (const character of remaining) {
      const characterWidth = textWidth(character);
      if (cut > 0 && usedWidth + characterWidth > width) break;
      usedWidth += characterWidth;
      cut += 1;
    }
    if (cut === 0) cut = 1;
    chunks.push({ text: remaining.slice(0, cut).join(""), glue });
    remaining = remaining.slice(cut);
    glue = "";
  }
  return chunks.length > 0 ? chunks : [{ text, glue: "" }];
}

/** 半角カタカナ→全角カタカナ（濁点・半濁点は1文字にまとめる） */
const KANA_TO_FULL: Record<string, string> = {
  ｶﾞ: "ガ",
  ｷﾞ: "ギ",
  ｸﾞ: "グ",
  ｹﾞ: "ゲ",
  ｺﾞ: "ゴ",
  ｻﾞ: "ザ",
  ｼﾞ: "ジ",
  ｽﾞ: "ズ",
  ｾﾞ: "ゼ",
  ｿﾞ: "ゾ",
  ﾀﾞ: "ダ",
  ﾁﾞ: "ヂ",
  ﾂﾞ: "ヅ",
  ﾃﾞ: "デ",
  ﾄﾞ: "ド",
  ﾊﾞ: "バ",
  ﾋﾞ: "ビ",
  ﾌﾞ: "ブ",
  ﾍﾞ: "ベ",
  ﾎﾞ: "ボ",
  ﾊﾟ: "パ",
  ﾋﾟ: "ピ",
  ﾌﾟ: "プ",
  ﾍﾟ: "ペ",
  ﾎﾟ: "ポ",
  ｳﾞ: "ヴ",
  ｱ: "ア",
  ｲ: "イ",
  ｳ: "ウ",
  ｴ: "エ",
  ｵ: "オ",
  ｶ: "カ",
  ｷ: "キ",
  ｸ: "ク",
  ｹ: "ケ",
  ｺ: "コ",
  ｻ: "サ",
  ｼ: "シ",
  ｽ: "ス",
  ｾ: "セ",
  ｿ: "ソ",
  ﾀ: "タ",
  ﾁ: "チ",
  ﾂ: "ツ",
  ﾃ: "テ",
  ﾄ: "ト",
  ﾅ: "ナ",
  ﾆ: "ニ",
  ﾇ: "ヌ",
  ﾈ: "ネ",
  ﾉ: "ノ",
  ﾊ: "ハ",
  ﾋ: "ヒ",
  ﾌ: "フ",
  ﾍ: "ヘ",
  ﾎ: "ホ",
  ﾏ: "マ",
  ﾐ: "ミ",
  ﾑ: "ム",
  ﾒ: "メ",
  ﾓ: "モ",
  ﾔ: "ヤ",
  ﾕ: "ユ",
  ﾖ: "ヨ",
  ﾗ: "ラ",
  ﾘ: "リ",
  ﾙ: "ル",
  ﾚ: "レ",
  ﾛ: "ロ",
  ﾜ: "ワ",
  ｦ: "ヲ",
  ﾝ: "ン",
  ｧ: "ァ",
  ｨ: "ィ",
  ｩ: "ゥ",
  ｪ: "ェ",
  ｫ: "ォ",
  ｬ: "ャ",
  ｭ: "ュ",
  ｮ: "ョ",
  ｯ: "ッ",
  ｰ: "ー",
  "｡": "。",
  "､": "、",
  "｢": "「",
  "｣": "」",
  "･": "・",
  ﾞ: "゛",
  ﾟ: "゜",
};

const KANA_TO_HALF: Record<string, string> = Object.fromEntries(
  Object.entries(KANA_TO_FULL).map(([half, full]) => [full, half]),
);

/** 半角の英数記号・カタカナを全角にする */
export function toFullWidth(value: string): string {
  const kana = value.replace(
    /[ｦ-ﾟ][ﾞﾟ]?/g,
    (char) => KANA_TO_FULL[char] ?? KANA_TO_FULL[char[0]] ?? char,
  );
  return kana.replace(/[!-~]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) + FULL_WIDTH_OFFSET),
  );
}

/** 全角の英数記号・カタカナを半角にする */
export function toHalfWidth(value: string): string {
  const ascii = value.replace(/[！-～]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - FULL_WIDTH_OFFSET),
  );
  return ascii.replace(
    /[ァ-ヶー。、「」・゛゜]/g,
    (char) => KANA_TO_HALF[char] ?? char,
  );
}

function applyWidth(value: string, nameWidth: string): string {
  if (nameWidth === "half") return toHalfWidth(value);
  if (nameWidth === "full") return toFullWidth(value);
  return value;
}

/** 摘要などの文字を置き換える（* → ✕ など） */
export function applyReplacements(
  value: string,
  replacements: readonly TextReplacement[],
): string {
  return replacements.reduce(
    (text, rule) =>
      rule.from === "" ? text : text.split(rule.from).join(rule.to),
    value,
  );
}

/** 単位を提出先の表記へ置き換える（設定が無ければそのまま） */
export function replaceUnit(
  unit: string,
  replacements: readonly TextReplacement[],
): string {
  const rule = replacements.find(
    (row) => row.from === unit && row.to.trim() !== "",
  );
  return rule ? rule.to : unit;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * 数量の表示丸め。
 * 100以上は整数、100未満は小数1桁。ただしその桁で0になる場合は数字が出る桁まで下げる。
 */
export function roundQuantity(
  value: number,
  settings: BreakdownSettings,
): number {
  const absolute = Math.abs(value);
  let decimals = settings.roundDecimals3;
  if (absolute >= settings.roundThreshold1) decimals = settings.roundDecimals1;
  else if (absolute >= settings.roundThreshold2)
    decimals = settings.roundDecimals2;

  let rounded = roundTo(value, decimals);
  while (rounded === 0 && value !== 0 && decimals < 6) {
    decimals += 1;
    rounded = roundTo(value, decimals);
  }
  return rounded;
}

function emptyRow(kind: BreakdownRowKind): BreakdownRow {
  return {
    rowKind: kind,
    subjectId: null,
    subjectName: "",
    masterKey: "",
    aggregateItemId: null,
    partName: "",
    nameUpper: "",
    nameLower: "",
    descriptionUpper: "",
    descriptionLower: "",
    quantity: null,
    unit: "",
    unitPrice: null,
    amount: null,
    remarksUpper: "",
    remarksLower: "",
  };
}

/**
 * 2段のうち内訳書に載せる方（主）と、次の明細へ送る方（従）に分ける。
 * 数量・単位がある明細は下段が主、無い明細は上段が主。
 */
function splitTwoLines(
  upper: string,
  lower: string,
  hasQuantity: boolean,
): { primary: string; overflow: string } {
  if (hasQuantity) return { primary: lower, overflow: upper };
  return { primary: upper, overflow: lower };
}

function subjectSortKey(
  subject: BreakdownSubject | undefined,
  subjectId: number | null,
  order: readonly number[],
): number {
  if (subjectId === null) return Number.MAX_SAFE_INTEGER;
  const index = order.indexOf(subjectId);
  if (index >= 0) return index;
  return order.length + (subject?.displayOrder ?? subjectId);
}

/**
 * 金額欄に出す金額。
 * 直接入力があればそれを使い、無ければ数量×単価を出す。
 */
export function amountOf(row: {
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
}): number | null {
  if (row.amount !== null) return row.amount;
  if (row.quantity !== null && row.unitPrice !== null) {
    return row.quantity * row.unitPrice;
  }
  return null;
}

/**
 * 金額が入った科目の終わりに「小計」行を足す。
 * 画面では直接入力した金額か数量×単価を使い、科目ごとの合計金額を次の科目の前へ出す。
 */
export function withSubjectSubtotals(
  rows: readonly BreakdownRow[],
): BreakdownRow[] {
  const next: BreakdownRow[] = [];
  let total = 0;
  let has = false;
  let inGroup = false;
  let subjectId: number | null = null;
  const flush = (): void => {
    if (inGroup && has) {
      const subtotal = emptyRow("detail");
      subtotal.nameLower = "小計";
      subtotal.amount = total;
      subtotal.subtotal = true;
      subtotal.subjectId = subjectId;
      next.push(subtotal);
    }
    total = 0;
    has = false;
  };
  rows.forEach((row) => {
    if (row.rowKind === "subject") {
      flush();
      // 科目の見出しだけでなく、部屋別・部位別のまとめの見出しでも小計を出す
      inGroup = true;
      subjectId = row.subjectId;
      next.push(row);
      return;
    }
    if (inGroup && amountOf(row) !== null) {
      total += amountOf(row) ?? 0;
      has = true;
    }
    next.push(row);
  });
  flush();
  return next;
}

/**
 * 部位番号がどの範囲に入るか調べ、出すタイトル文字を返す。
 * 範囲は「始まり以上・次の始まり未満」。部位番号が無い・どの範囲にも入らないときは null。
 */
export function partTitleOf(
  partNumber: number | null,
  partTitles: readonly PartTitle[],
): string | null {
  if (partNumber === null || !Number.isFinite(partNumber)) return null;
  const whole = Math.floor(partNumber);
  let title: string | null = null;
  let best = Number.NEGATIVE_INFINITY;
  partTitles.forEach((entry) => {
    if (entry.from <= whole && entry.from > best && entry.title !== "") {
      best = entry.from;
      title = entry.title;
    }
  });
  return title;
}

/**
 * 集計書兼工事マスターの明細を内訳書の行に変換する。
 * 工種科目ごとに見出し行を置き、明細を並べる。
 */
export function buildBreakdownRows(
  items: readonly BreakdownSourceItem[],
  subjects: readonly BreakdownSubject[],
  settings: BreakdownSettings,
): BreakdownRow[] {
  const emitSettings =
    settings.descriptionWidth > 0 &&
    settings.layout !== BREAKDOWN_LAYOUT.twoRow
      ? { ...settings, layout: BREAKDOWN_LAYOUT.twoRow }
      : settings;
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  const groups = new Map<number | null, BreakdownSourceItem[]>();
  items.forEach((item) => {
    const found = groups.get(item.subjectId);
    if (found) found.push(item);
    else groups.set(item.subjectId, [item]);
  });

  const sortedSubjects = [...groups.keys()].sort(
    (a, b) =>
      subjectSortKey(
        a === null ? undefined : subjectById.get(a),
        a,
        settings.subjectOrder,
      ) -
      subjectSortKey(
        b === null ? undefined : subjectById.get(b),
        b,
        settings.subjectOrder,
      ),
  );

  const rows: BreakdownRow[] = [];
  sortedSubjects.forEach((subjectId) => {
    const subject = subjectId === null ? undefined : subjectById.get(subjectId);
    const heading = emptyRow("subject");
    heading.subjectId = subjectId;
    heading.subjectName = subject?.name ?? "（科目なし）";
    heading.nameUpper = heading.subjectName;
    rows.push(heading);

    appendGroupRows(
      rows,
      groups.get(subjectId) ?? [],
      () => subjectId,
      heading.subjectName,
      emitSettings,
      true,
    );
  });
  return settings.descriptionWidth > 0
    ? finishWrappedLayout(
        rows,
        settings.layout,
        settings.descriptionWidth,
        settings.namePattern,
      )
    : rows;
}

/** 部屋別・部位別のまとめから作る内訳書の元（1まとめ分） */
export interface BreakdownGroupSource {
  /** まとめの名前（部屋名・部位Ⅱ名）。見出しに「＜名前＞」と出る */
  name: string;
  items: BreakdownSourceItem[];
}

/**
 * 部屋別・部位別のまとめから内訳書の行を作る。
 * 工種科目の見出しの代わりにまとめの名前（＜部屋名＞など）を見出しにし、
 * 明細はそのまとめの中の並び（集計書と同じく科目・部位順）で出す。
 */
export function buildGroupedBreakdownRows(
  groups: readonly BreakdownGroupSource[],
  settings: BreakdownSettings,
): BreakdownRow[] {
  const emitSettings =
    settings.descriptionWidth > 0 &&
    settings.layout !== BREAKDOWN_LAYOUT.twoRow
      ? { ...settings, layout: BREAKDOWN_LAYOUT.twoRow }
      : settings;
  const rows: BreakdownRow[] = [];
  groups.forEach((group) => {
    const heading = emptyRow("subject");
    heading.subjectName = `＜${group.name}＞`;
    heading.nameUpper = heading.subjectName;
    rows.push(heading);
    appendGroupRows(
      rows,
      group.items,
      (item) => item.subjectId,
      heading.subjectName,
      emitSettings,
      false,
    );
  });
  return settings.descriptionWidth > 0
    ? finishWrappedLayout(
        rows,
        settings.layout,
        settings.descriptionWidth,
        settings.namePattern,
      )
    : rows;
}

/** 見出しの下の明細：部位Ⅰのタイトル行・基本部位のタイトル行を挟んで明細を並べる */
function appendGroupRows(
  rows: BreakdownRow[],
  items: readonly BreakdownSourceItem[],
  subjectIdOf: (item: BreakdownSourceItem) => number | null,
  subjectName: string,
  settings: BreakdownSettings,
  withPart2: boolean,
): void {
  // 集計書兼工事マスターと同じく、部位Ⅰが変わるところへタイトル行を置く
  let part1: string | undefined;
  let part2: string | undefined;
  // 基本部位のタイトル行は部位Ⅰごとに出し直す
  let lastPartTitle: string | null = null;
  items.forEach((item) => {
    const subjectId = subjectIdOf(item);
    if (part1 !== item.part1) {
      part1 = item.part1;
      part2 = undefined;
      lastPartTitle = null;
      if (part1 !== "") {
        const title = emptyRow("title");
        title.subjectId = subjectId;
        title.subjectName = subjectName;
        title.partName = part1;
        title.nameLower = `（${part1}）`;
        rows.push(title);
      }
    }
    if (withPart2) {
      const nextPart2 = item.part2 ?? "";
      if (nextPart2 !== part2) {
        part2 = nextPart2;
        lastPartTitle = null;
        if (part2 !== "") {
          const title = emptyRow("title");
          title.subjectId = subjectId;
          title.subjectName = subjectName;
          title.partName = part2;
          title.nameLower = `＜${part2}＞`;
          rows.push(title);
        }
      }
    }
    const partTitle = settings.partTitlesOn
      ? partTitleOf(item.partNumber, settings.partTitles)
      : null;
    if (partTitle !== null && partTitle !== lastPartTitle) {
      lastPartTitle = partTitle;
      const title = emptyRow("title");
      title.subjectId = subjectId;
      title.subjectName = subjectName;
      title.partName = partTitle;
      title.nameLower = partTitle;
      rows.push(title);
    }
    rows.push(...detailRows(item, subjectId, subjectName, settings));
  });
}

interface BreakdownDetailUnit {
  hasQuantity?: boolean;
  subjectId: number | null;
  subjectName: string;
  masterKey: string;
  aggregateItemId: number | null;
  partName: string;
  name: string;
  descriptionUpper: string;
  descriptionLower: string;
  remarksUpper: string;
  remarksLower: string;
  quantity: number | null;
  unit: string;
  unitPrice: number | null;
  amount: number | null;
  struck?: number;
}

function detailRows(
  item: BreakdownSourceItem,
  subjectId: number | null,
  subjectName: string,
  settings: BreakdownSettings,
): BreakdownRow[] {
  const hasQuantity = item.unit !== "";
  return emitDetailUnit(
    {
      subjectId,
      subjectName,
      hasQuantity,
      masterKey: item.masterKey,
      aggregateItemId: item.id,
      partName: item.partName,
      name: applyWidth(item.name, settings.nameWidth),
      descriptionUpper: applyWidth(
        applyReplacements(item.descriptionUpper, settings.replacements),
        settings.descriptionCharWidth,
      ),
      descriptionLower: applyWidth(
        applyReplacements(item.descriptionLower, settings.replacements),
        settings.descriptionCharWidth,
      ),
      remarksUpper: item.remarksUpper,
      remarksLower: item.remarksLower,
      quantity: hasQuantity ? roundQuantity(item.quantity, settings) : null,
      unit: replaceUnit(item.unit, settings.unitReplacements),
      unitPrice: null,
      amount: null,
    },
    settings.layout,
    settings.namePattern,
    settings.descriptionWidth,
  );
}

function emitDetailUnit(
  unit: BreakdownDetailUnit,
  layout: number,
  namePattern: number,
  descriptionWidth = 0,
): BreakdownRow[] {
  const line = (kind: BreakdownRowKind): BreakdownRow => {
    const row = emptyRow(kind);
    row.subjectId = unit.subjectId;
    row.subjectName = unit.subjectName;
    row.masterKey = unit.masterKey;
    row.aggregateItemId = unit.aggregateItemId;
    row.partName = unit.partName;
    if (unit.struck !== undefined) row.struck = unit.struck;
    return row;
  };
  const joined = joinPartAndName(unit.partName, unit.name, namePattern);

  if (layout === BREAKDOWN_LAYOUT.twoRow || layout === BREAKDOWN_LAYOUT.excel) {
    const upper = line("note");
    upper.descriptionLower = unit.descriptionUpper;
    upper.remarksLower = unit.remarksUpper;

    const lower = line("detail");
    if (joined !== null) lower.nameLower = joined;
    else {
      upper.nameLower = unit.partName;
      lower.nameLower = unit.name;
    }
    lower.descriptionLower = unit.descriptionLower;
    lower.remarksLower = unit.remarksLower;
    lower.quantity = unit.quantity;
    lower.unit = unit.unit;
    lower.unitPrice = unit.unitPrice;
    lower.amount = unit.amount;
    if (layout !== BREAKDOWN_LAYOUT.twoRow || descriptionWidth <= 0) {
      return [upper, lower];
    }

    const upperChunks = splitDescription(
      unit.descriptionUpper,
      descriptionWidth,
    );
    const lowerChunks = splitDescription(
      unit.descriptionLower,
      descriptionWidth,
    );
    const upperOverflows = upperChunks.length > 1;
    const lowerOverflows = lowerChunks.length > 1;
    if (!upperOverflows && !lowerOverflows) return [upper, lower];

    const continuations: {
      text: string;
      glue: string;
      wrap: "upper" | "lower";
    }[] = [];
    if (unit.descriptionLower !== "") {
      lower.descriptionLower = lowerChunks[0].text;
      if (lowerOverflows) {
        lower.wrap = "lower";
        lower.wrapGlue = lowerChunks[0].glue;
        continuations.push(
          ...lowerChunks
            .slice(1)
            .map((chunk) => ({ ...chunk, wrap: "lower" as const })),
        );
      }
      if (upperOverflows) {
        upper.descriptionLower = "";
        continuations.push(
          ...upperChunks.map((chunk) => ({ ...chunk, wrap: "upper" as const })),
        );
      }
    } else if (upperOverflows) {
      upper.descriptionLower = upperChunks[0].text;
      lower.descriptionLower = upperChunks[1].text;
      lower.wrap = "upper";
      lower.wrapGlue = upperChunks[1].glue;
      continuations.push(
        ...upperChunks
          .slice(2)
          .map((chunk) => ({ ...chunk, wrap: "upper" as const })),
      );
    }

    const continuationRows = continuations.map((chunk, index) => {
      const continuation = line(index % 2 === 0 ? "note" : "detail");
      continuation.descriptionLower = chunk.text;
      continuation.wrap = chunk.wrap;
      continuation.wrapGlue = chunk.glue;
      return continuation;
    });
    if (continuationRows.length % 2 === 1) {
      const fill = line(continuationRows.length % 2 === 0 ? "note" : "detail");
      fill.wrap = "fill";
      fill.wrapGlue = "";
      continuationRows.push(fill);
    }
    return [upper, lower, ...continuationRows];
  }

  const hasQuantity = unit.hasQuantity ?? unit.unit !== "";
  const description = splitTwoLines(
    unit.descriptionUpper,
    unit.descriptionLower,
    hasQuantity,
  );
  const remarks = splitTwoLines(
    unit.remarksUpper,
    unit.remarksLower,
    hasQuantity,
  );
  const row = line("detail");
  if (layout === BREAKDOWN_LAYOUT.oneLine || joined !== null) {
    row.nameLower =
      joined ??
      (unit.partName === ""
        ? unit.name
        : `${unit.partName} ${unit.name}`.trim());
  } else {
    row.nameUpper = unit.partName;
    row.nameLower = unit.name;
  }
  row.descriptionLower = description.primary;
  row.remarksLower = remarks.primary;
  row.quantity = unit.quantity;
  row.unit = unit.unit;
  row.unitPrice = unit.unitPrice;
  row.amount = unit.amount;

  const rows = [row];
  if (description.overflow !== "" || remarks.overflow !== "") {
    const extra = line("note");
    extra.partName = "";
    extra.descriptionLower = description.overflow;
    extra.remarksLower = remarks.overflow;
    rows.push(extra);
  }
  return rows;
}

function detailUnitKey(row: BreakdownRow): string | null {
  if (
    row.subtotal === true ||
    (row.rowKind !== "detail" && row.rowKind !== "note") ||
    (row.masterKey === "" && row.aggregateItemId === null)
  )
    return null;
  return JSON.stringify([row.masterKey, row.aggregateItemId]);
}

function compactWrapBlocks<T extends BreakdownRowLike>(
  rows: readonly T[],
  descriptionWidth: number,
): T[] {
  const output: T[] = [];
  const rowAt = (index: number): BreakdownRow => rows[index] as BreakdownRow;
  const unitEnd = (start: number, key: string): number => {
    let end = start + 1;
    while (end < rows.length && detailUnitKey(rowAt(end)) === key) end += 1;
    return end;
  };
  const hasWrap = (row: BreakdownRow): boolean =>
    row.wrap !== undefined && row.wrap !== "";
  const hasQuantity = (unitRows: readonly T[]): boolean =>
    unitRows.some(
      (row) =>
        row.unit !== "" || (row.quantity !== null && row.quantity !== 0),
    );
  const isDescriptionOnly = (unitRows: readonly T[]): boolean =>
    !hasQuantity(unitRows) &&
    unitRows.every((row) => row.nameUpper === "" && row.nameLower === "");
  const rebuildDescriptionOnlyUnit = (unitRows: readonly T[]): T[] => {
    const original = unwrapBreakdownRows(unitRows);
    const upper = original[0];
    const lower = original[1];
    if (upper === undefined || lower === undefined) return [];

    const upperChunks =
      upper.descriptionLower === ""
        ? []
        : splitDescription(upper.descriptionLower, descriptionWidth);
    const lowerChunks =
      lower.descriptionLower === ""
        ? []
        : splitDescription(lower.descriptionLower, descriptionWidth);
    const rebuilt: T[] = [];
    const appendChunk = (
      template: T,
      chunk: { text: string; glue: string },
      rowKind: "note" | "detail",
      wrap: "upper" | "lower" | "keepUpper" | "keepLower",
      remarksLower: string,
    ): void => {
      rebuilt.push(
        {
          ...template,
          rowKind,
          descriptionLower: chunk.text,
          quantity: null,
          unit: "",
          unitPrice: null,
          amount: null,
          remarksLower,
          wrap,
          wrapGlue: chunk.glue,
        } as T,
      );
    };

    upperChunks.forEach((chunk, index) => {
      appendChunk(
        upper,
        chunk,
        "note",
        index === 0 ? "keepUpper" : "upper",
        index === 0 ? upper.remarksLower : "",
      );
    });
    if (upperChunks.length === 0 && upper.remarksLower !== "") {
      appendChunk(
        upper,
        { text: "", glue: "" },
        "note",
        "keepUpper",
        upper.remarksLower,
      );
    }

    lowerChunks.forEach((chunk, index) => {
      appendChunk(
        lower,
        chunk,
        "detail",
        index === 0
          ? upperChunks.length <= 1
            ? "keepLower"
            : "lower"
          : "lower",
        index === 0 ? lower.remarksLower : "",
      );
    });
    if (lowerChunks.length === 0 && lower.remarksLower !== "") {
      appendChunk(
        lower,
        { text: "", glue: "" },
        "detail",
        "keepLower",
        lower.remarksLower,
      );
    }
    return rebuilt;
  };

  let index = 0;
  while (index < rows.length) {
    const key = detailUnitKey(rowAt(index));
    if (key === null) {
      output.push(rows[index]);
      index += 1;
      continue;
    }

    const firstEnd = unitEnd(index, key);
    const firstUnit = rows.slice(index, firstEnd);
    if (!hasQuantity(firstUnit)) {
      if (!firstUnit.some((row) => hasWrap(row as BreakdownRow))) {
        output.push(...firstUnit);
      } else {
        let order = 0;
        output.push(
          ...firstUnit.map((row) => {
            if (row.wrap === "fill") return row;
            order += 1;
            return { ...row, wrapOrder: order } as T;
          }),
        );
      }
      index = firstEnd;
      continue;
    }

    const units: T[][] = [firstUnit];
    let end = firstEnd;
    while (end < rows.length) {
      const nextKey = detailUnitKey(rowAt(end));
      if (nextKey === null) break;
      const nextEnd = unitEnd(end, nextKey);
      const nextUnit = rows.slice(end, nextEnd);
      if (
        nextUnit[0].subjectId !== firstUnit[0].subjectId ||
        !isDescriptionOnly(nextUnit)
      ) {
        break;
      }
      units.push(nextUnit);
      end = nextEnd;
    }

    const block = units.flat();
    if (!block.some((row) => hasWrap(row as BreakdownRow))) {
      output.push(...block);
      index = end;
      continue;
    }

    let offset = 0;
    const compacted = units.flatMap((unitRows, unitIndex) => {
      const compactedUnit =
        unitIndex === 0 ? unitRows : rebuildDescriptionOnlyUnit(unitRows);
      return compactedUnit
        .filter((row) => row.wrap !== "fill")
        .map((row) => {
          const rowKind = offset % 2 === 0 ? "note" : "detail";
          offset += 1;
          return { ...row, rowKind, wrapOrder: offset } as T;
        });
    });

    if (compacted.length % 2 === 1) {
      const lastUnit = units[units.length - 1];
      const source = lastUnit[lastUnit.length - 1];
      const fill = {
        ...source,
        ...emptyRow("detail"),
        subjectId: source.subjectId,
        subjectName: source.subjectName,
        masterKey: source.masterKey,
        aggregateItemId: source.aggregateItemId,
        partName: source.partName,
        struck: source.struck,
        wrap: "fill",
        wrapGlue: "",
      } as T;
      compacted.push(fill);
    }

    output.push(...compacted);
    index = end;
  }
  return output;
}

interface WrapSource {
  subjectId: number | null;
  subjectName: string;
  masterKey: string;
  aggregateItemId: number | null;
  partName: string;
  nameLower: string;
  lowerNameLower?: string;
  struck?: number;
}

function wrapSource(row: BreakdownRow): WrapSource {
  return {
    subjectId: row.subjectId,
    subjectName: row.subjectName,
    masterKey: row.masterKey,
    aggregateItemId: row.aggregateItemId,
    partName: row.partName,
    nameLower: row.nameLower,
    struck: row.struck,
  };
}

function sourceKey(source: WrapSource): string {
  return JSON.stringify([source.masterKey, source.aggregateItemId]);
}

function canonicalWrap(row: BreakdownRow): NonNullable<BreakdownRow["wrap"]> {
  return row.wrap !== undefined && row.wrap !== ""
    ? row.wrap
    : row.rowKind === "note"
      ? "keepUpper"
      : "keepLower";
}

function withoutUpperLineMetadata<T extends BreakdownRowLike>(row: T): T {
  const copy = { ...row } as Record<string, unknown>;
  delete copy.wrapUpper;
  delete copy.wrapGlueUpper;
  delete copy.wrapUpperSource;
  delete copy.wrapOrderUpper;
  return copy as T;
}

function foldOneLineRows<T extends BreakdownRowLike>(
  rows: readonly T[],
  namePattern: number,
  preserveTwoLineNames = false,
): T[] {
  const output: T[] = [];
  const rowAt = (index: number): BreakdownRow => rows[index] as BreakdownRow;
  const unitEnd = (start: number, key: string): number => {
    let end = start + 1;
    while (end < rows.length && detailUnitKey(rowAt(end)) === key) end += 1;
    return end;
  };
  let index = 0;
  while (index < rows.length) {
    const key = detailUnitKey(rowAt(index));
    if (key === null) {
      output.push(rows[index]);
      index += 1;
      continue;
    }

    const group = rows.slice(index, unitEnd(index, key));
    const quantityIndex = group.findIndex(
      (row) => row.unit !== "" || (row.quantity !== null && row.quantity !== 0),
    );
    if (quantityIndex >= 0) {
      const quantityRow = group[quantityIndex] as BreakdownRow;
      const partName =
        group.find(
          (row) =>
            row.rowKind === "note" && row.nameLower !== "",
        )?.nameLower ?? quantityRow.partName;
      const rawName =
        group.find((row) => row.rowKind === "detail")?.nameLower ??
        quantityRow.nameLower;
      const name =
        namePattern === NAME_PATTERN.asIs
          ? rawName
          : stripPartName(rawName, partName);
      const patternedName = joinPartAndName(partName, name, namePattern);
      const joined =
        patternedName ??
        (partName === "" ? name : `${partName} ${name}`.trim());
      const upperSource = {
        ...wrapSource(group[0] as BreakdownRow),
        lowerNameLower:
          group.find((row) => row.rowKind === "detail")?.nameLower ?? "",
      };
      const quantityOutput = {
        ...withoutUpperLineMetadata(quantityRow as T),
        rowKind: "detail",
        nameUpper:
          preserveTwoLineNames && patternedName === null ? partName : "",
        nameLower:
          preserveTwoLineNames && patternedName === null ? name : joined,
        wrapUpperSource: JSON.stringify(upperSource),
        wrap: canonicalWrap(quantityRow),
        wrapGlue: quantityRow.wrapGlue ?? "",
      } as T;
      output.push(quantityOutput);
      group.forEach((row, rowIndex) => {
        const source = row as BreakdownRow;
        if (
          rowIndex === quantityIndex ||
          source.wrap === "fill" ||
          (source.descriptionLower === "" && source.remarksLower === "")
        )
          return;
        output.push({
          ...withoutUpperLineMetadata(row),
          rowKind: "note",
          nameUpper: "",
          nameLower: "",
          ...(preserveTwoLineNames ? { partName: "" } : {}),
          quantity: null,
          unit: "",
          unitPrice: null,
          amount: null,
          wrap: canonicalWrap(source),
          wrapGlue: source.wrapGlue ?? "",
        } as T);
      });
    } else {
      const partName =
        group.find(
          (candidate) =>
            candidate.rowKind === "note" && candidate.nameLower !== "",
        )?.nameLower ?? (group[0] as BreakdownRow).partName;
      const rawName =
        group.find((candidate) => candidate.rowKind === "detail")?.nameLower ??
        (group[0] as BreakdownRow).nameLower;
      const name =
        namePattern === NAME_PATTERN.asIs
          ? rawName
          : stripPartName(rawName, partName);
      const patternedName = joinPartAndName(partName, name, namePattern);
      const joined =
        patternedName ??
        (partName === "" ? name : `${partName} ${name}`.trim());
      const upperSource = {
        ...wrapSource(group[0] as BreakdownRow),
        lowerNameLower:
          group.find((candidate) => candidate.rowKind === "detail")
            ?.nameLower ?? "",
      };
      let first = true;
      group.forEach((row) => {
        const source = row as BreakdownRow;
        if (
          source.wrap === "fill" ||
          (!first &&
            source.descriptionLower === "" &&
            source.remarksLower === "")
        )
          return;
        const folded = {
          ...withoutUpperLineMetadata(row),
          rowKind: first ? "detail" : "note",
          ...(preserveTwoLineNames && !first ? { partName: "" } : {}),
          nameUpper:
            first && preserveTwoLineNames && patternedName === null
              ? partName
              : "",
          nameLower:
            first && preserveTwoLineNames && patternedName === null
              ? name
              : first
                ? joined
                : "",
          ...(first ? { wrapUpperSource: JSON.stringify(upperSource) } : {}),
          wrap: canonicalWrap(source),
          wrapGlue: source.wrapGlue ?? "",
        } as T;
        output.push(folded);
        first = false;
      });
    }
    index += group.length;
  }
  return output;
}

function finishWrappedLayout<T extends BreakdownRowLike>(
  rows: readonly T[],
  layout: number,
  descriptionWidth: number,
  namePattern: number = NAME_PATTERN.asIs,
): T[] {
  const canonical = compactWrapBlocks(rows, descriptionWidth);
  if (layout === BREAKDOWN_LAYOUT.twoLine)
    return foldOneLineRows(canonical, namePattern, true);
  if (layout === BREAKDOWN_LAYOUT.oneLine)
    return foldOneLineRows(canonical, namePattern);
  return canonical;
}

function stripPartName(text: string, partName: string): string {
  const part = partName.trim();
  if (part === "") return text;
  if (text.trim() === part) return "";
  const prefixes = [" ", ":", "："].map((separator) => `${part}${separator}`);
  let rest = text;
  for (;;) {
    const prefix = prefixes.find((candidate) => rest.startsWith(candidate));
    if (prefix === undefined) return rest;
    rest = rest.slice(prefix.length);
  }
}

type BreakdownRowLike = Omit<
  BreakdownRow,
  | "rowKind"
  | "wrap"
  | "wrapGlue"
  | "wrapUpper"
  | "wrapGlueUpper"
  | "wrapUpperSource"
> & {
  rowKind: string;
  wrap?: string;
  wrapGlue?: string;
  wrapUpper?: string;
  wrapGlueUpper?: string;
  wrapUpperSource?: string;
  wrapOrder?: number;
  wrapOrderUpper?: number;
};

/** 比較のとき、確定回の明細にも今の文字の設定（置き換え・単位・名称や摘要の全角半角）を当てる。保存してある行は変えない */
export function applyTextSettingsToRows<T extends BreakdownRowLike>(
  rows: readonly T[],
  settings: {
    replacements: readonly TextReplacement[];
    unitReplacements: readonly TextReplacement[];
    nameWidth: string;
    descriptionCharWidth: string;
  },
): T[] {
  const applyNameWidth = (value: string, partName: string): string => {
    if (partName === "" || !value.includes(partName)) {
      return applyWidth(value, settings.nameWidth);
    }
    return value
      .split(partName)
      .map((part) => applyWidth(part, settings.nameWidth))
      .join(partName);
  };

  return rows.map((row) => {
    if (row.rowKind !== "detail" && row.rowKind !== "note") return { ...row };
    return {
      ...row,
      nameUpper: applyNameWidth(row.nameUpper, row.partName),
      nameLower: applyNameWidth(row.nameLower, row.partName),
      descriptionUpper: applyWidth(
        applyReplacements(row.descriptionUpper, settings.replacements),
        settings.descriptionCharWidth,
      ),
      descriptionLower: applyWidth(
        applyReplacements(row.descriptionLower, settings.replacements),
        settings.descriptionCharWidth,
      ),
      unit:
        row.unit === ""
          ? row.unit
          : replaceUnit(row.unit, settings.unitReplacements),
    };
  });
}

/**
 * 保存済みの明細行を、現在の書式と名称欄の設定に合わせて並べ直す。
 * 集計から作り直さず、確定した回の行データだけを組み替える。
 */
export function relayoutBreakdownRows<T extends BreakdownRow>(
  rows: readonly T[],
  settings: {
    layout: number;
    namePattern: number;
    descriptionWidth?: number;
  },
): T[];
export function relayoutBreakdownRows<T extends BreakdownRowLike>(
  rows: readonly T[],
  settings: { layout: number; namePattern: number; descriptionWidth?: number },
): T[];
export function relayoutBreakdownRows<T extends BreakdownRowLike>(
  rows: readonly T[],
  settings: { layout: number; namePattern: number; descriptionWidth?: number },
): T[] {
  const unwrapped = unwrapBreakdownRows(rows, settings.namePattern);
  const emitSettings =
    (settings.descriptionWidth ?? 0) > 0 &&
    settings.layout !== BREAKDOWN_LAYOUT.twoRow
      ? { ...settings, layout: BREAKDOWN_LAYOUT.twoRow }
      : settings;
  const output: T[] = [];
  const rowAt = (index: number): BreakdownRow =>
    unwrapped[index] as BreakdownRow;
  let index = 0;
  while (index < unwrapped.length) {
    const row = rowAt(index);
    const key = detailUnitKey(row);
    const next = unwrapped[index + 1] as BreakdownRow | undefined;
    const nextKey = next ? detailUnitKey(next) : null;

    if (
      row.rowKind === "note" &&
      key !== null &&
      next?.rowKind === "detail" &&
      nextKey === key
    ) {
      const unitRows = [row, next];
      output.push(
        ...emitRelayoutUnit(unitRows, next, row, undefined, emitSettings).map(
          (emitted) =>
            ({ ...(emitted.rowKind === "note" ? row : next), ...emitted }) as T,
        ),
      );
      index += 2;
      continue;
    }

    if (row.rowKind === "detail" && key !== null) {
      const afterNext = unwrapped[index + 2] as BreakdownRow | undefined;
      const noteIsPair =
        next?.rowKind === "note" &&
        nextKey === key &&
        afterNext?.rowKind === "detail" &&
        detailUnitKey(afterNext) === key;
      const overflow =
        next?.rowKind === "note" && nextKey === key && !noteIsPair
          ? next
          : undefined;
      const unitRows = overflow ? [row, overflow] : [row];
      output.push(
        ...emitRelayoutUnit(unitRows, row, undefined, overflow, emitSettings).map(
          (emitted) =>
            ({
              ...(emitted.rowKind === "note" ? (overflow ?? row) : row),
              ...emitted,
            }) as T,
        ),
      );
      index += overflow ? 2 : 1;
      continue;
    }

    output.push(unwrapped[index]);
    index += 1;
  }
  return (settings.descriptionWidth ?? 0) > 0
    ? finishWrappedLayout(
        output,
        settings.layout,
        settings.descriptionWidth ?? 0,
        settings.namePattern,
      )
    : output;
}

function parseWrapSource(value: string | undefined): WrapSource | null {
  if (value === undefined || value === "") return null;
  try {
    const source = JSON.parse(value) as WrapSource;
    if (
      typeof source.masterKey !== "string" ||
      (source.aggregateItemId !== null &&
        typeof source.aggregateItemId !== "number")
    )
      return null;
    if (typeof source.nameLower !== "string") source.nameLower = "";
    return source;
  } catch {
    return null;
  }
}

function unwrapTwoLineRows<T extends BreakdownRowLike>(
  rows: readonly T[],
): T[] {
  interface RestoredUnit {
    source: WrapSource;
    upperParts: { order: number; index: number; text: string }[];
    lowerParts: { order: number; index: number; text: string }[];
    upperRemarks: string;
    lowerRemarks: string;
    upperName: string;
    lowerName: string;
    upperNameSet: boolean;
    lowerNameSet: boolean;
    upperTemplate?: T;
    lowerTemplate?: T;
    quantityTemplate?: T;
  }
  const units = new Map<string, RestoredUnit>();
  const ensureUnit = (source: WrapSource): RestoredUnit => {
    const key = sourceKey(source);
    let unit = units.get(key);
    if (unit === undefined) {
      unit = {
        source,
        upperParts: [],
        lowerParts: [],
        upperRemarks: "",
        lowerRemarks: "",
        upperName: "",
        lowerName: "",
        upperNameSet: false,
        lowerNameSet: false,
      };
      units.set(key, unit);
    }
    return unit;
  };
  const append = (
    row: T,
    source: WrapSource,
    flag: string | undefined,
    glue: string | undefined,
    text: string,
    remarks: string,
    order: number | undefined,
  ): void => {
    if (flag === undefined || flag === "" || flag === "fill") return;
    const unit = ensureUnit(source);
    if (flag === "keepUpper" || flag === "upper") {
      unit.upperTemplate ??= row;
      if (!unit.upperNameSet) {
        unit.upperName = source.nameLower;
        unit.upperNameSet = true;
      }
    } else if (flag === "keepLower" || flag === "lower") {
      unit.lowerTemplate ??= row;
      if (!unit.lowerNameSet) {
        unit.lowerName = source.nameLower;
        unit.lowerNameSet = true;
      }
    }
    if (flag === "keepUpper" || flag === "upper")
      unit.upperParts.push({
        order: order ?? 0,
        index: unit.upperParts.length,
        text: `${glue ?? ""}${text}`,
      });
    else if (flag === "keepLower" || flag === "lower")
      unit.lowerParts.push({
        order: order ?? 0,
        index: unit.lowerParts.length,
        text: `${glue ?? ""}${text}`,
      });
    if (remarks !== "") {
      if (flag === "keepUpper" || flag === "upper") {
        if (unit.upperRemarks === "") unit.upperRemarks = remarks;
      } else if (flag === "keepLower" || flag === "lower") {
        if (unit.lowerRemarks === "") unit.lowerRemarks = remarks;
      }
    }
  };

  rows.forEach((row) => {
    const base = row as BreakdownRow;
    const upperSource = parseWrapSource(base.wrapUpperSource) ?? {
      ...wrapSource(base),
      nameLower: base.nameUpper,
    };
    const lowerSource = wrapSource(base);
    append(
      row,
      upperSource,
      base.wrapUpper,
      base.wrapGlueUpper,
      base.descriptionUpper,
      base.remarksUpper,
      base.wrapOrderUpper,
    );
    append(
      row,
      lowerSource,
      base.wrap,
      base.wrapGlue,
      base.descriptionLower,
      base.remarksLower,
      base.wrapOrder,
    );
    if (base.unit !== "" || base.quantity !== null) {
      const unit = ensureUnit(lowerSource);
      unit.quantityTemplate ??= row;
    }
  });

  const clean = (row: T): Record<string, unknown> => {
    const copy = { ...row } as Record<string, unknown>;
    delete copy.wrap;
    delete copy.wrapGlue;
    delete copy.wrapUpper;
    delete copy.wrapGlueUpper;
    delete copy.wrapUpperSource;
    delete copy.wrapOrder;
    delete copy.wrapOrderUpper;
    return copy;
  };
  const joinOrderedParts = (
    parts: readonly { order: number; index: number; text: string }[],
  ): string => {
    const hasOrder = parts.some((part) => part.order > 0);
    return [...parts]
      .sort((a, b) => {
        if (!hasOrder || (a.order === 0 && b.order === 0))
          return a.index - b.index;
        if (a.order === 0) return 1;
        if (b.order === 0) return -1;
        return a.order - b.order || a.index - b.index;
      })
      .map((part) => part.text)
      .join("");
  };
  const output: T[] = [];
  units.forEach((unit) => {
    const template =
      unit.lowerTemplate ?? unit.upperTemplate ?? unit.quantityTemplate;
    if (template === undefined) return;
    const noteBase = clean(unit.upperTemplate ?? template) as unknown as T;
    const detailBase = clean(unit.quantityTemplate ?? unit.lowerTemplate ?? template) as unknown as T;
    const sourceFields = unit.source;
    const upper = {
      ...noteBase,
      subjectId: sourceFields.subjectId,
      subjectName: sourceFields.subjectName,
      masterKey: sourceFields.masterKey,
      aggregateItemId: sourceFields.aggregateItemId,
      partName: sourceFields.partName,
      ...(sourceFields.struck === undefined
        ? {}
        : { struck: sourceFields.struck }),
      rowKind: "note",
      nameUpper: "",
      nameLower: unit.upperNameSet ? unit.upperName : sourceFields.partName,
      descriptionUpper: "",
      descriptionLower: joinOrderedParts(unit.upperParts),
      quantity: null,
      unit: "",
      unitPrice: null,
      amount: null,
      remarksUpper: "",
      remarksLower: unit.upperRemarks,
    } as T;
    const lower = {
      ...detailBase,
      subjectId: sourceFields.subjectId,
      subjectName: sourceFields.subjectName,
      masterKey: sourceFields.masterKey,
      aggregateItemId: sourceFields.aggregateItemId,
      partName: sourceFields.partName,
      ...(sourceFields.struck === undefined
        ? {}
        : { struck: sourceFields.struck }),
      rowKind: "detail",
      nameUpper: "",
      nameLower: unit.lowerNameSet
        ? unit.lowerName
        : (unit.quantityTemplate as BreakdownRow | undefined)?.nameLower ??
          "",
      descriptionUpper: "",
      descriptionLower: joinOrderedParts(unit.lowerParts),
      remarksUpper: "",
      remarksLower: unit.lowerRemarks,
    } as T;
    output.push(upper, lower);
  });
  return output;
}

export function unwrapBreakdownRows<T extends BreakdownRow>(
  rows: readonly T[],
  namePattern?: number,
): T[];
export function unwrapBreakdownRows<T extends BreakdownRowLike>(
  rows: readonly T[],
  namePattern?: number,
): T[];
export function unwrapBreakdownRows<T extends BreakdownRowLike>(
  rows: readonly T[],
  namePattern: number = NAME_PATTERN.asIs,
): T[] {
  const output: T[] = [];
  const rowAt = (index: number): BreakdownRow => rows[index] as BreakdownRow;
  const hasWrap = (row: BreakdownRow): boolean =>
    row.wrap !== undefined && row.wrap !== "";
  const clearWrap = (
    row: T,
    descriptionLower: string,
    rowKind: "note" | "detail",
    remarksLower = row.remarksLower,
  ): T => {
    const copy = {
      ...row,
      descriptionLower,
      remarksLower,
      rowKind,
    } as Record<string, unknown>;
    delete copy.wrap;
    delete copy.wrapGlue;
    delete copy.wrapUpper;
    delete copy.wrapGlueUpper;
    delete copy.wrapUpperSource;
    delete copy.wrapOrder;
    delete copy.wrapOrderUpper;
    return copy as T;
  };
  const orderGroup = (group: readonly T[]): T[] => {
    if (!group.some((row) => (row.wrapOrder ?? 0) > 0)) return [...group];
    return group
      .map((row, index) => ({ row, index }))
      .sort((a, b) => {
        const aOrder = a.row.wrapOrder ?? 0;
        const bOrder = b.row.wrapOrder ?? 0;
        if (aOrder === 0 && bOrder === 0) return a.index - b.index;
        if (aOrder === 0) return 1;
        if (bOrder === 0) return -1;
        return aOrder - bOrder || a.index - b.index;
      })
      .map(({ row }) => row);
  };
  let index = 0;
  while (index < rows.length) {
    if (rowAt(index).wrapUpper !== undefined && rowAt(index).wrapUpper !== "") {
      let end = index + 1;
      while (
        end < rows.length &&
        rowAt(end).wrapUpper !== undefined &&
        rowAt(end).wrapUpper !== "" &&
        detailUnitKey(rowAt(end)) !== null
      )
        end += 1;
      output.push(...unwrapTwoLineRows(rows.slice(index, end)));
      index = end;
      continue;
    }
    const key = detailUnitKey(rowAt(index));
    if (key === null) {
      output.push(rows[index]);
      index += 1;
      continue;
    }

    let end = index + 1;
    while (end < rows.length) {
      if (detailUnitKey(rowAt(end)) !== key) break;
      end += 1;
    }

    const rawGroup = rows.slice(index, end);
    const group = orderGroup(rawGroup);
    const upperChunks = group.filter(
      (row) => row.wrap === "keepUpper" || row.wrap === "upper",
    );
    const lowerChunks = group.filter(
      (row) => row.wrap === "keepLower" || row.wrap === "lower",
    );
    const hasFoldedOneLineSource = rawGroup.some(
      (row) => parseWrapSource(row.wrapUpperSource) !== null,
    );
    const legacyOneLineUpperWrap =
      rawGroup[0]?.rowKind === "detail" &&
      rawGroup.slice(1).some((row) => row.rowKind === "note") &&
      upperChunks.length > 0;
    if (hasFoldedOneLineSource || legacyOneLineUpperWrap) {
      const detailTemplate =
        group.find(
          (row) =>
            row.unit !== "" || (row.quantity !== null && row.quantity !== 0),
        ) ??
        group.find((row) => row.rowKind === "detail") ??
        group[0];
      const joinChunks = (chunks: readonly T[]): string =>
        chunks
          .map(
            (row) =>
              `${(row as BreakdownRow).wrapGlue ?? ""}${row.descriptionLower}`,
          )
          .join("");
      const upperRow = clearWrap(
        upperChunks[0] ?? detailTemplate,
        joinChunks(upperChunks),
        "note",
        upperChunks.find((row) => row.remarksLower !== "")?.remarksLower ?? "",
      );
      upperRow.partName = detailTemplate.partName;
      upperRow.nameUpper = "";
      upperRow.nameLower = "";
      upperRow.quantity = null;
      upperRow.unit = "";
      upperRow.unitPrice = null;
      upperRow.amount = null;
      const lowerRow = clearWrap(
        detailTemplate,
        joinChunks(lowerChunks),
        "detail",
        lowerChunks.find((row) => row.remarksLower !== "")?.remarksLower ?? "",
      );
      output.push(upperRow, lowerRow);
      index = end;
      continue;
    }
    const hasOrderedRoleMismatch = group.some((row) => {
        const order = row.wrapOrder ?? 0;
        if (order === 0) return false;
        return order % 2 === 0
          ? row.rowKind !== "detail"
          : row.rowKind !== "note";
      }) ||
      (group.length === 1 &&
        (group[0].wrapOrder ?? 0) > 0 &&
        (group[0].wrapOrder ?? 0) % 2 === 0 &&
        group[0].rowKind === "detail");
    if (hasOrderedRoleMismatch) {
      const upperTemplate = group.find(
        (row) => (row.wrapOrder ?? 0) % 2 === 1,
      );
      const lowerTemplate = group.find(
        (row) => (row.wrapOrder ?? 0) % 2 === 0 && (row.wrapOrder ?? 0) > 0,
      );
      const upperBase = upperTemplate ?? lowerTemplate ?? group[0];
      const lowerBase = lowerTemplate ?? upperTemplate ?? group[0];
      const oneLineSource = parseWrapSource(upperBase.wrapUpperSource);
      const foldedName =
        group.find((row) => row.rowKind === "detail")?.nameLower ?? "";
      const partName =
        oneLineSource?.partName ?? upperBase.partName ?? lowerBase.partName;
      const upperNameLower =
        oneLineSource?.nameLower ??
        (namePattern === NAME_PATTERN.asIs ? partName : "");
      const lowerNameLower =
        oneLineSource?.lowerNameLower ??
        (namePattern === NAME_PATTERN.asIs
          ? stripPartName(foldedName, partName)
          : foldedName);
      const joinChunks = (chunks: readonly T[]): string =>
        chunks
          .map(
            (row) =>
              `${(row as BreakdownRow).wrapGlue ?? ""}${row.descriptionLower}`,
          )
          .join("");
      const upperRow = {
        ...clearWrap(
          upperBase,
          joinChunks(upperChunks),
          "note",
          upperChunks[0]?.remarksLower ?? "",
        ),
        nameLower: upperNameLower,
        ...(upperTemplate === undefined
          ? {
              partName: "",
              nameUpper: "",
              nameLower: "",
          }
          : {}),
        quantity: null,
        unit: "",
        unitPrice: null,
        amount: null,
      } as T;
      const lowerRow = {
        ...clearWrap(
          lowerBase,
          joinChunks(lowerChunks),
          "detail",
          lowerChunks[0]?.remarksLower ?? "",
        ),
        nameLower: lowerNameLower,
      } as T;
      output.push(upperRow, lowerRow);
      index = end;
      continue;
    }
    if (
      group.length > 1 &&
      group.every((row) => row.wrap === "lower") &&
      group.some(
        (row) =>
          row.unit !== "" || (row.quantity !== null && row.quantity !== 0),
      )
    ) {
      const quantityRow = group.find(
        (row) =>
          row.unit !== "" || (row.quantity !== null && row.quantity !== 0),
      ) as T;
      const descriptionLower = group
        .map(
          (row) =>
            `${(row as BreakdownRow).wrapGlue ?? ""}${row.descriptionLower}`,
        )
        .join("");
      const remarksLower =
        group.find((row) => row.remarksLower !== "")?.remarksLower ?? "";
      output.push(
        clearWrap(quantityRow, descriptionLower, "detail", remarksLower),
      );
      index = end;
      continue;
    }
    if (
      group.some((row) => row.wrap === "keepUpper" || row.wrap === "keepLower")
    ) {
      const joinChunks = (chunks: readonly T[]): string =>
        chunks
          .map(
            (row) =>
              `${(row as BreakdownRow).wrapGlue ?? ""}${row.descriptionLower}`,
          )
          .join("");
      const upperTemplate = upperChunks[0] ?? group[0];
      const lowerTemplate = lowerChunks[0] ?? group[0];
      const upperRow = clearWrap(
        upperTemplate,
        joinChunks(upperChunks),
        "note",
        upperChunks[0]?.remarksLower ?? "",
      );
      const upperSource = parseWrapSource(upperTemplate.wrapUpperSource);
      const lowerRow = clearWrap(
        lowerTemplate,
        joinChunks(lowerChunks),
        "detail",
        lowerChunks[0]?.remarksLower ?? "",
      );
      if (upperSource !== null) {
        upperRow.partName = upperSource.partName;
        upperRow.nameLower = upperSource.nameLower;
        lowerRow.partName = upperSource.partName;
        lowerRow.nameLower = upperSource.lowerNameLower ?? lowerRow.nameLower;
      }
      output.push(
        upperChunks.length === 0
          ? ({ ...upperRow, nameUpper: "", nameLower: "" } as T)
          : upperRow,
        lowerRow,
      );
      index = end;
      continue;
    }
    if (
      group.length < 2 ||
      !group.some((row) => hasWrap(row as BreakdownRow))
    ) {
      output.push(...group);
      index = end;
      continue;
    }

    const upper = group[0] as BreakdownRow;
    const detail = group[1] as BreakdownRow;
    const restoredUpper =
      upper.descriptionLower +
      group
        .slice(1)
        .map((row) => row as BreakdownRow)
        .filter((row) => row.wrap === "upper")
      .map((row) => `${row.wrapGlue ?? ""}${row.descriptionLower}`)
        .join("");
    const restoredLower =
      (detail.wrap === "upper" ? "" : detail.descriptionLower) +
      group
        .slice(2)
        .map((row) => row as BreakdownRow)
        .filter((row) => row.wrap === "lower")
        .map((row) => `${row.wrapGlue ?? ""}${row.descriptionLower}`)
        .join("");
    output.push(
      clearWrap(group[0], restoredUpper, "note"),
      clearWrap(group[1], restoredLower, "detail"),
    );
    index = end;
  }
  return output;
}

function emitRelayoutUnit(
  sourceRows: readonly BreakdownRow[],
  detail: BreakdownRow,
  pairedUpper: BreakdownRow | undefined,
  overflow: BreakdownRow | undefined,
  settings: {
    layout: number;
    namePattern: number;
    descriptionWidth?: number;
  },
): BreakdownRow[] {
  const partName =
    pairedUpper !== undefined
      ? pairedUpper.nameLower !== ""
        ? pairedUpper.nameLower
        : detail.nameUpper !== ""
          ? detail.nameUpper
          : detail.partName
      : detail.nameUpper !== ""
        ? detail.nameUpper
        : detail.partName;
  const name =
    pairedUpper !== undefined
      ? pairedUpper.nameLower !== "" || detail.nameUpper !== ""
        ? detail.nameLower
        : stripPartName(detail.nameLower, detail.partName)
      : detail.nameUpper !== ""
        ? detail.nameLower
        : stripPartName(detail.nameLower, detail.partName);
  const hasQuantity = detail.unit !== "";
  const struck = sourceRows.some((row) => row.struck === 1)
    ? 1
    : sourceRows.some((row) => row.struck !== undefined)
      ? 0
      : undefined;

  return emitDetailUnit(
    {
      subjectId: detail.subjectId,
      subjectName: detail.subjectName,
      hasQuantity,
      masterKey: detail.masterKey,
      aggregateItemId: detail.aggregateItemId,
      partName,
      name,
      descriptionUpper:
        pairedUpper !== undefined
          ? pairedUpper.descriptionLower
          : hasQuantity
            ? (overflow?.descriptionLower ?? "")
            : detail.descriptionLower,
      descriptionLower:
        pairedUpper !== undefined
          ? detail.descriptionLower
          : hasQuantity
            ? detail.descriptionLower
            : (overflow?.descriptionLower ?? ""),
      remarksUpper:
        pairedUpper !== undefined
          ? pairedUpper.remarksLower
          : hasQuantity
            ? (overflow?.remarksLower ?? "")
            : detail.remarksLower,
      remarksLower:
        pairedUpper !== undefined
          ? detail.remarksLower
          : hasQuantity
            ? detail.remarksLower
            : (overflow?.remarksLower ?? ""),
      quantity: detail.quantity,
      unit: detail.unit,
      unitPrice: detail.unitPrice,
      amount: detail.amount,
      struck,
    },
    settings.layout,
    settings.namePattern,
    settings.descriptionWidth,
  );
}

/** 集計書から使っている単位を並び順つきで抜き出す */
export function collectUnits(items: readonly BreakdownSourceItem[]): string[] {
  const units: string[] = [];
  items.forEach((item) => {
    if (item.unit !== "" && !units.includes(item.unit)) units.push(item.unit);
  });
  return units;
}

/** 集計書から使っている工種科目を並び順つきで抜き出す */
export function collectSubjectOrder(
  items: readonly BreakdownSourceItem[],
  subjects: readonly BreakdownSubject[],
): number[] {
  const used = new Set<number>();
  items.forEach((item) => {
    if (item.subjectId !== null) used.add(item.subjectId);
  });
  return subjects
    .filter((subject) => used.has(subject.id))
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((subject) => subject.id);
}

/** 科目の見出しごとに行をまとめ、指定順へ安定して並べ替える。 */
export function reorderBySubjectOrder<
  T extends { rowKind: string; subjectId: number | null },
>(rows: readonly T[], order: readonly number[]): T[] {
  const lead: T[] = [];
  const groups: {
    subjectId: number | null;
    rows: T[];
    sequence: number;
  }[] = [];
  let current: (typeof groups)[number] | null = null;
  rows.forEach((row) => {
    if (row.rowKind === "subject") {
      current = {
        subjectId: row.subjectId,
        rows: [row],
        sequence: groups.length,
      };
      groups.push(current);
    } else if (current) {
      current.rows.push(row);
    } else {
      lead.push(row);
    }
  });
  const rank = (subjectId: number | null): number => {
    if (subjectId === null) return Number.MAX_SAFE_INTEGER;
    const at = order.indexOf(subjectId);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  groups.sort(
    (a, b) => rank(a.subjectId) - rank(b.subjectId) || a.sequence - b.sequence,
  );
  return [...lead, ...groups.flatMap((group) => group.rows)];
}

/**
 * 工種科目の並びに新しい科目を入れる。
 * 今までの並び（動かした分も含めて覚えたもの）を基準に、新しい科目は
 * 科目マスターの並びで直前に来る科目の直後へ入れる（前後の科目から位置を決める。
 * どの既存科目より前なら先頭）。
 */
export function mergeSubjectOrder(
  storedOrder: readonly number[],
  usedIds: readonly number[],
  subjects: readonly BreakdownSubject[],
): number[] {
  const orderById = new Map(
    subjects.map((subject) => [subject.id, subject.displayOrder]),
  );
  const order = [...storedOrder];
  usedIds
    .filter((id) => !order.includes(id))
    .forEach((id) => {
      const key = orderById.get(id) ?? Number.MAX_SAFE_INTEGER;
      let insertAt = 0;
      order.forEach((existing, index) => {
        const existingKey = orderById.get(existing) ?? Number.MAX_SAFE_INTEGER;
        if (existingKey < key) insertAt = index + 1;
      });
      order.splice(insertAt, 0, id);
    });
  return order;
}
