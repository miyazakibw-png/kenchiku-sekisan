import { contextBridge, ipcRenderer, webFrame } from "electron";
import { IPC } from "../shared/ipc";
import type { FittingPartValue } from "../core/fittings/partValue";
import type { FurnitureSettings } from "../core/furniture/furnitureSheet";
import type { CalcWindowInput, CalcWindowState } from "../shared/calcWindow";
import type {
  AggregateRun,
  EstimateRowCheck,
  AggregateView,
  AddDetailToSetsRequest,
  AddDetailToSetsResult,
  AssemblyItem,
  AssemblyMasterOptions,
  BackupInfo,
  BackupResult,
  ProjectFileResult,
  BasicMasterKind,
  BasicMasters,
  SaveBasicMasterRequest,
  SaveBasicMasterResult,
  BreakdownExportRequest,
  BreakdownExportResult,
  BreakdownSettingsRecord,
  BreakdownGrouping,
  BreakdownVersion,
  BreakdownView,
  BreakdownRowRecord,
  SaveBreakdownRowsRequest,
  Detail,
  DetailChangeLog,
  EstimateRow,
  ImeMode,
  InputFontScale,
  TableRowHeights,
  LineStyleSettings,
  FinishAssembly,
  Fitting,
  FittingSource,
  FormworkTransferView,
  RunFormworkTransferRequest,
  RunFormworkTransferResult,
  DeleteFormworkRunRequest,
  FrameRoomOption,
  FrameSheet,
  GeneralSheet,
  SheetOption,
  MiscSheet,
  MiscSheetSummary,
  FurnitureSheet,
  FurnitureSheetSummary,
  PitSheet,
  MasterOptions,
  ProjectField,
  PrintPaper,
  PrintResult,
  ProjectLedger,
  ProjectSummary,
  ScreenExcelRequest,
  SaveAssemblyRequest,
  SaveAssemblyResult,
  SaveDetailsRequest,
  SaveEstimateRowsRequest,
  SaveFittingsRequest,
  DeleteAggregateManualItemRequest,
  InsertAggregateManualItemRequest,
  MoveAggregateManualItemRequest,
  SaveAggregateEditsRequest,
  SetDetailUnusedRequest,
  ReorderFormworkRowsRequest,
  SaveFrameSheetRequest,
  SaveGeneralSheetRequest,
  SaveMiscSheetRequest,
  SaveFurnitureSheetRequest,
  SavePitSheetRequest,
  FireproofSheetRecord,
  SaveFireproofSheetRequest,
  RoomSheet,
  SaveProjectRequest,
  SaveRoomSheetRequest,
  SaveSubjectsResult,
  SaveTransferRowsRequest,
  SheetDrawingSource,
  Subject,
  SubjectDraft,
  SyncDetailsResult,
  TransferRow,
  LowerTemplateKind,
} from "../shared/types";

const api = {
  /** projectId を渡すと、その工事のマスター（無い種類は基本マスター）を返す */
  getMasterOptions: (projectId: number | null = null): Promise<MasterOptions> =>
    ipcRenderer.invoke(IPC.masterOptions, projectId),
  listBasicMasters: (projectId: number | null = null): Promise<BasicMasters> =>
    ipcRenderer.invoke(IPC.basicMastersList, projectId),
  saveBasicMaster: (
    request: SaveBasicMasterRequest,
  ): Promise<SaveBasicMasterResult> =>
    ipcRenderer.invoke(IPC.basicMasterSave, request),
  syncProjectBasicMasterToBasic: (
    projectId: number,
    kind: BasicMasterKind,
  ): Promise<SaveBasicMasterResult> =>
    ipcRenderer.invoke(IPC.basicMasterSyncToBasic, projectId, kind),
  listSubjects: (projectId: number | null = null): Promise<Subject[]> =>
    ipcRenderer.invoke(IPC.subjectsList, projectId),
  saveSubjects: (
    rows: SubjectDraft[],
    projectId: number | null = null,
  ): Promise<SaveSubjectsResult> =>
    ipcRenderer.invoke(IPC.subjectsSave, rows, projectId),
  /** 基準マスターを工事へ複製する。複製できた種類を返す */
  copyProjectMasters: (
    projectId: number,
    overwrite = false,
  ): Promise<string[]> =>
    ipcRenderer.invoke(IPC.projectMastersCopy, projectId, overwrite),
  /** その工事が自前で持っているマスターの種類 */
  listProjectMasterKinds: (projectId: number): Promise<string[]> =>
    ipcRenderer.invoke(IPC.projectMastersKinds, projectId),
  /** projectId を渡すと物件専用マスター（工事マスター）の明細を返す */
  listDetails: (
    subjectId: number,
    projectId: number | null = null,
  ): Promise<Detail[]> =>
    ipcRenderer.invoke(IPC.detailsList, subjectId, projectId),
  /** 工事専用としてできた明細だけ（集計書に出ている・工事で直した／足した明細） */
  listProjectDetailsInUse: (
    subjectId: number,
    projectId: number,
  ): Promise<Detail[]> =>
    ipcRenderer.invoke(IPC.detailsListInUse, subjectId, projectId),
  saveDetails: (request: SaveDetailsRequest): Promise<Detail[]> =>
    ipcRenderer.invoke(IPC.detailsSave, request),
  /** 明細マスターの修正履歴（新しい修正が上） */
  listDetailChangeLogs: (
    projectId: number | null = null,
  ): Promise<DetailChangeLog[]> =>
    ipcRenderer.invoke(IPC.detailChangeLogsList, projectId),
  /** 既存工事で物件専用明細が足りないときに基本マスターから複製する（二重複製は取り除く） */
  copyBasicDetailsToProject: (
    projectId: number,
  ): Promise<{ copied: number; removed: number; restored: number }> =>
    ipcRenderer.invoke(IPC.detailsCopyFromBasic, projectId),
  syncProjectDetailsToBasic: (
    projectId: number,
    subjectId: number,
  ): Promise<SyncDetailsResult> =>
    ipcRenderer.invoke(IPC.detailsSyncToBasic, projectId, subjectId),
  getAssemblyOptions: (): Promise<AssemblyMasterOptions> =>
    ipcRenderer.invoke(IPC.assemblyOptions),
  listAssemblies: (projectId: number | null): Promise<FinishAssembly[]> =>
    ipcRenderer.invoke(IPC.assemblyList, projectId),
  saveAssembly: (request: SaveAssemblyRequest): Promise<SaveAssemblyResult> =>
    ipcRenderer.invoke(IPC.assemblySave, request),
  buildAssemblyItem: (detailId: number): Promise<AssemblyItem> =>
    ipcRenderer.invoke(IPC.assemblyItemFromDetail, detailId),
  mergeAssemblies: (
    keepId: number,
    mergedId: number,
  ): Promise<FinishAssembly> =>
    ipcRenderer.invoke(IPC.assemblyMerge, keepId, mergedId),
  promoteAssembly: (id: number): Promise<FinishAssembly> =>
    ipcRenderer.invoke(IPC.assemblyPromote, id),
  deleteAssembly: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC.assemblyDelete, id),
  listEstimateRows: (projectId: number): Promise<EstimateRow[]> =>
    ipcRenderer.invoke(IPC.estimateRowsList, projectId),
  saveEstimateRows: (
    request: SaveEstimateRowsRequest,
  ): Promise<EstimateRow[]> =>
    ipcRenderer.invoke(IPC.estimateRowsSave, request),
  /** 行ごとに、中身の入っている計算書の種類（種類を変える前の確認に使う） */
  listFilledCalcSheets: (
    projectId: number,
  ): Promise<Record<number, string[]>> =>
    ipcRenderer.invoke(IPC.estimateRowsFilledSheets, projectId),
  /** 計算書ごとに置いてある図面一式（他の計算書へ元図面を呼び出す一覧に使う） */
  listSheetDrawingSources: (projectId: number): Promise<SheetDrawingSource[]> =>
    ipcRenderer.invoke(IPC.sheetDrawingSources, projectId),
  /** 部屋計算書の上段。まだ無ければ部位別入力表の行から作られる */
  getRoomSheet: (estimateRowId: number): Promise<RoomSheet> =>
    ipcRenderer.invoke(IPC.roomSheetGet, estimateRowId),
  saveRoomSheet: (request: SaveRoomSheetRequest): Promise<RoomSheet> =>
    ipcRenderer.invoke(IPC.roomSheetSave, request),
  /** この工事にある部屋計算書の一覧（他の計算書の上段を写すときの選択に出す） */
  listRoomSheets: (projectId: number): Promise<SheetOption[]> =>
    ipcRenderer.invoke(IPC.roomSheetList, projectId),
  /** 計算書で使った記号が建具表に無ければ登録する */
  registerRoomFitting: (
    projectId: number,
    fitting: {
      symbol: string;
      width: number | null;
      height: number | null;
      sillHeight: number | null;
    },
    /** 計算書で直接入れた寸法を建具表へ反映させるとき */
    overwrite?: boolean,
    /** 登録元の計算書（部位別入力表の行id）。建具表から元の計算書へ戻れるようにする */
    estimateRowId?: number | null,
  ): Promise<Fitting[]> =>
    ipcRenderer.invoke(
      IPC.roomFittingRegister,
      projectId,
      fitting,
      overwrite,
      estimateRowId,
    ),
  /** 軸組計算書の上段。まだ無ければ部位別入力表の行から作られる */
  getFrameSheet: (estimateRowId: number): Promise<FrameSheet> =>
    ipcRenderer.invoke(IPC.frameSheetGet, estimateRowId),
  saveFrameSheet: (request: SaveFrameSheetRequest): Promise<FrameSheet> =>
    ipcRenderer.invoke(IPC.frameSheetSave, request),
  /** この工事にある軸組計算書の一覧（他の計算書の上段を写すときの選択に出す） */
  listFrameSheets: (projectId: number): Promise<SheetOption[]> =>
    ipcRenderer.invoke(IPC.frameSheetList, projectId),
  /** 軸組計算書のレイアウトに置ける部屋（部屋計算書を作った行） */
  listFrameRooms: (projectId: number): Promise<FrameRoomOption[]> =>
    ipcRenderer.invoke(IPC.frameRoomsList, projectId),
  /** 汎用計算書（上段が無く、セット明細計算表だけの計算書） */
  getGeneralSheet: (estimateRowId: number): Promise<GeneralSheet> =>
    ipcRenderer.invoke(IPC.generalSheetGet, estimateRowId),
  saveGeneralSheet: (request: SaveGeneralSheetRequest): Promise<GeneralSheet> =>
    ipcRenderer.invoke(IPC.generalSheetSave, request),
  /** 部位別雑・金物入力表（明細をタテ、部屋をヨコに並べて拾う表） */
  listMiscSheets: (projectId: number): Promise<MiscSheetSummary[]> =>
    ipcRenderer.invoke(IPC.miscSheetList, projectId),
  createMiscSheet: (
    projectId: number,
    name: string,
  ): Promise<MiscSheetSummary> =>
    ipcRenderer.invoke(IPC.miscSheetCreate, projectId, name),
  deleteMiscSheet: (sheetId: number): Promise<void> =>
    ipcRenderer.invoke(IPC.miscSheetDelete, sheetId),
  pasteMiscSheets: (
    projectId: number,
    sourceIds: number[],
    insertAt: number,
  ): Promise<MiscSheetSummary[]> =>
    ipcRenderer.invoke(IPC.miscSheetPaste, projectId, sourceIds, insertAt),
  copyMiscSheetsFromProject: (
    projectId: number,
    sourceIds: number[],
  ): Promise<MiscSheetSummary[]> =>
    ipcRenderer.invoke(IPC.miscSheetCopyFromProject, projectId, sourceIds),
  saveMiscSheetList: (
    projectId: number,
    sheets: MiscSheetSummary[],
  ): Promise<MiscSheetSummary[]> =>
    ipcRenderer.invoke(IPC.miscSheetListSave, projectId, sheets),
  getMiscSheet: (sheetId: number): Promise<MiscSheet> =>
    ipcRenderer.invoke(IPC.miscSheetGet, sheetId),
  saveMiscSheet: (request: SaveMiscSheetRequest): Promise<MiscSheet> =>
    ipcRenderer.invoke(IPC.miscSheetSave, request),
  /** 家具・設備入力表（家具計算書） */
  listFurnitureSheets: (projectId: number): Promise<FurnitureSheetSummary[]> =>
    ipcRenderer.invoke(IPC.furnitureSheetList, projectId),
  createFurnitureSheet: (
    projectId: number,
    name: string,
    kind: string,
  ): Promise<FurnitureSheetSummary> =>
    ipcRenderer.invoke(IPC.furnitureSheetCreate, projectId, name, kind),
  deleteFurnitureSheet: (sheetId: number): Promise<void> =>
    ipcRenderer.invoke(IPC.furnitureSheetDelete, sheetId),
  pasteFurnitureSheets: (
    projectId: number,
    sourceIds: number[],
    insertAt: number,
  ): Promise<FurnitureSheetSummary[]> =>
    ipcRenderer.invoke(IPC.furnitureSheetPaste, projectId, sourceIds, insertAt),
  copyFurnitureSheetsFromProject: (
    projectId: number,
    sourceIds: number[],
  ): Promise<FurnitureSheetSummary[]> =>
    ipcRenderer.invoke(IPC.furnitureSheetCopyFromProject, projectId, sourceIds),
  saveFurnitureSheetList: (
    projectId: number,
    sheets: FurnitureSheetSummary[],
  ): Promise<FurnitureSheetSummary[]> =>
    ipcRenderer.invoke(IPC.furnitureSheetListSave, projectId, sheets),
  getFurnitureSheet: (sheetId: number): Promise<FurnitureSheet> =>
    ipcRenderer.invoke(IPC.furnitureSheetGet, sheetId),
  /** 建具明細作成表を取る（無ければ作る。1工事に1枚。建具表と取り合った状態で返る） */
  ensureFittingDetailSheet: (projectId: number): Promise<FurnitureSheet> =>
    ipcRenderer.invoke(IPC.fittingDetailSheetEnsure, projectId),
  saveFurnitureSheet: (
    request: SaveFurnitureSheetRequest,
  ): Promise<FurnitureSheet> =>
    ipcRenderer.invoke(IPC.furnitureSheetSave, request),
  getFurnitureBaseSettings: (kind: string): Promise<FurnitureSettings> =>
    ipcRenderer.invoke(IPC.furnitureBaseSettingsGet, kind),
  saveFurnitureBaseSettings: (
    kind: string,
    settings: FurnitureSettings,
  ): Promise<FurnitureSettings> =>
    ipcRenderer.invoke(IPC.furnitureBaseSettingsSave, kind, settings),
  /** ピット計算書（Ｐ１・Ｐ２…の四角の平面と天井付き梁型） */
  getPitSheet: (estimateRowId: number): Promise<PitSheet> =>
    ipcRenderer.invoke(IPC.pitSheetGet, estimateRowId),
  savePitSheet: (request: SavePitSheetRequest): Promise<PitSheet> =>
    ipcRenderer.invoke(IPC.pitSheetSave, request),
  /** 耐火被覆・塗装積算入力のリスト（階別リスト＝柱・梁／階共通リスト） */
  getFireproofSheet: (projectId: number): Promise<FireproofSheetRecord> =>
    ipcRenderer.invoke(IPC.fireproofSheetGet, projectId),
  saveFireproofSheet: (
    request: SaveFireproofSheetRequest,
  ): Promise<FireproofSheetRecord> =>
    ipcRenderer.invoke(IPC.fireproofSheetSave, request),
  /** 転記入力表（集計書兼工事マスターへ直接計上する1明細入力） */
  listTransferRows: (projectId: number): Promise<TransferRow[]> =>
    ipcRenderer.invoke(IPC.transferRowsList, projectId),
  saveTransferRows: (
    request: SaveTransferRowsRequest,
  ): Promise<TransferRow[]> =>
    ipcRenderer.invoke(IPC.transferRowsSave, request),
  /** 集計処理（集計書兼工事マスターと集計詳細データを作る） */
  runAggregation: (projectId: number): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateRun, projectId),
  /** 計算書の「マスター作成」：集計実行と同じ処理で工事マスター・セット明細マスターを最新にする */
  buildProjectMasters: (
    projectId: number,
  ): Promise<{ aggregateCount: number; assembliesAdded: number }> =>
    ipcRenderer.invoke(IPC.aggregateBuildMasters, projectId),
  getAggregate: (projectId: number, runId?: number): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateGet, projectId, runId),
  listAggregateRuns: (projectId: number): Promise<AggregateRun[]> =>
    ipcRenderer.invoke(IPC.aggregateRuns, projectId),
  /** 部位別入力表のチェック列（部位ごとの名称と数量） */
  getEstimateRowChecks: (
    projectId: number,
    materialCategory: string,
  ): Promise<EstimateRowCheck[]> =>
    ipcRenderer.invoke(IPC.estimateRowChecks, projectId, materialCategory),
  /** 集計書兼工事マスターで直した内容を計算書・明細マスターへ書き戻して集計し直す */
  saveAggregateEdits: (
    request: SaveAggregateEditsRequest,
  ): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateSaveEdits, request),
  /** 選んだ計算書明細の下へ、物件内の全該当セットに明細を足す */
  addDetailToSets: (
    request: AddDetailToSetsRequest,
  ): Promise<AddDetailToSetsResult> =>
    ipcRenderer.invoke(IPC.aggregateAddDetailToSets, request),
  /** 不要明細の印を付ける／外す（内訳書へ飛ばさず工種科目の最後にまとめる） */
  setDetailUnused: (request: SetDetailUnusedRequest): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateSetUnused, request),
  /** 集計書へ明細行を手で挿入する（選んだ行の直後） */
  insertAggregateManualItem: (
    request: InsertAggregateManualItemRequest,
  ): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateManualInsert, request),
  /** 集計書へ手で挿入した明細行を消す */
  deleteAggregateManualItem: (
    request: DeleteAggregateManualItemRequest,
  ): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateManualDelete, request),
  /** 手で挿入した明細行の付き先を別の明細へ付け直す（上付き・下付きはそのまま） */
  moveAggregateManualItem: (
    request: MoveAggregateManualItemRequest,
  ): Promise<AggregateView> =>
    ipcRenderer.invoke(IPC.aggregateManualMove, request),
  /** 型枠転記（算出結果の履歴と転記入力表を更新） */
  getFormworkTransfer: (projectId: number): Promise<FormworkTransferView> =>
    ipcRenderer.invoke(IPC.formworkTransferGet, projectId),
  runFormworkTransfer: (
    request: RunFormworkTransferRequest,
  ): Promise<RunFormworkTransferResult> =>
    ipcRenderer.invoke(IPC.formworkTransferRun, request),
  /** ④の表で並び替えた順を転記入力表へ反映する */
  reorderFormworkRows: (
    request: ReorderFormworkRowsRequest,
  ): Promise<FormworkTransferView> =>
    ipcRenderer.invoke(IPC.formworkTransferReorder, request),
  deleteFormworkRun: (
    request: DeleteFormworkRunRequest,
  ): Promise<FormworkTransferView> =>
    ipcRenderer.invoke(IPC.formworkTransferDeleteRun, request),
  /** 内訳書（集計書兼工事マスターからの変換転記） */
  getBreakdown: (
    projectId: number,
    versionId?: number,
  ): Promise<BreakdownView> =>
    ipcRenderer.invoke(IPC.breakdownGet, projectId, versionId),
  listBreakdownVersions: (projectId: number): Promise<BreakdownVersion[]> =>
    ipcRenderer.invoke(IPC.breakdownVersions, projectId),
  transferBreakdown: (
    projectId: number,
    newRound?: boolean,
    grouping?: BreakdownGrouping,
    runId?: number,
  ): Promise<BreakdownView> =>
    ipcRenderer.invoke(
      IPC.breakdownTransfer,
      projectId,
      newRound,
      grouping,
      runId,
    ),
  saveBreakdownRows: (
    request: SaveBreakdownRowsRequest,
  ): Promise<BreakdownRowRecord[]> =>
    ipcRenderer.invoke(IPC.breakdownSaveRows, request),
  saveBreakdownSettings: (
    settings: BreakdownSettingsRecord,
  ): Promise<BreakdownSettingsRecord> =>
    ipcRenderer.invoke(IPC.breakdownSaveSettings, settings),
  saveBreakdownSettingsAsDefault: (projectId: number): Promise<void> =>
    ipcRenderer.invoke(IPC.breakdownSaveSettingsAsDefault, projectId),
  confirmBreakdownVersion: (
    versionId: number,
  ): Promise<BreakdownVersion | null> =>
    ipcRenderer.invoke(IPC.breakdownConfirm, versionId),
  deleteBreakdownVersion: (versionId: number): Promise<void> =>
    ipcRenderer.invoke(IPC.breakdownDeleteVersion, versionId),
  exportBreakdown: (
    request: BreakdownExportRequest,
  ): Promise<BreakdownExportResult> =>
    ipcRenderer.invoke(IPC.breakdownExport, request),
  /** 画面の罫線（細い線・太い線）の設定。未設定なら null */
  getLineStyles: (): Promise<LineStyleSettings | null> =>
    ipcRenderer.invoke(IPC.lineStylesGet),
  saveLineStyles: (settings: LineStyleSettings): Promise<LineStyleSettings> =>
    ipcRenderer.invoke(IPC.lineStylesSave, settings),
  /** 罫線の設定が変わったとき（他ウィンドウで直した場合にも追従する） */
  onLineStylesChanged: (
    listener: (settings: LineStyleSettings) => void,
  ): void => {
    ipcRenderer.on(IPC.lineStylesChanged, (_event, settings) =>
      listener(settings as LineStyleSettings),
    );
  },
  /** 入力欄の文字倍率。未設定なら 1 */
  getInputFontScale: (): Promise<InputFontScale> =>
    ipcRenderer.invoke(IPC.inputFontScaleGet),
  saveInputFontScale: (scale: InputFontScale): Promise<InputFontScale> =>
    ipcRenderer.invoke(IPC.inputFontScaleSave, scale),
  onInputFontScaleChanged: (
    listener: (scale: InputFontScale) => void,
  ): void => {
    ipcRenderer.on(IPC.inputFontScaleChanged, (_event, scale) =>
      listener(scale as InputFontScale),
    );
  },
  /** 表の行の高さ。未設定なら今の高さ */
  getTableRowHeights: (): Promise<TableRowHeights> =>
    ipcRenderer.invoke(IPC.tableRowHeightsGet),
  saveTableRowHeights: (
    settings: TableRowHeights,
  ): Promise<TableRowHeights> =>
    ipcRenderer.invoke(IPC.tableRowHeightsSave, settings),
  onTableRowHeightsChanged: (
    listener: (settings: TableRowHeights) => void,
  ): void => {
    ipcRenderer.on(IPC.tableRowHeightsChanged, (_event, settings) =>
      listener(settings as TableRowHeights),
    );
  },
  /** チェック表：管理用部位の番号 → 計上する部位番号の並び（例 "10-19"） */
  getCheckSheetPartMap: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke(IPC.checkSheetPartMapGet),
  saveCheckSheetPartMap: (
    map: Record<string, string>,
  ): Promise<Record<string, string>> =>
    ipcRenderer.invoke(IPC.checkSheetPartMapSave, map),
  /** チェック表に出す列（管理用部位の番号）。未設定なら null＝使われた列だけ出す */
  getCheckSheetShownParts: (): Promise<number[] | null> =>
    ipcRenderer.invoke(IPC.checkSheetShownPartsGet),
  saveCheckSheetShownParts: (partIds: number[]): Promise<number[]> =>
    ipcRenderer.invoke(IPC.checkSheetShownPartsSave, partIds),
  /** 取り合いの欠除：この面積以下は差し引かない */
  getDeductionLimit: (): Promise<number> =>
    ipcRenderer.invoke(IPC.deductionLimitGet),
  saveDeductionLimit: (limit: number): Promise<number> =>
    ipcRenderer.invoke(IPC.deductionLimitSave, limit),
  /** 計算書の下段の初期状態（CalcSet[] のJSON。未保存なら null） */
  getLowerTemplate: (kind: LowerTemplateKind): Promise<string | null> =>
    ipcRenderer.invoke(IPC.lowerTemplateGet, kind),
  saveLowerTemplate: (
    kind: LowerTemplateKind,
    json: string,
  ): Promise<string> => ipcRenderer.invoke(IPC.lowerTemplateSave, kind, json),
  listFittings: (projectId: number): Promise<Fitting[]> =>
    ipcRenderer.invoke(IPC.fittingsList, projectId),
  saveFittings: (request: SaveFittingsRequest): Promise<Fitting[]> =>
    ipcRenderer.invoke(IPC.fittingsSave, request),
  /** 建具表が別のウィンドウで保存されたときに受け取る */
  onFittingsChanged: (handler: (projectId: number) => void): (() => void) => {
    const listener = (_event: unknown, projectId: number): void =>
      handler(projectId);
    ipcRenderer.on(IPC.fittingsChanged, listener);
    return () => ipcRenderer.removeListener(IPC.fittingsChanged, listener);
  },
  /** 計算書から追加された建具の出所（部屋計算書・家具計算書） */
  listFittingSources: (projectId: number): Promise<FittingSource[]> =>
    ipcRenderer.invoke(IPC.fittingSourcesList, projectId),
  /** 建具記号を計算式へ入れるときに、部位ごとにどの数値を採るか */
  getFittingPartValues: (): Promise<FittingPartValue[]> =>
    ipcRenderer.invoke(IPC.fittingPartValuesGet),
  saveFittingPartValues: (
    values: FittingPartValue[],
  ): Promise<FittingPartValue[]> =>
    ipcRenderer.invoke(IPC.fittingPartValuesSave, values),
  getProjectLedger: (): Promise<ProjectLedger> =>
    ipcRenderer.invoke(IPC.projectLedger),
  createProject: (name: string): Promise<ProjectSummary> =>
    ipcRenderer.invoke(IPC.projectCreate, name),
  copyProject: (sourceId: number, name: string): Promise<ProjectSummary> =>
    ipcRenderer.invoke(IPC.projectCopy, sourceId, name),
  saveProject: (request: SaveProjectRequest): Promise<ProjectSummary> =>
    ipcRenderer.invoke(IPC.projectSave, request),
  reorderProjects: (orderedIds: number[]): Promise<ProjectSummary[]> =>
    ipcRenderer.invoke(IPC.projectReorder, orderedIds),
  saveProjectFields: (fields: ProjectField[]): Promise<ProjectField[]> =>
    ipcRenderer.invoke(IPC.projectFieldsSave, fields),
  /** 物件を別ウィンドウで開く（複数物件の同時作業）。menu を渡すとその画面を開いた状態で出す */
  openProjectWindow: (projectId: number, menu?: string): Promise<void> =>
    ipcRenderer.invoke(IPC.projectOpenWindow, projectId, menu),
  /** 計算書の横に、その工事の建具表を開く */
  openFittingsWindow: (projectId: number): Promise<void> =>
    ipcRenderer.invoke(IPC.openFittingsWindow, projectId),
  /** 積算データの保存場所と件数 */
  getBackupInfo: (): Promise<BackupInfo> => ipcRenderer.invoke(IPC.backupInfo),
  /** 積算データを1ファイルに保存（バックアップ） */
  createBackup: (): Promise<BackupResult> =>
    ipcRenderer.invoke(IPC.backupCreate),
  /** 保存した積算データから復元 */
  restoreBackup: (): Promise<BackupResult> =>
    ipcRenderer.invoke(IPC.backupRestore),
  /** 選んだ1工事だけを1ファイルに掃き出す（パソコン間のデータ移動用） */
  exportProjectFile: (projectId: number): Promise<ProjectFileResult> =>
    ipcRenderer.invoke(IPC.projectFileExport, projectId),
  /** 1物件の掃き出しファイルを読み込む */
  importProjectFile: (): Promise<ProjectFileResult> =>
    ipcRenderer.invoke(IPC.projectFileImport),
  /** 選んだ工事を消す（計算書・集計なども全部いっしょに消える） */
  deleteProject: (projectId: number): Promise<ProjectFileResult> =>
    ipcRenderer.invoke(IPC.projectFileDelete, projectId),
  /** 今の画面を選んだ用紙でプリンターへ */
  printPaper: (paper: PrintPaper): Promise<PrintResult> =>
    ipcRenderer.invoke(IPC.printPaper, paper),
  /** 今の画面を選んだ用紙のPDFで保存 */
  printPdf: (defaultName: string, paper: PrintPaper): Promise<PrintResult> =>
    ipcRenderer.invoke(IPC.printPdf, defaultName, paper),
  /** 今の画面の表を入力表ごとのシートでエクセル保存（式なし・数字のみ） */
  exportScreenExcel: (request: ScreenExcelRequest): Promise<PrintResult> =>
    ipcRenderer.invoke(IPC.screenExcel, request),
  closeWindow: (): Promise<void> => ipcRenderer.invoke(IPC.windowClose),
  /** 文字が入らなくなったときに、この画面へ入力先（フォーカス）を戻す */
  focusWindow: (): Promise<void> => ipcRenderer.invoke(IPC.windowFocus),
  /** クリップボードの画像（Shift+Windows+S の切り取りなど）をdata URLで受け取る。無ければ空文字 */
  readClipboardImage: (): Promise<{ image: string; note: string }> =>
    ipcRenderer.invoke(IPC.clipboardImage),

  /** 図面のPDF・画像ファイルを選んで取り込む（PDFは指定ページを画像にする） */
  openDrawingFile: (
    page: number,
  ): Promise<{ image: string; pdf: string; note: string }> =>
    ipcRenderer.invoke(IPC.drawingOpen, page),

  /** 図面のPDF・画像ファイルをまとめて複数選んで取り込む（items は選んだ順） */
  openDrawingFiles: (
    page: number,
  ): Promise<{
    image: string;
    pdf: string;
    note: string;
    items: { image: string; pdf: string; note: string }[];
  }> => ipcRenderer.invoke(IPC.drawingOpen, page, true),

  /** 欄に入ったときにWindowsの日本語入力を切り替える（戻り値は調べるための記録） */
  setImeMode: (mode: ImeMode): Promise<string> =>
    ipcRenderer.invoke(IPC.imeMode, mode),

  /** 画面全体の表示倍率を変える（1 が標準。0.5〜1.6 の範囲） */
  setZoomFactor: (factor: number): void => {
    const clamped = Math.min(Math.max(factor, 0.5), 1.6);
    webFrame.setZoomFactor(clamped);
  },

  /** 明細入力を独立したウィンドウで開く */
  openCalcWindow: (title: string): Promise<void> =>
    ipcRenderer.invoke(IPC.calcWindowOpen, title),
  /** 元の画面 → 明細入力ウィンドウへ内容を渡す */
  pushCalcWindow: (state: CalcWindowState): Promise<void> =>
    ipcRenderer.invoke(IPC.calcWindowPush, state),
  /** 明細入力ウィンドウ → 元の画面へ入力を返す */
  applyCalcWindow: (parentId: number, input: CalcWindowInput): Promise<void> =>
    ipcRenderer.invoke(IPC.calcWindowApply, parentId, input),
  /** 明細入力ウィンドウの読み込み完了を元の画面へ伝える */
  readyCalcWindow: (parentId: number): Promise<void> =>
    ipcRenderer.invoke(IPC.calcWindowReady, parentId),
  /** 他のウィンドウで工事（工事概要・台帳）が直されたときに受け取る */
  onProjectChanged: (
    handler: (project: ProjectSummary) => void,
  ): (() => void) => {
    const listener = (_event: unknown, project: ProjectSummary): void =>
      handler(project);
    ipcRenderer.on(IPC.projectChanged, listener);
    return () => ipcRenderer.removeListener(IPC.projectChanged, listener);
  },
  /** 明細入力ウィンドウ側で内容を受け取る */
  onCalcWindowState: (
    handler: (state: CalcWindowState) => void,
  ): (() => void) => {
    const listener = (_event: unknown, state: CalcWindowState): void =>
      handler(state);
    ipcRenderer.on(IPC.calcWindowState, listener);
    return () => ipcRenderer.removeListener(IPC.calcWindowState, listener);
  },
  /** 元の画面側で入力・読み込み完了・ウィンドウの終了を受け取る */
  onCalcWindowInput: (
    handler: (input: CalcWindowInput) => void,
  ): (() => void) => {
    const listener = (_event: unknown, input: CalcWindowInput): void =>
      handler(input);
    ipcRenderer.on(IPC.calcWindowInput, listener);
    return () => ipcRenderer.removeListener(IPC.calcWindowInput, listener);
  },
  onCalcWindowReady: (handler: () => void): (() => void) => {
    const listener = (): void => handler();
    ipcRenderer.on(IPC.calcWindowReady, listener);
    return () => ipcRenderer.removeListener(IPC.calcWindowReady, listener);
  },
  onCalcWindowClosed: (handler: () => void): (() => void) => {
    const listener = (): void => handler();
    ipcRenderer.on(IPC.calcWindowClosed, listener);
    return () => ipcRenderer.removeListener(IPC.calcWindowClosed, listener);
  },
};

export type SekisanApi = typeof api;

contextBridge.exposeInMainWorld("sekisan", api);
