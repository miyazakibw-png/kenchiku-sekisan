import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "fs";
import { dirname, join } from "path";
import { fileToDataUrl, readWindowsClipboardImage } from "./clipboardImage";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  screen,
  shell,
  webContents,
  type Rectangle,
  type WebContents,
} from "electron";
import { electronApp, is, optimizer } from "@electron-toolkit/utils";
import {
  backupDatabaseTo,
  checkBackupFile,
  closeDatabase,
  getDatabase,
  getDatabasePath,
  getRawConnection,
  initDatabase,
  restoreDatabaseFrom,
  schema,
} from "./db";
import {
  autoBackupFileName,
  backupFileName,
  expiredAutoBackups,
  rollbackFileName,
} from "../core/backup/backupName";
import {
  copyBasicDetailsToProject,
  listDetailChangeLogs,
  listDetails,
  listProjectDetailsInUse,
  listMasterOptions,
  saveDetails,
  syncProjectDetailsToBasic,
} from "./services/detailService";
import {
  addDetailToSets,
  buildItemFromDetail,
  listAssemblies,
  tidyAutoAssemblies,
  listAssemblyMasterOptions,
  mergeAssemblies,
  promoteAssemblyToBasic,
  deleteAssembly,
  saveAssembly,
} from "./services/assemblyService";
import {
  copyProject,
  createProject,
  getProject,
  listProjectLedger,
  nextManagementNo,
  reorderProjects,
  saveProject,
  saveProjectFields,
} from "./services/projectService";
import {
  checkProjectFile,
  deleteProjectFully,
  exportProjectFile,
  importProjectFile,
} from "./services/projectFileService";
import { listSubjects, saveSubjects } from "./services/subjectService";
import {
  listBasicMasters,
  saveBasicMaster,
} from "./services/basicMasterService";
import {
  copyBasicMastersToProject,
  listProjectBasicMasters,
  listProjectSubjects,
  projectMasterKinds,
  saveProjectBasicMaster,
  saveProjectSubjects,
  syncProjectBasicMasterToBasic,
} from "./services/projectMasterService";
import {
  getFittingPartValues,
  listFittings,
  listFittingSources,
  saveFittingPartValues,
  saveFittings,
} from "./services/fittingService";
import {
  listEstimateRows,
  listFilledCalcSheets,
  listSheetDrawingSources,
  saveEstimateRows,
} from "./services/estimateRowService";
import {
  getDeductionLimit,
  getLowerTemplate,
  getRoomSheet,
  listRoomSheets,
  registerRoomFitting,
  saveDeductionLimit,
  saveLowerTemplate,
  saveRoomSheet,
} from "./services/roomSheetService";
import {
  getFrameSheet,
  listFrameRooms,
  listFrameSheets,
  saveFrameSheet,
} from "./services/frameSheetService";
import {
  getGeneralSheet,
  saveGeneralSheet,
} from "./services/generalSheetService";
import {
  createMiscSheet,
  deleteMiscSheet,
  getMiscSheet,
  listMiscSheets,
  pasteMiscSheets,
  copyMiscSheetsFromProject,
  saveMiscSheet,
  saveMiscSheetList,
} from "./services/miscSheetService";
import {
  createFurnitureSheet,
  deleteFurnitureSheet,
  ensureFittingDetailSheet,
  getFurnitureBaseSettings,
  getFurnitureSheet,
  listFurnitureSheets,
  pasteFurnitureSheets,
  copyFurnitureSheetsFromProject,
  saveFurnitureBaseSettings,
  saveFurnitureSheet,
  saveFurnitureSheetList,
} from "./services/furnitureSheetService";
import { getPitSheet, savePitSheet } from "./services/pitSheetService";
import {
  getFireproofSheet,
  saveFireproofSheet,
} from "./services/fireproofService";
import { getLineStyles, saveLineStyles } from "./services/lineStyleService";
import {
  getInputFontScale,
  saveInputFontScale,
} from "./services/inputFontScaleService";
import {
  getTableRowHeights,
  saveTableRowHeights,
} from "./services/tableRowHeightService";
import {
  getCheckSheetPartMap,
  getCheckSheetShownParts,
  saveCheckSheetPartMap,
  saveCheckSheetShownParts,
} from "./services/checkSheetService";
import {
  listTransferRows,
  saveTransferRows,
} from "./services/transferRowService";
import {
  deleteAggregateManualItem,
  moveAggregateManualItem,
  getAggregate,
  collectEstimateRowChecks,
  insertAggregateManualItem,
  listAggregateRuns,
  runAggregation,
  buildProjectMasters,
  saveAggregateEdits,
  setDetailUnused,
} from "./services/aggregationService";
import {
  deleteFormworkRun,
  getFormworkTransfer,
  reorderFormworkTransfer,
  runFormworkTransfer,
} from "./services/formworkTransferService";
import {
  confirmBreakdownVersion,
  deleteBreakdownVersion,
  getBreakdown,
  listBreakdownVersions,
  saveBreakdownRows,
  saveBreakdownSettings,
  saveBreakdownSettingsAsDefault,
  transferBreakdown,
} from "./services/breakdownService";
import { buildExport, writeExport } from "./services/breakdownExportService";
import { toScreenWorkbook } from "../core/export/screenSheet";
import type { FittingPartValue } from "../core/fittings/partValue";
import type { FurnitureSettings } from "../core/furniture/furnitureSheet";
import type { CalcWindowInput, CalcWindowState } from "../shared/calcWindow";
import { IPC } from "../shared/ipc";
import { setImeMode } from "./ime";
import type {
  BackupInfo,
  ImeMode,
  InputFontScale,
  TableRowHeights,
  LineStyleSettings,
  BackupResult,
  ProjectFileResult,
  PrintPaper,
  PrintResult,
  ScreenExcelRequest,
  BasicMasterKind,
  SaveBasicMasterRequest,
  BreakdownExportRequest,
  BreakdownExportResult,
  BreakdownGrouping,
  BreakdownSettingsRecord,
  SaveBreakdownRowsRequest,
  MiscSheetSummary,
  FurnitureSheetSummary,
  ProjectField,
  SaveAssemblyRequest,
  SaveDetailsRequest,
  SaveEstimateRowsRequest,
  SaveFittingsRequest,
  SaveFrameSheetRequest,
  SaveGeneralSheetRequest,
  SaveMiscSheetRequest,
  SaveFurnitureSheetRequest,
  SavePitSheetRequest,
  SaveFireproofSheetRequest,
  SaveProjectRequest,
  SaveRoomSheetRequest,
  DeleteAggregateManualItemRequest,
  InsertAggregateManualItemRequest,
  AddDetailToSetsRequest,
  MoveAggregateManualItemRequest,
  SaveAggregateEditsRequest,
  DeleteFormworkRunRequest,
  ReorderFormworkRowsRequest,
  RunFormworkTransferRequest,
  SaveTransferRowsRequest,
  SetDetailUnusedRequest,
  SubjectDraft,
  LowerTemplateKind,
} from "../shared/types";
import { rememberWindowState, savedBounds, wasMaximized } from "./windowState";
import { splitHalves } from "./windowLayout";

/** 物件ごとに独立したウィンドウで開けるようにする（複数物件の同時作業用）。
 *  menu を渡すとその画面を開いた状態で出す（例：集計書を開いたまま内訳書を別窓で見る） */
function createWindow(projectId?: number, menu?: string): void {
  const window = new BrowserWindow({
    ...savedBounds("main", { width: 1440, height: 900 }),
    show: false,
    title: "建築積算システム",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
    },
  });

  // 前回使った大きさ・位置を覚えておき、次に開いたとき同じ大きさで出す
  rememberWindowState(window, "main");
  if (wasMaximized("main")) window.maximize();

  // 出したあと画面（webContents）にも入力先を渡す（Windowsで文字が入らないことへの備え）
  window.on("ready-to-show", () => {
    window.show();
    window.focus();
    window.webContents.focus();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  const hash =
    projectId === undefined
      ? ""
      : `project=${projectId}${menu === undefined ? "" : `&menu=${menu}`}`;

  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    window.loadURL(
      hash
        ? `${process.env["ELECTRON_RENDERER_URL"]}#${hash}`
        : process.env["ELECTRON_RENDERER_URL"],
    );
  } else {
    window.loadFile(
      join(__dirname, "../renderer/index.html"),
      hash ? { hash } : undefined,
    );
  }
}

/** 工事ごとに建具表を開くウィンドウ */
const fittingsWindows = new Map<number, BrowserWindow>();

function createFittingsWindow(projectId: number, bounds: Rectangle): void {
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    title: "建具表",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
    },
  });
  fittingsWindows.set(projectId, window);

  window.on("ready-to-show", () => {
    window.show();
    window.focus();
    window.webContents.focus();
  });
  window.on("closed", () => {
    if (fittingsWindows.get(projectId) === window)
      fittingsWindows.delete(projectId);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  const hash = `project=${projectId}&menu=fittings`;
  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    void window.loadURL(`${process.env["ELECTRON_RENDERER_URL"]}#${hash}`);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"), { hash });
  }
}

/** 明細入力ウィンドウ（親のwebContents ID → 子ウィンドウ） */
const calcWindows = new Map<number, BrowserWindow>();

/**
 * 明細入力（セット明細計算表）を独立したウィンドウで開く。
 * 入力の中身は元の画面が持ち、ウィンドウとは表示（親→子）と入力（子→親）をやり取りする。
 */
function openCalcWindow(parent: WebContents, title: string): void {
  const opened = calcWindows.get(parent.id);
  if (opened && !opened.isDestroyed()) {
    opened.focus();
    return;
  }

  const window = new BrowserWindow({
    ...savedBounds("calc", { width: 1180, height: 620 }),
    show: false,
    title,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
    },
  });
  calcWindows.set(parent.id, window);
  rememberWindowState(window, "calc");
  if (wasMaximized("calc")) window.maximize();

  window.on("ready-to-show", () => {
    window.show();
    window.focus();
    window.webContents.focus();
  });
  window.on("closed", () => {
    calcWindows.delete(parent.id);
    if (!parent.isDestroyed()) parent.send(IPC.calcWindowClosed);
  });

  const hash = `calc=${parent.id}`;
  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    void window.loadURL(`${process.env["ELECTRON_RENDERER_URL"]}#${hash}`);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"), { hash });
  }
}

/**
 * 欄に文字が入らなくなったときの復帰。
 * Windowsでは確認の窓などを出したあと、窓が「操作できない状態」のまま残ることがあるので、
 * すべての窓を操作できる状態に戻し、指定の窓へ入力先を渡す。
 */
function recoverInput(target: BrowserWindow | null): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue;
    window.setEnabled(true);
    if (window.isMinimized()) window.restore();
  }
  const window =
    target && !target.isDestroyed()
      ? target
      : (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]);
  if (!window || window.isDestroyed()) return;
  window.show();
  window.focus();
  window.webContents.focus();
}

/** 保存ダイアログを開く場所（ドキュメントの実フォルダ。ライブラリの既定先が無いときは作る） */
function saveDialogDir(): string {
  const dir = app.getPath("documents");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC.masterOptions, (_event, projectId: number | null = null) =>
    listMasterOptions(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.basicMastersList,
    (_event, projectId: number | null = null) =>
      projectId === null
        ? listBasicMasters(getDatabase())
        : listProjectBasicMasters(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.basicMasterSave,
    (_event, request: SaveBasicMasterRequest) => {
      const projectId = request.projectId ?? null;
      return projectId === null
        ? saveBasicMaster(getDatabase(), request.kind, request.rows)
        : saveProjectBasicMaster(
            getDatabase(),
            projectId,
            request.kind,
            request.rows,
          );
    },
  );
  ipcMain.handle(
    IPC.basicMasterSyncToBasic,
    (_event, projectId: number, kind: BasicMasterKind) =>
      syncProjectBasicMasterToBasic(getDatabase(), projectId, kind),
  );
  ipcMain.handle(IPC.subjectsList, (_event, projectId: number | null = null) =>
    projectId === null
      ? listSubjects(getDatabase())
      : listProjectSubjects(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.subjectsSave,
    (_event, rows: SubjectDraft[], projectId: number | null = null) =>
      projectId === null
        ? saveSubjects(getDatabase(), rows)
        : saveProjectSubjects(getDatabase(), projectId, rows),
  );
  ipcMain.handle(
    IPC.projectMastersCopy,
    (_event, projectId: number, overwrite = false) =>
      copyBasicMastersToProject(getDatabase(), projectId, overwrite),
  );
  ipcMain.handle(IPC.projectMastersKinds, (_event, projectId: number) =>
    projectMasterKinds(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.estimateRowsList, (_event, projectId: number) =>
    listEstimateRows(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.estimateRowsFilledSheets, (_event, projectId: number) =>
    listFilledCalcSheets(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.sheetDrawingSources, (_event, projectId: number) =>
    listSheetDrawingSources(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.estimateRowsSave,
    (_event, request: SaveEstimateRowsRequest) =>
      saveEstimateRows(getDatabase(), request),
  );
  ipcMain.handle(IPC.roomSheetGet, (_event, estimateRowId: number) =>
    getRoomSheet(getDatabase(), estimateRowId),
  );
  ipcMain.handle(IPC.roomSheetSave, (_event, request: SaveRoomSheetRequest) =>
    saveRoomSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.roomSheetList, (_event, projectId: number) =>
    listRoomSheets(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.roomFittingRegister,
    (
      _event,
      projectId: number,
      fitting: {
        symbol: string;
        width: number | null;
        height: number | null;
        sillHeight: number | null;
      },
      overwrite?: boolean,
      estimateRowId?: number | null,
    ) =>
      registerRoomFitting(
        getDatabase(),
        projectId,
        fitting,
        overwrite ?? false,
        estimateRowId ?? null,
      ),
  );
  ipcMain.handle(IPC.frameSheetGet, (_event, estimateRowId: number) =>
    getFrameSheet(getDatabase(), estimateRowId),
  );
  ipcMain.handle(IPC.frameSheetSave, (_event, request: SaveFrameSheetRequest) =>
    saveFrameSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.frameSheetList, (_event, projectId: number) =>
    listFrameSheets(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.frameRoomsList, (_event, projectId: number) =>
    listFrameRooms(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.generalSheetGet, (_event, estimateRowId: number) =>
    getGeneralSheet(getDatabase(), estimateRowId),
  );
  ipcMain.handle(
    IPC.generalSheetSave,
    (_event, request: SaveGeneralSheetRequest) =>
      saveGeneralSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.miscSheetList, (_event, projectId: number) =>
    listMiscSheets(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.miscSheetCreate,
    (_event, projectId: number, name: string) =>
      createMiscSheet(getDatabase(), projectId, name),
  );
  ipcMain.handle(IPC.miscSheetDelete, (_event, sheetId: number) => {
    deleteMiscSheet(getDatabase(), sheetId);
  });
  ipcMain.handle(
    IPC.miscSheetPaste,
    (_event, projectId: number, sourceIds: number[], insertAt: number) =>
      pasteMiscSheets(getDatabase(), projectId, sourceIds, insertAt),
  );
  ipcMain.handle(
    IPC.miscSheetCopyFromProject,
    (_event, projectId: number, sourceIds: number[]) =>
      copyMiscSheetsFromProject(getDatabase(), projectId, sourceIds),
  );
  ipcMain.handle(
    IPC.miscSheetListSave,
    (_event, projectId: number, sheets: MiscSheetSummary[]) =>
      saveMiscSheetList(getDatabase(), projectId, sheets),
  );
  ipcMain.handle(IPC.miscSheetGet, (_event, sheetId: number) =>
    getMiscSheet(getDatabase(), sheetId),
  );
  ipcMain.handle(IPC.miscSheetSave, (_event, request: SaveMiscSheetRequest) =>
    saveMiscSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.furnitureSheetList, (_event, projectId: number) =>
    listFurnitureSheets(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.furnitureSheetCreate,
    (_event, projectId: number, name: string, kind: string) =>
      createFurnitureSheet(getDatabase(), projectId, name, kind),
  );
  ipcMain.handle(IPC.furnitureSheetDelete, (_event, sheetId: number) => {
    deleteFurnitureSheet(getDatabase(), sheetId);
  });
  ipcMain.handle(
    IPC.furnitureSheetPaste,
    (_event, projectId: number, sourceIds: number[], insertAt: number) =>
      pasteFurnitureSheets(getDatabase(), projectId, sourceIds, insertAt),
  );
  ipcMain.handle(
    IPC.furnitureSheetCopyFromProject,
    (_event, projectId: number, sourceIds: number[]) =>
      copyFurnitureSheetsFromProject(getDatabase(), projectId, sourceIds),
  );
  ipcMain.handle(
    IPC.furnitureSheetListSave,
    (_event, projectId: number, sheets: FurnitureSheetSummary[]) =>
      saveFurnitureSheetList(getDatabase(), projectId, sheets),
  );
  ipcMain.handle(IPC.furnitureSheetGet, (_event, sheetId: number) =>
    getFurnitureSheet(getDatabase(), sheetId),
  );
  ipcMain.handle(IPC.fittingDetailSheetEnsure, (_event, projectId: number) =>
    ensureFittingDetailSheet(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.furnitureSheetSave,
    (_event, request: SaveFurnitureSheetRequest) =>
      saveFurnitureSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.furnitureBaseSettingsGet, (_event, kind: string) =>
    getFurnitureBaseSettings(getDatabase(), kind),
  );
  ipcMain.handle(
    IPC.furnitureBaseSettingsSave,
    (_event, kind: string, settings: FurnitureSettings) =>
      saveFurnitureBaseSettings(getDatabase(), kind, settings),
  );
  ipcMain.handle(IPC.pitSheetGet, (_event, estimateRowId: number) =>
    getPitSheet(getDatabase(), estimateRowId),
  );
  ipcMain.handle(IPC.pitSheetSave, (_event, request: SavePitSheetRequest) =>
    savePitSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.fireproofSheetGet, (_event, projectId: number) =>
    getFireproofSheet(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.fireproofSheetSave,
    (_event, request: SaveFireproofSheetRequest) =>
      saveFireproofSheet(getDatabase(), request),
  );
  ipcMain.handle(IPC.transferRowsList, (_event, projectId: number) =>
    listTransferRows(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.transferRowsSave,
    (_event, request: SaveTransferRowsRequest) =>
      saveTransferRows(getDatabase(), request),
  );
  ipcMain.handle(IPC.aggregateRun, (_event, projectId: number) =>
    runAggregation(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.aggregateBuildMasters, (_event, projectId: number) =>
    buildProjectMasters(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.aggregateGet,
    (_event, projectId: number, runId?: number) =>
      getAggregate(getDatabase(), projectId, runId),
  );
  ipcMain.handle(
    IPC.estimateRowChecks,
    (_event, projectId: number, materialCategory: string) =>
      collectEstimateRowChecks(getDatabase(), projectId, materialCategory),
  );
  ipcMain.handle(IPC.aggregateRuns, (_event, projectId: number) =>
    listAggregateRuns(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.aggregateSaveEdits,
    (_event, request: SaveAggregateEditsRequest) =>
      saveAggregateEdits(getDatabase(), request),
  );
  ipcMain.handle(
    IPC.aggregateAddDetailToSets,
    (_event, request: AddDetailToSetsRequest) => {
      const db = getDatabase();
      const result = addDetailToSets(db, request);
      return {
        ...result,
        view: runAggregation(db, request.projectId),
      };
    },
  );
  ipcMain.handle(
    IPC.aggregateSetUnused,
    (_event, request: SetDetailUnusedRequest) =>
      setDetailUnused(getDatabase(), request),
  );
  ipcMain.handle(
    IPC.aggregateManualInsert,
    (_event, request: InsertAggregateManualItemRequest) =>
      insertAggregateManualItem(getDatabase(), request),
  );
  ipcMain.handle(
    IPC.aggregateManualDelete,
    (_event, request: DeleteAggregateManualItemRequest) =>
      deleteAggregateManualItem(getDatabase(), request),
  );
  ipcMain.handle(
    IPC.aggregateManualMove,
    (_event, request: MoveAggregateManualItemRequest) =>
      moveAggregateManualItem(getDatabase(), request),
  );
  ipcMain.handle(IPC.formworkTransferGet, (_event, projectId: number) =>
    getFormworkTransfer(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.formworkTransferRun,
    (_event, request: RunFormworkTransferRequest) =>
      runFormworkTransfer(getDatabase(), request),
  );
  ipcMain.handle(
    IPC.formworkTransferReorder,
    (_event, request: ReorderFormworkRowsRequest) =>
      reorderFormworkTransfer(getDatabase(), request.projectId, request.rows),
  );
  ipcMain.handle(
    IPC.formworkTransferDeleteRun,
    (_event, request: DeleteFormworkRunRequest) =>
      deleteFormworkRun(getDatabase(), request),
  );
  ipcMain.handle(
    IPC.breakdownGet,
    (_event, projectId: number, versionId?: number) =>
      getBreakdown(getDatabase(), projectId, versionId),
  );
  ipcMain.handle(IPC.breakdownVersions, (_event, projectId: number) =>
    listBreakdownVersions(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.breakdownTransfer,
    (
      _event,
      projectId: number,
      newRound?: boolean,
      grouping?: BreakdownGrouping,
      runId?: number,
    ) =>
      transferBreakdown(
        getDatabase(),
        projectId,
        newRound === true,
        grouping ?? "subject",
        runId,
      ),
  );
  ipcMain.handle(
    IPC.breakdownSaveRows,
    (_event, request: SaveBreakdownRowsRequest) =>
      saveBreakdownRows(getDatabase(), request.versionId, request.rows),
  );
  ipcMain.handle(
    IPC.breakdownSaveSettings,
    (_event, settings: BreakdownSettingsRecord) =>
      saveBreakdownSettings(getDatabase(), settings),
  );
  ipcMain.handle(
    IPC.breakdownSaveSettingsAsDefault,
    (_event, projectId: number) =>
      saveBreakdownSettingsAsDefault(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.breakdownConfirm, (_event, versionId: number) =>
    confirmBreakdownVersion(getDatabase(), versionId),
  );
  ipcMain.handle(IPC.breakdownDeleteVersion, (_event, versionId: number) =>
    deleteBreakdownVersion(getDatabase(), versionId),
  );
  ipcMain.handle(
    IPC.breakdownExport,
    async (
      event,
      request: BreakdownExportRequest,
    ): Promise<BreakdownExportResult> => {
      const db = getDatabase();
      const view = getBreakdown(db, request.projectId, request.versionId);
      const project = getProject(db, request.projectId);
      // 比較の掃き出しでは、比べる元の回（右側）も一緒に出す
      const other =
        request.compareVersionId === undefined
          ? null
          : getBreakdown(db, request.projectId, request.compareVersionId);
      const { content, defaultName } = buildExport(
        request.kind,
        view.rows,
        view.settings,
        project.name,
        other === null
          ? undefined
          : {
              rows: other.rows,
              leftTitle: `${view.version?.round ?? "-"}回目（新しい方）`,
              rightTitle: `${other.version?.round ?? "-"}回目`,
            },
      );
      const window = BrowserWindow.fromWebContents(event.sender);
      const defaultPath = join(saveDialogDir(), defaultName);
      const result = window
        ? await dialog.showSaveDialog(window, { defaultPath })
        : await dialog.showSaveDialog({ defaultPath });
      recoverInput(window);
      if (result.canceled || !result.filePath) return { filePath: null };
      try {
        writeExport(result.filePath, content);
      } catch {
        throw new Error(
          "ファイルを保存できませんでした（保存先に書き込めません）。デスクトップなど別のフォルダを選んでください",
        );
      }
      return { filePath: result.filePath };
    },
  );
  ipcMain.handle(IPC.lineStylesGet, () => getLineStyles(getDatabase()));
  ipcMain.handle(IPC.lineStylesSave, (_event, settings: LineStyleSettings) => {
    saveLineStyles(getDatabase(), settings);
    // 開いている別ウィンドウ（物件専用・明細入力ウィンドウ）にも即反映する
    for (const contents of webContents.getAllWebContents()) {
      contents.send(IPC.lineStylesChanged, settings);
    }
    return settings;
  });
  ipcMain.handle(IPC.inputFontScaleGet, () => getInputFontScale(getDatabase()));
  ipcMain.handle(IPC.inputFontScaleSave, (_event, scale: InputFontScale) => {
    const saved = saveInputFontScale(getDatabase(), scale);
    for (const contents of webContents.getAllWebContents()) {
      contents.send(IPC.inputFontScaleChanged, saved);
    }
    return saved;
  });
  ipcMain.handle(IPC.tableRowHeightsGet, () =>
    getTableRowHeights(getDatabase()),
  );
  ipcMain.handle(
    IPC.tableRowHeightsSave,
    (_event, settings: TableRowHeights) => {
      const saved = saveTableRowHeights(getDatabase(), settings);
      for (const contents of webContents.getAllWebContents()) {
        contents.send(IPC.tableRowHeightsChanged, saved);
      }
      return saved;
    },
  );
  ipcMain.handle(IPC.checkSheetPartMapGet, () =>
    getCheckSheetPartMap(getDatabase()),
  );
  ipcMain.handle(
    IPC.checkSheetPartMapSave,
    (_event, map: Record<string, string>) => {
      saveCheckSheetPartMap(getDatabase(), map);
      return map;
    },
  );
  ipcMain.handle(IPC.checkSheetShownPartsGet, () =>
    getCheckSheetShownParts(getDatabase()),
  );
  ipcMain.handle(IPC.checkSheetShownPartsSave, (_event, partIds: number[]) => {
    saveCheckSheetShownParts(getDatabase(), partIds);
    return partIds;
  });
  ipcMain.handle(IPC.deductionLimitGet, () => getDeductionLimit(getDatabase()));
  ipcMain.handle(IPC.deductionLimitSave, (_event, limit: number) =>
    saveDeductionLimit(getDatabase(), limit),
  );
  ipcMain.handle(IPC.lowerTemplateGet, (_event, kind: LowerTemplateKind) =>
    getLowerTemplate(getDatabase(), kind),
  );
  ipcMain.handle(
    IPC.lowerTemplateSave,
    (_event, kind: LowerTemplateKind, json: string) =>
      saveLowerTemplate(getDatabase(), kind, json),
  );
  ipcMain.handle(IPC.fittingsList, (_event, projectId: number) =>
    listFittings(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.fittingsSave, (event, request: SaveFittingsRequest) => {
    const saved = saveFittings(getDatabase(), request);
    for (const opened of BrowserWindow.getAllWindows()) {
      if (opened.webContents.id === event.sender.id) continue;
      if (!opened.isDestroyed())
        opened.webContents.send(IPC.fittingsChanged, request.projectId);
    }
    return saved;
  });
  ipcMain.handle(IPC.fittingSourcesList, (_event, projectId: number) =>
    listFittingSources(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.fittingPartValuesGet, () =>
    getFittingPartValues(getDatabase()),
  );
  ipcMain.handle(
    IPC.fittingPartValuesSave,
    (_event, values: FittingPartValue[]) =>
      saveFittingPartValues(getDatabase(), values),
  );
  ipcMain.handle(
    IPC.detailsList,
    (_event, subjectId: number, projectId: number | null = null) =>
      listDetails(getDatabase(), subjectId, projectId),
  );
  ipcMain.handle(
    IPC.detailsListInUse,
    (_event, subjectId: number, projectId: number) =>
      listProjectDetailsInUse(getDatabase(), subjectId, projectId),
  );
  ipcMain.handle(IPC.detailsCopyFromBasic, (_event, projectId: number) =>
    copyBasicDetailsToProject(getDatabase(), projectId),
  );
  ipcMain.handle(
    IPC.detailsSyncToBasic,
    (_event, projectId: number, subjectId: number) =>
      syncProjectDetailsToBasic(getDatabase(), projectId, subjectId),
  );
  ipcMain.handle(
    IPC.detailChangeLogsList,
    (_event, projectId: number | null = null) =>
      listDetailChangeLogs(getDatabase(), projectId),
  );
  ipcMain.handle(IPC.detailsSave, (_event, request: SaveDetailsRequest) =>
    saveDetails(getDatabase(), request),
  );
  ipcMain.handle(IPC.assemblyOptions, () =>
    listAssemblyMasterOptions(getDatabase()),
  );
  ipcMain.handle(IPC.assemblyList, (_event, projectId: number | null) => {
    const db = getDatabase();
    // 使わなくなった自動登録のセットは開いたときに片付ける
    if (projectId !== null) tidyAutoAssemblies(db, projectId);
    return listAssemblies(db, projectId);
  });
  ipcMain.handle(IPC.assemblySave, (_event, request: SaveAssemblyRequest) =>
    saveAssembly(getDatabase(), request),
  );
  ipcMain.handle(IPC.assemblyItemFromDetail, (_event, detailId: number) =>
    buildItemFromDetail(getDatabase(), detailId),
  );
  ipcMain.handle(
    IPC.assemblyMerge,
    (_event, keepId: number, mergedId: number) =>
      mergeAssemblies(getDatabase(), keepId, mergedId),
  );
  ipcMain.handle(IPC.assemblyPromote, (_event, id: number) =>
    promoteAssemblyToBasic(getDatabase(), id),
  );
  ipcMain.handle(IPC.assemblyDelete, (_event, id: number) =>
    deleteAssembly(getDatabase(), id),
  );
  ipcMain.handle(IPC.projectLedger, () => listProjectLedger(getDatabase()));
  ipcMain.handle(IPC.projectCreate, (_event, name: string) =>
    createProject(getDatabase(), name),
  );
  ipcMain.handle(IPC.projectCopy, (_event, sourceId: number, name: string) =>
    copyProject(getDatabase(), sourceId, name),
  );
  ipcMain.handle(IPC.projectSave, (event, request: SaveProjectRequest) => {
    const saved = saveProject(getDatabase(), request);
    // 台帳と工事概要（別ウィンドウで開いていることもある）を同じ内容にそろえる
    for (const opened of BrowserWindow.getAllWindows()) {
      if (opened.webContents.id === event.sender.id) continue;
      if (!opened.isDestroyed())
        opened.webContents.send(IPC.projectChanged, saved);
    }
    return saved;
  });
  ipcMain.handle(IPC.projectReorder, (_event, orderedIds: number[]) =>
    reorderProjects(getDatabase(), orderedIds),
  );
  ipcMain.handle(IPC.projectFieldsSave, (_event, fields: ProjectField[]) =>
    saveProjectFields(getDatabase(), fields),
  );
  ipcMain.handle(
    IPC.projectOpenWindow,
    (_event, projectId: number, menu?: string) => createWindow(projectId, menu),
  );
  ipcMain.handle(IPC.openFittingsWindow, (event, projectId: number): void => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent || parent.isDestroyed()) return;

    const workArea = screen.getDisplayMatching(parent.getBounds()).workArea;
    const { left, right } = splitHalves(workArea);
    if (parent.isFullScreen()) parent.setFullScreen(false);
    if (parent.isMaximized()) parent.unmaximize();
    parent.setBounds(left);

    const opened = fittingsWindows.get(projectId);
    if (opened && !opened.isDestroyed()) {
      opened.setBounds(right);
      if (opened.isMinimized()) opened.restore();
      opened.focus();
      opened.webContents.focus();
      return;
    }
    createFittingsWindow(projectId, right);
  });
  ipcMain.handle(IPC.calcWindowOpen, (event, title: string) =>
    openCalcWindow(event.sender, title),
  );
  ipcMain.handle(IPC.calcWindowPush, (event, state: CalcWindowState) => {
    const window = calcWindows.get(event.sender.id);
    if (window && !window.isDestroyed())
      window.webContents.send(IPC.calcWindowState, state);
  });
  ipcMain.handle(
    IPC.calcWindowApply,
    (_event, parentId: number, input: CalcWindowInput) => {
      const parent = webContents.fromId(parentId);
      if (parent && !parent.isDestroyed())
        parent.send(IPC.calcWindowInput, input);
    },
  );
  ipcMain.handle(IPC.calcWindowReady, (_event, parentId: number) => {
    const parent = webContents.fromId(parentId);
    if (parent && !parent.isDestroyed()) parent.send(IPC.calcWindowReady);
  });
  ipcMain.handle(IPC.backupInfo, (): BackupInfo => {
    const databasePath = getDatabasePath();
    const projectCount = getDatabase()
      .select()
      .from(schema.projects)
      .all().length;
    let size = 0;
    try {
      size = statSync(databasePath).size;
    } catch {
      size = 0;
    }
    return { databasePath, size, projectCount };
  });
  ipcMain.handle(IPC.backupCreate, async (event): Promise<BackupResult> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const defaultPath = join(
      app.getPath("documents"),
      backupFileName(new Date()),
    );
    const options = {
      title: "積算データの保存先を選んでください",
      defaultPath,
      filters: [{ name: "積算データ", extensions: ["db"] }],
    };
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    recoverInput(window);
    if (result.canceled || !result.filePath)
      return { done: false, filePath: null, message: "取り消しました。" };
    await backupDatabaseTo(result.filePath);
    return {
      done: true,
      filePath: result.filePath,
      message: `積算データを保存しました：${result.filePath}`,
    };
  });
  ipcMain.handle(IPC.backupRestore, async (event): Promise<BackupResult> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: "復元する積算データを選んでください",
      properties: ["openFile" as const],
      filters: [{ name: "積算データ", extensions: ["db"] }],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    recoverInput(window);
    if (picked.canceled || picked.filePaths.length === 0)
      return { done: false, filePath: null, message: "取り消しました。" };
    const sourcePath = picked.filePaths[0];
    const checked = checkBackupFile(sourcePath);
    if (!checked.ok)
      return { done: false, filePath: sourcePath, message: checked.message };
    const confirmOptions = {
      type: "warning" as const,
      buttons: ["復元する", "やめる"],
      defaultId: 1,
      cancelId: 1,
      title: "積算データの復元",
      message: "今の積算データを、選んだファイルの内容に置き換えます。",
      detail: `復元するデータ：${checked.message}\n今のデータは自動で退避してから置き換えます。復元後はソフトを開き直してください。`,
    };
    const answer = window
      ? await dialog.showMessageBox(window, confirmOptions)
      : await dialog.showMessageBox(confirmOptions);
    recoverInput(window);
    if (answer.response !== 0)
      return { done: false, filePath: sourcePath, message: "取り消しました。" };
    const rollbackPath = join(
      dirname(getDatabasePath()),
      rollbackFileName(new Date()),
    );
    await restoreDatabaseFrom(sourcePath, rollbackPath);
    const doneOptions = {
      type: "info" as const,
      buttons: ["OK"],
      title: "積算データの復元",
      message: `復元しました（${checked.message}）。`,
      detail: `復元前のデータは次の場所に退避しています。\n${rollbackPath}`,
    };
    if (window) await dialog.showMessageBox(window, doneOptions);
    else await dialog.showMessageBox(doneOptions);
    recoverInput(window);
    for (const opened of BrowserWindow.getAllWindows()) {
      opened.webContents.reload();
    }
    return {
      done: true,
      filePath: sourcePath,
      message: `復元しました（${checked.message}）。復元前のデータは ${rollbackPath} に退避しています。`,
    };
  });
  ipcMain.handle(
    IPC.projectFileExport,
    async (event, projectId: number): Promise<ProjectFileResult> => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const project = getProject(getDatabase(), projectId);
      const safeName = `${project.managementNo}_${project.name}`.replace(
        /[\\/:*?"<>|]/g,
        "_",
      );
      const options = {
        title: "この工事の掃き出し先を選んでください",
        defaultPath: join(app.getPath("documents"), `${safeName}.sekisan`),
        filters: [{ name: "1物件の積算データ", extensions: ["sekisan"] }],
      };
      const picked = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options);
      recoverInput(window);
      if (picked.canceled || !picked.filePath)
        return {
          done: false,
          filePath: null,
          message: "取り消しました。",
          projectId: null,
        };
      exportProjectFile(getRawConnection(), projectId, picked.filePath);
      return {
        done: true,
        filePath: picked.filePath,
        message: `${project.managementNo} ${project.name} を書き出しました：${picked.filePath}`,
        projectId: null,
      };
    },
  );
  ipcMain.handle(
    IPC.projectFileImport,
    async (event): Promise<ProjectFileResult> => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const options = {
        title: "読み込む1物件のファイルを選んでください",
        properties: ["openFile" as const],
        filters: [
          { name: "1物件の積算データ", extensions: ["sekisan", "db"] },
          { name: "すべてのファイル", extensions: ["*"] },
        ],
      };
      const picked = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      recoverInput(window);
      if (picked.canceled || picked.filePaths.length === 0)
        return {
          done: false,
          filePath: null,
          message: "取り消しました。",
          projectId: null,
        };
      const sourcePath = picked.filePaths[0];
      const checked = checkProjectFile(getRawConnection(), sourcePath);
      if (!checked.ok)
        return {
          done: false,
          filePath: sourcePath,
          message: checked.message,
          projectId: null,
        };
      const fileName = `${checked.managementNo} ${checked.name}`;
      // 同じ管理番号の工事があるときだけ、入れ方を選んでもらう
      const confirmOptions = checked.sameManagementNo
        ? {
            type: "warning" as const,
            buttons: ["置き換える", "別の工事として足す", "やめる"],
            defaultId: 2,
            cancelId: 2,
            title: "1物件の読み込み",
            message: `同じ管理番号（${checked.managementNo}）の工事がこのパソコンにあります。`,
            detail:
              "「置き換える」＝このパソコンのその工事を消して、ファイルの内容に入れ替えます（元に戻せません）。\n「別の工事として足す」＝新しい管理番号を付けて、別の工事として足します。",
          }
        : {
            type: "question" as const,
            buttons: ["読み込む", "やめる"],
            defaultId: 0,
            cancelId: 1,
            title: "1物件の読み込み",
            message: `${fileName} を読み込みます。`,
            detail:
              "新しい工事として足します（このパソコンの他の工事・マスターは変わりません）。",
          };
      const answer = window
        ? await dialog.showMessageBox(window, confirmOptions)
        : await dialog.showMessageBox(confirmOptions);
      recoverInput(window);
      const cancelled = checked.sameManagementNo
        ? answer.response === 2
        : answer.response === 1;
      if (cancelled)
        return {
          done: false,
          filePath: sourcePath,
          message: "取り消しました。",
          projectId: null,
        };
      const mode =
        checked.sameManagementNo && answer.response === 0 ? "replace" : "add";
      const db = getDatabase();
      const result = importProjectFile(
        getRawConnection(),
        sourcePath,
        mode,
        () => nextManagementNo(db),
      );
      for (const opened of BrowserWindow.getAllWindows()) {
        opened.webContents.reload();
      }
      return {
        done: true,
        filePath: sourcePath,
        message: result.replaced
          ? `${result.managementNo} ${result.name} を置き換えました。`
          : `${result.managementNo} ${result.name} を読み込みました。`,
        projectId: result.projectId,
      };
    },
  );
  ipcMain.handle(
    IPC.projectFileDelete,
    async (event, projectId: number): Promise<ProjectFileResult> => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const project = getProject(getDatabase(), projectId);
      const confirmOptions = {
        type: "warning" as const,
        buttons: ["消す", "やめる"],
        defaultId: 1,
        cancelId: 1,
        title: "工事の削除",
        message: `${project.managementNo} ${project.name} を消します。`,
        detail:
          "この工事に入れた全部（工事概要・建具表・部位別入力表・各計算書・転記入力表・集計・内訳書・その工事専用のマスター）が消え、元には戻せません。",
      };
      const answer = window
        ? await dialog.showMessageBox(window, confirmOptions)
        : await dialog.showMessageBox(confirmOptions);
      recoverInput(window);
      if (answer.response !== 0)
        return {
          done: false,
          filePath: null,
          message: "取り消しました。",
          projectId: null,
        };
      deleteProjectFully(getRawConnection(), projectId);
      for (const opened of BrowserWindow.getAllWindows()) {
        opened.webContents.reload();
      }
      return {
        done: true,
        filePath: null,
        message: `${project.managementNo} ${project.name} を消しました。`,
        projectId: null,
      };
    },
  );
  ipcMain.handle(
    IPC.printPaper,
    async (event, paper: PrintPaper): Promise<PrintResult> => {
      await new Promise<void>((resolve) => {
        event.sender.print(
          {
            landscape: paper.landscape,
            pageSize: paper.pageSize,
            printBackground: true,
          },
          () => resolve(),
        );
      });
      return { filePath: null };
    },
  );
  ipcMain.handle(
    IPC.printPdf,
    async (
      event,
      defaultName: string,
      paper: PrintPaper,
    ): Promise<PrintResult> => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const defaultPath = join(saveDialogDir(), `${defaultName}.pdf`);
      const result = window
        ? await dialog.showSaveDialog(window, { defaultPath })
        : await dialog.showSaveDialog({ defaultPath });
      recoverInput(window);
      if (result.canceled || !result.filePath) return { filePath: null };
      const pdf = await event.sender.printToPDF({
        landscape: paper.landscape,
        pageSize: paper.pageSize,
        printBackground: true,
        preferCSSPageSize: true,
      });
      try {
        writeExport(result.filePath, pdf);
      } catch {
        throw new Error(
          "PDFを保存できませんでした（保存先に書き込めません）。デスクトップなど別のフォルダを選んでください",
        );
      }
      return { filePath: result.filePath };
    },
  );
  ipcMain.handle(
    IPC.screenExcel,
    async (event, request: ScreenExcelRequest): Promise<PrintResult> => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const defaultPath = join(
        saveDialogDir(),
        `${request.defaultName}.xlsx`,
      );
      const result = window
        ? await dialog.showSaveDialog(window, { defaultPath })
        : await dialog.showSaveDialog({ defaultPath });
      recoverInput(window);
      if (result.canceled || !result.filePath) return { filePath: null };
      try {
        writeExport(result.filePath, toScreenWorkbook(request.sheets));
      } catch {
        throw new Error(
          "エクセルを保存できませんでした（保存先に書き込めません）。デスクトップなど別のフォルダを選んでください",
        );
      }
      return { filePath: result.filePath };
    },
  );
  ipcMain.handle(IPC.windowClose, (event) =>
    BrowserWindow.fromWebContents(event.sender)?.close(),
  );
  // 文字が入らなくなったとき（入力先が別の窓に残ったとき）に入力先を戻す
  ipcMain.handle(IPC.windowFocus, (event) =>
    recoverInput(BrowserWindow.fromWebContents(event.sender)),
  );
  // Shift+Windows+S の切り取りや、コピーした画像ファイルを取り込む
  ipcMain.handle(IPC.clipboardImage, () => {
    const fromWindows = readWindowsClipboardImage();
    if (fromWindows.image !== "") return fromWindows;
    const fromHtml = clipboardImageHtml();
    if (fromHtml !== "") return { image: fromHtml, note: "HTMLの画像" };
    const image = clipboard.readImage();
    const formats = clipboard.availableFormats().join(" / ");
    if (image.isEmpty())
      return {
        image: "",
        note:
          fromWindows.note === "" ? `画像なし（${formats}）` : fromWindows.note,
      };
    const size = image.getSize();
    return {
      image: image.toDataURL(),
      note: `絵 ${size.width}×${size.height}（${formats}）`,
    };
  });
  // 図面のPDFや画像ファイルを選んで、画像（data URL）として取り込む。multiなら複数まとめて選べる
  ipcMain.handle(
    IPC.drawingOpen,
    async (event, page: number, multi?: boolean) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const options = {
        title: "図面のファイルを選んでください",
        properties: multi
          ? ["openFile" as const, "multiSelections" as const]
          : ["openFile" as const],
        filters: [
          {
            name: "図面（PDF・画像）",
            extensions: ["pdf", "png", "jpg", "jpeg", "gif", "bmp", "webp"],
          },
        ],
      };
      const picked = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      recoverInput(window);
      if (picked.canceled || picked.filePaths.length === 0)
        return { image: "", pdf: "", note: "取り消しました", items: [] };
      const items = picked.filePaths.map((file) => {
        if (file.toLowerCase().endsWith(".pdf")) {
          try {
            return {
              image: "",
              pdf: readFileSync(file).toString("base64"),
              note: `PDF ${page > 0 ? page : 1}ページ`,
            };
          } catch {
            return { image: "", pdf: "", note: "PDFを読めませんでした" };
          }
        }
        const image = fileToDataUrl(file);
        return image === ""
          ? { image: "", pdf: "", note: "画像を読めませんでした" }
          : { image, pdf: "", note: "画像ファイル" };
      });
      const first = items[0];
      return { image: first.image, pdf: first.pdf, note: first.note, items };
    },
  );
  // 欄ごとに日本語入力（ひらがな／半角英数）を切り替える
  ipcMain.handle(IPC.imeMode, async (event, mode: ImeMode) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window ? await setImeMode(window, mode) : "画面がありません";
  });
}

/** Word・PDF・ブラウザなどからのコピーで、HTMLの中にある画像を取り出す */
function clipboardImageHtml(): string {
  let html = "";
  try {
    html = clipboard.readHTML();
  } catch {
    return "";
  }
  const found = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
  if (found === null) return "";
  const source = found[1];
  if (source.startsWith("data:image/")) return source;
  if (!source.startsWith("file:///")) return "";
  return fileToDataUrl(decodeURI(source.slice(8)));
}

const AUTO_BACKUP_KEEP = 10;

/** 起動のたびに、その日の控えを1つ残す（古い控えは10日分まで） */
function keepAutoBackup(dbFile: string): void {
  if (!existsSync(dbFile)) return;
  const folder = join(dirname(dbFile), "自動バックアップ");
  try {
    mkdirSync(folder, { recursive: true });
    const today = join(folder, autoBackupFileName(new Date()));
    if (!existsSync(today)) copyFileSync(dbFile, today);
    for (const name of expiredAutoBackups(
      readdirSync(folder),
      AUTO_BACKUP_KEEP,
    )) {
      rmSync(join(folder, name), { force: true });
    }
  } catch {
    // 控えを作れなくても、ソフトは起動する
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId("jp.billswork.sekisan");
  app.on("browser-window-created", (_, window) =>
    optimizer.watchWindowShortcuts(window),
  );

  const dbFile = join(app.getPath("userData"), "sekisan.db");
  keepAutoBackup(dbFile);
  initDatabase(dbFile);
  registerIpcHandlers();
  // 窓が操作できなくなっても押せるように、Windows全体のキーとして登録する
  globalShortcut.register("CommandOrControl+Alt+R", () =>
    recoverInput(BrowserWindow.getFocusedWindow()),
  );
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  closeDatabase();
});
