import type { Fitting } from "@shared/types";
import type { PickColumn, PickEntry } from "../../components/PickInput";
import { formatNumber } from "./estimateRows";

export const FITTING_PICK_COLUMNS: PickColumn[] = [
  { label: "記号", width: 60, className: "no" },
  { label: "名称", width: 140 },
  { label: "W", width: 52, className: "num" },
  { label: "H", width: 52, className: "num" },
  { label: "腰高", width: 52, className: "num" },
];

export function fittingPickEntries(fittings: Fitting[]): PickEntry[] {
  return fittings.flatMap((fitting) =>
    fitting.symbol.trim() === ""
      ? []
      : [
          {
            value: fitting.symbol,
            label: `${fitting.symbol} ${fitting.name}`,
            cells: [
              { upper: fitting.symbol },
              { upper: fitting.name },
              { upper: formatNumber(fitting.width, 2) },
              { upper: formatNumber(fitting.height, 2) },
              { upper: formatNumber(fitting.sillHeight, 2) },
            ],
          },
        ],
  );
}
