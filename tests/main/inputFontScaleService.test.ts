import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { describe, expect, it } from "vitest";
import type { AppDatabase } from "../../src/main/db";
import { migrations } from "../../src/main/db/migrations";
import * as schema from "../../src/main/db/schema";
import {
  getInputFontScale,
  saveInputFontScale,
} from "../../src/main/services/inputFontScaleService";

function createDb(): AppDatabase {
  const sqlite = new Database(":memory:");
  migrations.forEach((sql) => sqlite.exec(sql));
  return drizzle(sqlite, { schema }) as AppDatabase;
}

describe("入力欄の文字倍率設定", () => {
  it("未設定は現在の大きさ（1）を返す", () => {
    const db = createDb();

    expect(getInputFontScale(db)).toBe(1);
  });

  it("保存時に1〜1.5へ収めて読み戻す", () => {
    const db = createDb();

    expect(saveInputFontScale(db, 0.8)).toBe(1);
    expect(getInputFontScale(db)).toBe(1);
    expect(saveInputFontScale(db, 1.3)).toBe(1.3);
    expect(getInputFontScale(db)).toBe(1.3);
    expect(saveInputFontScale(db, 1.8)).toBe(1.5);
    expect(getInputFontScale(db)).toBe(1.5);
  });

  it("不正な保存値は既定値へ戻す", () => {
    const db = createDb();

    saveInputFontScale(db, Number.NaN);
    expect(getInputFontScale(db)).toBe(1);
  });
});
