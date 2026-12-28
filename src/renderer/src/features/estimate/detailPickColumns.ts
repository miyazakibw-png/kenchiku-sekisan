import type { PickColumn } from "../../components/PickInput";

export const DETAIL_PICK_COLUMNS: PickColumn[] = [
  { label: "部位ID", width: 44, className: "no" },
  { label: "番号", width: 52, className: "no" },
  { label: "部位名／名称", width: 170 },
  { label: "摘要", width: 170 },
  { label: "単位", width: 40, className: "unit" },
  { label: "備考", width: 110 },
];
