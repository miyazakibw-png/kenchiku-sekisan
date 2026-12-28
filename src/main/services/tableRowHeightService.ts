import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { appSettings } from "../db/schema";
import type { TableRowHeights } from "../../shared/types";

const TABLE_ROW_HEIGHTS_KEY = "tableRowHeights";
export const DEFAULT_TABLE_ROW_HEIGHTS: TableRowHeights = {
  estimateParts: 0,
  miscFurniture: 0,
};

const ESTIMATE_PARTS_DELTAS = new Set([0, -2, -4, -6]);
const MISC_FURNITURE_DELTAS = new Set([0, 2, 4, 6, 8, 10]);

function normalizedDelta(value: unknown, allowed: Set<number>): number {
  return typeof value === "number" && allowed.has(value) ? value : 0;
}

export function normalizeTableRowHeights(value: unknown): TableRowHeights {
  const settings =
    typeof value === "object" && value !== null
      ? (value as Partial<Record<keyof TableRowHeights, unknown>>)
      : {};
  return {
    estimateParts: normalizedDelta(
      settings.estimateParts,
      ESTIMATE_PARTS_DELTAS,
    ),
    miscFurniture: normalizedDelta(
      settings.miscFurniture,
      MISC_FURNITURE_DELTAS,
    ),
  };
}

export function getTableRowHeights(db: AppDatabase): TableRowHeights {
  const row = db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, TABLE_ROW_HEIGHTS_KEY))
    .get();
  if (!row) return { ...DEFAULT_TABLE_ROW_HEIGHTS };
  try {
    return normalizeTableRowHeights(JSON.parse(row.valueJson) as unknown);
  } catch {
    return { ...DEFAULT_TABLE_ROW_HEIGHTS };
  }
}

export function saveTableRowHeights(
  db: AppDatabase,
  value: TableRowHeights,
): TableRowHeights {
  const settings = normalizeTableRowHeights(value);
  const valueJson = JSON.stringify(settings);
  db.insert(appSettings)
    .values({ key: TABLE_ROW_HEIGHTS_KEY, valueJson })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson },
    })
    .run();
  return settings;
}
