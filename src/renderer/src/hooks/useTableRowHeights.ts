import { useEffect } from "react";
import type { TableRowHeights } from "@shared/types";
import { remeasureInputHeightsIn } from "./useInputFontScale";

export const DEFAULT_TABLE_ROW_HEIGHTS: TableRowHeights = {
  estimateParts: 0,
  miscFurniture: 0,
};

export function applyTableRowHeights(settings: TableRowHeights): void {
  const root = document.documentElement;
  const resetEstimateParts =
    settings.estimateParts === 0 && Boolean(root.dataset.estimateRowLower);
  const resetMiscFurniture =
    settings.miscFurniture === 0 &&
    Boolean(root.dataset.miscFurnitureRowHigher);

  if (settings.estimateParts === 0) {
    root.style.removeProperty("--estimate-parts-row-delta");
    delete root.dataset.estimateRowLower;
  } else {
    root.style.setProperty(
      "--estimate-parts-row-delta",
      `${settings.estimateParts}px`,
    );
    root.dataset.estimateRowLower = "true";
  }

  if (settings.miscFurniture === 0) {
    root.style.removeProperty("--misc-furniture-row-delta");
    delete root.dataset.miscFurnitureRowHigher;
  } else {
    root.style.setProperty(
      "--misc-furniture-row-delta",
      `${settings.miscFurniture}px`,
    );
    root.dataset.miscFurnitureRowHigher = "true";
  }

  const tablesToRemeasure = [
    ...(resetEstimateParts ? ["table.estimate"] : []),
    ...(resetMiscFurniture
      ? [
          ".misc-page table.grid.misc",
          ".furniture-page:not(.furniture-print) .furniture-table",
        ]
      : []),
  ];
  if (tablesToRemeasure.length > 0) {
    remeasureInputHeightsIn(tablesToRemeasure.join(", "));
  }
}

export function useTableRowHeights(): void {
  useEffect(() => {
    void window.sekisan.getTableRowHeights().then(applyTableRowHeights);
    window.sekisan.onTableRowHeightsChanged(applyTableRowHeights);
  }, []);
}
