import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { appSettings } from "../db/schema";
import type { InputFontScale } from "../../shared/types";

const INPUT_FONT_SCALE_KEY = "inputFontScale";
export const INPUT_FONT_SCALE_MIN = 1;
export const INPUT_FONT_SCALE_MAX = 1.5;
export const DEFAULT_INPUT_FONT_SCALE = 1;

export function clampInputFontScale(value: number): InputFontScale {
  if (!Number.isFinite(value)) return DEFAULT_INPUT_FONT_SCALE;
  return Math.min(Math.max(value, INPUT_FONT_SCALE_MIN), INPUT_FONT_SCALE_MAX);
}

export function getInputFontScale(db: AppDatabase): InputFontScale {
  const row = db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, INPUT_FONT_SCALE_KEY))
    .get();
  if (!row) return DEFAULT_INPUT_FONT_SCALE;
  try {
    const value: unknown = JSON.parse(row.valueJson);
    return typeof value === "number"
      ? clampInputFontScale(value)
      : DEFAULT_INPUT_FONT_SCALE;
  } catch {
    return DEFAULT_INPUT_FONT_SCALE;
  }
}

export function saveInputFontScale(
  db: AppDatabase,
  value: number,
): InputFontScale {
  const scale = clampInputFontScale(value);
  const valueJson = JSON.stringify(scale);
  db.insert(appSettings)
    .values({ key: INPUT_FONT_SCALE_KEY, valueJson })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson },
    })
    .run();
  return scale;
}
