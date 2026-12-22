import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { describe, expect, it } from "vitest";
import type { AppDatabase } from "../../src/main/db";
import { migrations } from "../../src/main/db/migrations";
import * as schema from "../../src/main/db/schema";
import type { TableRowHeights } from "../../src/shared/types";
import {
  getTableRowHeights,
  saveTableRowHeights,
} from "../../src/main/services/tableRowHeightService";

function createDb(): AppDatabase {
  const sqlite = new Database(":memory:");
  migrations.forEach((sql) => sqlite.exec(sql));
  return drizzle(sqlite, { schema }) as AppDatabase;
}

describe("表の行の高さ設定", () => {
  it("未設定はどちらも今の高さを返す", () => {
    const db = createDb();

    expect(getTableRowHeights(db)).toEqual({
      estimateParts: 0,
      miscFurniture: 0,
    });
  });

  it("選んだ差分を保存して読み戻す", () => {
    const db = createDb();
    const settings = { estimateParts: -4, miscFurniture: 8 };

    expect(saveTableRowHeights(db, settings)).toEqual(settings);
    expect(getTableRowHeights(db)).toEqual(settings);
  });

  it("各項目で許可していない値は0に戻す", () => {
    const db = createDb();

    expect(
      saveTableRowHeights(
        db,
        { estimateParts: -3, miscFurniture: 4 } as TableRowHeights,
      ),
    ).toEqual({ estimateParts: 0, miscFurniture: 4 });
    expect(
      saveTableRowHeights(
        db,
        { estimateParts: -6, miscFurniture: 3 } as TableRowHeights,
      ),
    ).toEqual({ estimateParts: -6, miscFurniture: 0 });
    expect(
      saveTableRowHeights(
        db,
        {
          estimateParts: Number.NaN,
          miscFurniture: Number.POSITIVE_INFINITY,
        } as TableRowHeights,
      ),
    ).toEqual({ estimateParts: 0, miscFurniture: 0 });
  });

  it("保存済みの不正な値も項目ごとに0へ正規化する", () => {
    const db = createDb();
    db.insert(schema.appSettings)
      .values({
        key: "tableRowHeights",
        valueJson: JSON.stringify({ estimateParts: -2, miscFurniture: 12 }),
      })
      .run();

    expect(getTableRowHeights(db)).toEqual({
      estimateParts: -2,
      miscFurniture: 0,
    });
  });

  it("壊れた保存データは既定値へ戻す", () => {
    const db = createDb();
    db.insert(schema.appSettings)
      .values({ key: "tableRowHeights", valueJson: "{" })
      .run();

    expect(getTableRowHeights(db)).toEqual({
      estimateParts: 0,
      miscFurniture: 0,
    });
  });
});
