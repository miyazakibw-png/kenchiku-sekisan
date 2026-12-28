import { useCallback, useEffect, useState } from "react";
import type { SubjectDraft } from "@shared/types";
import {
  displayCode,
  insertRow,
  moveRow,
  removeRow,
  toDrafts,
  updateRow,
} from "./subjectRows";
import "./SubjectMasterPage.css";
import { useTableResize } from "../../hooks/useTableResize";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";

interface Props {
  /** 工事専用の科目マスターを直すときの工事ID（未指定なら基本マスター） */
  projectId?: number | null;
  onBack?: () => void;
}

export default function SubjectMasterPage({
  projectId = null,
  onBack,
}: Props = {}): JSX.Element {
  const tableRef = useTableResize("table-widths-subject-master-v1");
  const [rows, setRows] = useState<SubjectDraft[]>([]);
  const [selected, setSelected] = useState(0);
  const [toast, setToast] = useState("");

  const { markSaved } = useSaveOnLeave(rows, () => save(true));

  const reload = useCallback(async () => {
    const next = toDrafts(await window.sekisan.listSubjects(projectId));
    setRows(next);
    markSaved(next);
  }, [markSaved, projectId]);

  /** 基準（基本）マスターの科目をこの工事へ取り込む */
  const copyFromBasic = useCallback(async () => {
    if (projectId === null) return;
    await window.sekisan.copyProjectMasters(projectId, true);
    await reload();
    setToast("基準マスターから複製しました");
  }, [projectId, reload]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(
    async (quiet = false) => {
      let result: Awaited<ReturnType<typeof window.sekisan.saveSubjects>>;
      try {
        result = await window.sekisan.saveSubjects(rows, projectId);
      } catch (error) {
        setToast(error instanceof Error ? error.message : "保存に失敗しました");
        return;
      }
      if (result.idErrors?.length) {
        setToast(
          `科目IDが重なっているため保存しませんでした：${result.idErrors.join("、")}`,
        );
        return;
      }
      const next = toDrafts(result.subjects);
      setRows(next);
      markSaved(next);
      if (quiet) return;
      setToast(
        result.blockedDeletes.length > 0
          ? `明細が登録されているため削除できませんでした：${result.blockedDeletes.join("、")}（${projectId === null ? "末尾へ移動しました" : "残しました"}）`
          : "保存しました",
      );
    },
    [markSaved, projectId, rows],
  );

  return (
    <div className="subject-page">
      <div className="toolbar">
        {onBack ? (
          <button type="button" onClick={onBack}>
            ← 戻る
          </button>
        ) : null}
        <h2>
          {projectId === null
            ? "工種科目マスター"
            : "この工事の工種科目マスター"}
        </h2>
        {projectId === null ? null : (
          <button type="button" onClick={() => void copyFromBasic()}>
            ↻ 基準マスターから複製
          </button>
        )}
        <button
          type="button"
          onClick={() => setRows(insertRow(rows, selected))}
        >
          ➕ 行挿入
        </button>
        <button
          type="button"
          onClick={() => setRows(insertRow(rows, rows.length))}
        >
          ⤓ 最終行に追加
        </button>
        <button
          type="button"
          onClick={() => setRows(removeRow(rows, selected))}
        >
          🗑 行削除
        </button>
        <button
          type="button"
          disabled={selected <= 0}
          onClick={() => {
            setRows(moveRow(rows, selected, selected - 1));
            setSelected(selected - 1);
          }}
        >
          ↑ 上へ
        </button>
        <button
          type="button"
          disabled={selected >= rows.length - 1}
          onClick={() => {
            setRows(moveRow(rows, selected, selected + 1));
            setSelected(selected + 1);
          }}
        >
          ↓ 下へ
        </button>
        <button type="button" onClick={() => void save()}>
          💾 保存
        </button>
        <span className="hint">
          {projectId === null
            ? "科目IDは行位置で自動採番します。明細は科目の内部IDに付くため、番号や名称を変えても所属は変わりません"
            : "この工事だけの科目です。基本マスターから複製した科目は基本マスターと同じ科目IDになります。追加した行には空き番号を割り当てます。科目IDは書き換えられます（同じ番号は使えません）。書き換えると、この工事の明細マスター・転記の決まり・仕上明細セットの番号だけが変わり、計算書・集計書・内訳書の番号は変わりません。直した後は集計実行と転記をし直してください。保存すると科目IDの小さい順に並べ替えます。"}
        </span>
        <span className="status">{toast}</span>
      </div>

      <table className="grid subject-list" ref={tableRef}>
        <thead>
          <tr>
            <th className="no">科目ID</th>
            <th className="name">工種科目名</th>
            <th className="note">備考</th>
            <th className="flag">部位Ⅱ分不要</th>
            <th className="flag" title="集計書を明細ID→部位IDの順に並べる">
              明細順
            </th>
            <th className="spare">予備1</th>
            <th className="spare">予備2</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.id ?? `new-${index}`}
              className={index === selected ? "selected" : undefined}
              onClick={() => setSelected(index)}
            >
              <td className="no">
                {projectId === null ? (
                  displayCode(index)
                ) : row.id === null ? (
                  "新規"
                ) : (
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={Number.isNaN(row.newId) ? "" : (row.newId ?? row.id)}
                    onChange={(e) =>
                      setRows(
                        updateRow(rows, index, {
                          newId:
                            e.target.value === ""
                              ? Number.NaN
                              : e.currentTarget.valueAsNumber,
                        }),
                      )
                    }
                  />
                )}
              </td>
              <td>
                <input
                  lang="ja"
                  value={row.name}
                  onChange={(e) =>
                    setRows(updateRow(rows, index, { name: e.target.value }))
                  }
                />
              </td>
              <td>
                <input
                  lang="ja"
                  value={row.note}
                  onChange={(e) =>
                    setRows(updateRow(rows, index, { note: e.target.value }))
                  }
                />
              </td>
              <td className="flag">
                <input
                  type="checkbox"
                  checked={row.skipPart2 === 1}
                  title="集計時に部位Ⅱの仕分けを行わない"
                  onChange={(e) =>
                    setRows(
                      updateRow(rows, index, {
                        skipPart2: e.target.checked ? 1 : 0,
                      }),
                    )
                  }
                />
              </td>
              <td className="flag">
                <input
                  type="checkbox"
                  checked={row.detailFirst === 1}
                  title="集計書を明細ID→部位IDの順に並べる"
                  onChange={(e) =>
                    setRows(
                      updateRow(rows, index, {
                        detailFirst: e.target.checked ? 1 : 0,
                      }),
                    )
                  }
                />
              </td>
              <td>
                <input
                  lang="ja"
                  value={row.spare1}
                  onChange={(e) =>
                    setRows(updateRow(rows, index, { spare1: e.target.value }))
                  }
                />
              </td>
              <td>
                <input
                  lang="ja"
                  value={row.spare2}
                  onChange={(e) =>
                    setRows(updateRow(rows, index, { spare2: e.target.value }))
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
