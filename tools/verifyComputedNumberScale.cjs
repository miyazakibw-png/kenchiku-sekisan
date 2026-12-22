const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow } = require("electron");
const esbuild = require("esbuild");

const repoRoot = path.resolve(__dirname, "..");
const fixturePath = path.join(__dirname, "computedNumberScaleFixture.html");
const rendererAssets = path.join(repoRoot, "out", "renderer", "assets");

async function buildInputFontScaleHook() {
  const { outputFiles } = await esbuild.build({
    entryPoints: [
      path.join(
        repoRoot,
        "src",
        "renderer",
        "src",
        "hooks",
        "useInputFontScale.ts",
      ),
    ],
    bundle: true,
    format: "iife",
    globalName: "InputFontScaleHook",
    platform: "browser",
    write: false,
  });
  return outputFiles[0].text;
}

async function buildPickListSizeBundle() {
  const { outputFiles } = await esbuild.build({
    entryPoints: [
      path.join(
        repoRoot,
        "src",
        "renderer",
        "src",
        "components",
        "pickListSize.ts",
      ),
    ],
    bundle: true,
    format: "iife",
    globalName: "PickListSize",
    platform: "browser",
    write: false,
  });
  return outputFiles[0].text;
}

function getRendererCssFiles() {
  const cssFiles = fs
    .readdirSync(rendererAssets)
    .filter((file) => file.endsWith(".css"))
    .map((file) => path.join(rendererAssets, file));
  if (cssFiles.length === 0) {
    throw new Error(`No built renderer CSS in ${rendererAssets}`);
  }
  return cssFiles;
}

async function measure(window, scale) {
  return window.webContents.executeJavaScript(`
    (() => {
      window.__applyInputFontScale(${scale});
      const root = document.documentElement;
      const controls = [
        ...document.querySelectorAll("input, textarea, select"),
      ];
      const fixtureHeightIds = [
        "calc-row",
        "calc-value",
        "input-cell",
        "calc-input",
        "heading",
        "select-row",
        "select-cell",
        "calc-select",
        "textarea-row",
        "calc-textarea",
        "calc-subject-select-row",
        "calc-subject-select",
        "explicit-line-row",
        "explicit-line-height",
        "error-row",
        "error-value",
        "check-name-row",
        "check-name",
        "negative-check-row",
        "negative-check-quantity",
        "estimate-select-row",
        "estimate-select",
        "print-media-value",
        "print-media-input-cell",
        "print-media-input",
        "print-value",
        "print-error",
        "pit-select",
        "frame-select",
        "room-select",
        "fireproof-select",
        "toolbar-select",
        "transformed-select",
        "settings-select-row",
        "settings-select",
        "master-select-row",
        "master-table-select",
      ];
      const height = (id) => {
        const element = document.getElementById(id);
        if (!element) throw new Error("Missing fixture element: " + id);
        if (
          element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement
        ) {
          return element.offsetHeight;
        }
        return element.getBoundingClientRect().height;
      };
      const fixtureHeights = Object.fromEntries(
        fixtureHeightIds.map((id) => [id, height(id)]),
      );
      const fontSize = (id) =>
        Number.parseFloat(
          getComputedStyle(document.getElementById(id)).fontSize,
        );
      const lineHeight = (id) =>
        getComputedStyle(document.getElementById(id)).lineHeight;
      const inputStyles = (id) => {
        const style = getComputedStyle(document.getElementById(id));
        return {
          lineHeight: style.lineHeight,
          inheritedLineHeight: style.getPropertyValue(
            "--input-inherited-line-height",
          ),
          paddingBlock: style.paddingBlock,
          borderBlockWidth: style.borderBlockWidth,
          boxSizing: style.boxSizing,
          minHeight: style.minHeight,
        };
      };
      const color = (id) =>
        getComputedStyle(document.getElementById(id)).color;
      const selectVariants = [
        ...document.querySelectorAll("select"),
      ]
        .filter((element) => !element.closest(".room-calc-print-page"))
        .map((element) => ({
          id: element.id,
          height: element.getBoundingClientRect().height,
          offsetHeight: element.offsetHeight,
          computedHeight: getComputedStyle(element).height,
          preservedHeight: element.style.getPropertyValue(
            "--input-preserved-height",
          ),
          preservedRowHeight:
            element.closest("tr")?.style.getPropertyValue(
              "--input-preserved-row-height",
            ) ?? "",
          rowHeight:
            element.closest("tr")?.getBoundingClientRect().height ?? null,
          fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        }));
      const lineHeightTargets = [
        ...document.querySelectorAll(
          ".check-name.calc-value, td.check.number.calc-value, td.num.error",
        ),
      ].filter((element) => !element.closest(".room-calc-print-page"));
      if (!window.__inputFontMetrics) {
        const appFontFamily = getComputedStyle(document.body).fontFamily;
        const uaInput = document.createElement("input");
        Object.assign(uaInput.style, {
          position: "absolute",
          visibility: "hidden",
        });
        document.body.append(uaInput);
        const uaFontFamily = getComputedStyle(uaInput).fontFamily;
        uaInput.remove();
        window.__inputFontMetrics = { appFontFamily, uaFontFamily };
      }
      return {
        appFontFamily: window.__inputFontMetrics.appFontFamily,
        appLineRatio: Number(root.style.getPropertyValue("--input-line-ratio")),
        appCjkLineRatio: Number(
          root.style.getPropertyValue("--input-cjk-line-ratio"),
        ),
        uaFontFamily: window.__inputFontMetrics.uaFontFamily,
        uaLineRatio: Number(
          root.style.getPropertyValue("--input-ua-line-ratio"),
        ),
        inputHeightObserverActive:
          window.__inputHeightObserverStats.active,
        inputHeightObserverCreated:
          window.__inputHeightObserverStats.created,
        fontScaleClass: root.classList.contains("input-font-scaled"),
        preservedInputCount: controls.filter((control) =>
          control.style.getPropertyValue("--input-preserved-height"),
        ).length,
        preservedInputRowCount: [
          ...document.querySelectorAll("tr"),
        ].filter((row) =>
          row.style.getPropertyValue("--input-preserved-row-height"),
        ).length,
        preservedLineHeightCount: lineHeightTargets.filter((element) =>
          element.style.getPropertyValue("--input-preserved-line-height"),
        ).length,
        fixtureHeights,
        rowHeight: height("calc-row"),
        cellHeight: height("calc-value"),
        calculated: fontSize("calc-value"),
        calculatedLineHeight: lineHeight("calc-value"),
        inputCellHeight: height("input-cell"),
        inputHeight: height("calc-input"),
        input: fontSize("calc-input"),
        inputStyles: inputStyles("calc-input"),
        heading: fontSize("heading"),
        selectRowHeight: height("select-row"),
        selectCellHeight: height("select-cell"),
        selectHeight: height("calc-select"),
        select: fontSize("calc-select"),
        selectVariants,
        textareaRowHeight: height("textarea-row"),
        textareaHeight: height("calc-textarea"),
        textarea: fontSize("calc-textarea"),
        textareaStyles: inputStyles("calc-textarea"),
        calcSubjectSelectRowHeight: height("calc-subject-select-row"),
        calcSubjectSelectHeight: height("calc-subject-select"),
        calcSubjectSelect: fontSize("calc-subject-select"),
        explicitInputHeight: height("explicit-line-height"),
        explicitLineHeight: lineHeight("explicit-line-height"),
        error: fontSize("error-value"),
        errorRowHeight: height("error-row"),
        errorLineHeight: lineHeight("error-value"),
        printPreview: fontSize("print-value"),
        printError: fontSize("print-error"),
        checkNameRowHeight: height("check-name-row"),
        checkNameHeight: height("check-name"),
        checkName: fontSize("check-name"),
        checkNameLineHeight: lineHeight("check-name"),
        negativeCheckRowHeight: height("negative-check-row"),
        negativeCheckHeight: height("negative-check-quantity"),
        negativeCheck: fontSize("negative-check-quantity"),
        negativeCheckLineHeight: lineHeight("negative-check-quantity"),
        negativeCheckColor: color("negative-check-quantity"),
        printMediaValue: fontSize("print-media-value"),
        printMediaInput: fontSize("print-media-input"),
      };
    })()
  `);
}

async function runInputHeightPerformanceCheck(window) {
  return window.webContents.executeJavaScript(`
    (async () => {
      const applyScale = window.__applyInputFontScale;
      const preservedHeightProperty = "--input-preserved-height";
      const preservedRowHeightProperty = "--input-preserved-row-height";
      const createInputRow = () => {
        const row = document.createElement("tr");
        for (let column = 0; column < 3; column += 1) {
          const cell = document.createElement("td");
          cell.className = "num";
          cell.append(document.createElement("input"));
          row.append(cell);
        }
        return row;
      };

      applyScale(1);
      const table = document.querySelector(".room-calc-sheet table.calc");
      const baselineRow = createInputRow();
      baselineRow.id = "perf-baseline-row";
      table.tBodies[0].append(baselineRow);
      const baselineInputHeight =
        baselineRow.querySelector("input").offsetHeight;
      const baselineRowHeight = baselineRow.offsetHeight;
      const scaleOneObserverCount =
        window.__inputHeightObserverStats.active;
      const scaleOnePreservedCount = [
        ...document.querySelectorAll("input, textarea, select"),
      ].filter((control) =>
        control.style.getPropertyValue(preservedHeightProperty),
      ).length;
      const scaleOnePreservedLineHeightCount = [
        ...document.querySelectorAll(
          ".check-name.calc-value, td.check.number.calc-value, td.num.error",
        ),
      ].filter((element) =>
        element.style.getPropertyValue("--input-preserved-line-height"),
      ).length;
      const scaleOnePreservedRowCount = [
        ...document.querySelectorAll("tr"),
      ].filter((row) =>
        row.style.getPropertyValue(preservedRowHeightProperty),
      ).length;

      applyScale(1.3);
      const existingRowHeightBefore =
        document.getElementById("calc-row").offsetHeight;
      const perfBody = document.createElement("tbody");
      const fragment = document.createDocumentFragment();
      for (let rowIndex = 0; rowIndex < 2000; rowIndex += 1) {
        fragment.append(createInputRow());
      }

      const originalRequestAnimationFrame =
        window.requestAnimationFrame;
      let animationFrameRequests = 0;
      let animationFrameCallbacks = 0;
      window.requestAnimationFrame = (callback) => {
        animationFrameRequests += 1;
        return originalRequestAnimationFrame.call(window, (time) => {
          animationFrameCallbacks += 1;
          callback(time);
        });
      };

      const startedAt = performance.now();
      perfBody.append(fragment);
      table.append(perfBody);
      const performanceResult = await new Promise((resolve, reject) => {
        let attempts = 0;
        const check = () => {
          const inputs = [
            ...perfBody.querySelectorAll("input, textarea, select"),
          ];
          const rows = [...perfBody.querySelectorAll("tr")];
          const allPreserved =
            inputs.every((control) =>
              control.style.getPropertyValue(preservedHeightProperty),
            ) &&
            rows.every((row) =>
              row.style.getPropertyValue(preservedRowHeightProperty),
            );
          if (!allPreserved) {
            attempts += 1;
            if (attempts > 200) {
              window.requestAnimationFrame =
                originalRequestAnimationFrame;
              reject(new Error("Timed out waiting for preserved heights"));
              return;
            }
            setTimeout(check, 0);
            return;
          }

          const inputHeights = inputs.map((control) => control.offsetHeight);
          const rowHeights = rows.map((row) => row.offsetHeight);
          const min = (values) => Math.min(...values);
          const max = (values) => Math.max(...values);
          window.requestAnimationFrame = originalRequestAnimationFrame;
          resolve({
            rows: rows.length,
            inputs: inputs.length,
            elapsedMs: performance.now() - startedAt,
            animationFrameRequests,
            animationFrameCallbacks,
            missingPreservedHeights: inputs.filter(
              (control) =>
                !control.style.getPropertyValue(preservedHeightProperty),
            ).length,
            preservedRows: rows.filter((row) =>
              row.style.getPropertyValue(preservedRowHeightProperty),
            ).length,
            missingPreservedRowHeights: rows.filter(
              (row) =>
                !row.style.getPropertyValue(preservedRowHeightProperty),
            ).length,
            baselineInputHeight,
            minInputHeight: min(inputHeights),
            maxInputHeight: max(inputHeights),
            baselineRowHeight,
            minRowHeight: min(rowHeights),
            maxRowHeight: max(rowHeights),
            existingRowHeightBefore,
            existingRowHeightAfter:
              document.getElementById("calc-row").offsetHeight,
            observerActive: window.__inputHeightObserverStats.active,
          });
        };
        setTimeout(check, 0);
      });
      return {
        scaleOneObserverCount,
        scaleOnePreservedCount,
        scaleOnePreservedLineHeightCount,
        scaleOnePreservedRowCount,
        ...performanceResult,
      };
    })()
  `);
}

async function runPopupDisplayZoomCheck(window) {
  const pickListBundle = await buildPickListSizeBundle();
  await window.webContents.executeJavaScript(`
    ${pickListBundle}
    window.__calculatePickListBox =
      PickListSize.calculatePickListBox;
    true;
  `);

  const setDisplayZoom = async (factor) => {
    window.webContents.setZoomFactor(factor);
    await window.webContents.executeJavaScript(`
      (async () => {
        const nextFrame = () =>
          new Promise((resolve) => requestAnimationFrame(resolve));
        await nextFrame();
        await nextFrame();
        const root = document.documentElement;
        root.style.setProperty(
          "--display-zoom-inverse",
          String(1 / ${factor}),
        );
        root.style.setProperty(
          "--display-zoom-viewport-width",
          \`\${root.clientWidth * ${factor}}px\`,
        );
        root.style.setProperty(
          "--display-zoom-viewport-height",
          \`\${root.clientHeight * ${factor}}px\`,
        );
        if (${factor} === 1) {
          root.style.removeProperty("--display-zoom-factor");
          root.removeAttribute("data-display-zoom-active");
        } else {
          root.style.setProperty("--display-zoom-factor", String(${factor}));
          root.setAttribute("data-display-zoom-active", "true");
        }
        await nextFrame();
        await nextFrame();
        return true;
      })()
    `);
  };
  const measurePopupDisplay = (factor) =>
    window.webContents.executeJavaScript(`
      (() => {
        const surfaceIds = [
          "popup-ask-backdrop",
          "popup-ask-box",
          "popup-modal-backdrop",
          "popup-modal",
          "popup-other-backdrop",
          "popup-other-box",
          "popup-drawing-backdrop",
          "popup-drawing-picker",
          "popup-sheet-copy-backdrop",
          "popup-sheet-copy-box",
          "popup-paste-backdrop",
          "popup-paste-preview",
          "popup-shape-overlay",
          "popup-shape-prompt",
          "popup-fittings",
          "popup-check-window",
          "popup-mini-drawing",
          "popup-room-trace",
          "popup-call-window",
          "popup-native-select",
          "popup-create-window",
          "popup-transfer-window",
          "popup-furniture-settings",
          "popup-aggregate-window",
          "popup-pit-beam",
          "popup-pick-list",
        ];
        const anchor = document.getElementById("popup-anchor");
        const anchorRect = anchor.getBoundingClientRect();
        const box = window.__calculatePickListBox({
          rect: anchorRect,
          zoomFactor: ${factor},
          viewportWidth: document.documentElement.clientWidth * ${factor},
          viewportHeight: document.documentElement.clientHeight * ${factor},
          desiredWidth: Math.max(anchorRect.width, 220),
          popupHeightScale: 1,
          popupColumns: false,
          popupBesideInput: false,
          nextColumnWidth: 0,
        });
        const list = document.getElementById("popup-pick-list");
        Object.assign(list.style, {
          left: box.left + "px",
          top: box.top + "px",
          width: box.width + "px",
          maxHeight: box.height + "px",
        });
        const properties = [
          "position",
          "left",
          "top",
          "right",
          "bottom",
          "width",
          "height",
          "min-width",
          "min-height",
          "max-width",
          "max-height",
          "overflow",
          "overflow-x",
          "overflow-y",
          "font-size",
          "line-height",
          "zoom",
          "transform",
          "display",
        ];
        const surfaces = Object.fromEntries(
          surfaceIds.map((id) => {
            const element = document.getElementById(id);
            if (!element) throw new Error("Missing popup fixture: " + id);
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return [
              id,
              {
                rect: {
                  left: rect.left * ${factor},
                  top: rect.top * ${factor},
                  width: rect.width * ${factor},
                  height: rect.height * ${factor},
                },
                style: Object.fromEntries(
                  properties.map((property) => [
                    property,
                    style.getPropertyValue(property),
                  ]),
                ),
              },
            ];
          }),
        );
        const viewport = {
          width: document.documentElement.clientWidth * ${factor},
          height: document.documentElement.clientHeight * ${factor},
        };
        const tracePoint = (id, x, y) => {
          const svg = document.getElementById(id);
          const matrix = svg.getScreenCTM();
          const expected = new DOMPoint(x, y);
          const screen = expected.matrixTransform(matrix);
          const mapped = screen.matrixTransform(matrix.inverse());
          return {
            expected: { x: expected.x, y: expected.y },
            mapped: { x: mapped.x, y: mapped.y },
            screen: { x: screen.x * ${factor}, y: screen.y * ${factor} },
          };
        };
        const listRect = document.getElementById(
          "popup-pick-list",
        ).getBoundingClientRect();
        const pitParentRect = document
          .getElementById("popup-pit-parent")
          .getBoundingClientRect();
        return {
          factor: ${factor},
          viewport,
          viewportVariables: {
            width: document.documentElement.style.getPropertyValue(
              "--display-zoom-viewport-width",
            ),
            height: document.documentElement.style.getPropertyValue(
              "--display-zoom-viewport-height",
            ),
          },
          surfaces,
          pitParent: {
            left: pitParentRect.left * ${factor},
            top: pitParentRect.top * ${factor},
            width: pitParentRect.width * ${factor},
            height: pitParentRect.height * ${factor},
          },
          pickListAnchorDelta:
            listRect.top * ${factor} -
            anchorRect.bottom * ${factor},
          pickListAnchorLeftDelta:
            listRect.left * ${factor} -
            anchorRect.left * ${factor},
          tracePointer: tracePoint("popup-trace-svg", 200, 150),
          miniDrawingPointer: tracePoint("popup-mini-svg", 50, 50),
        };
      })()
    `);

  window.webContents.setZoomFactor(1);
  await window.webContents.executeJavaScript(`
    (async () => {
      const root = document.documentElement;
      root.removeAttribute("data-display-zoom-active");
      root.style.removeProperty("--display-zoom-inverse");
      root.style.removeProperty("--display-zoom-factor");
      root.style.removeProperty("--display-zoom-viewport-width");
      root.style.removeProperty("--display-zoom-viewport-height");
      window.__applyInputFontScale(1);
      await new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(resolve),
        ),
      );
      return true;
    })()
  `);
  const noZoom = await measurePopupDisplay(1);
  await setDisplayZoom(1);
  const before = await measurePopupDisplay(1);
  const zoom75 = await setDisplayZoom(0.75).then(() =>
    measurePopupDisplay(0.75),
  );
  const zoom125 = await setDisplayZoom(1.25).then(() =>
    measurePopupDisplay(1.25),
  );
  await setDisplayZoom(0.75);
  const popupInputScaleOne = await window.webContents.executeJavaScript(`
    (async () => {
      window.__applyInputFontScale(1);
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const input = document.getElementById("popup-calc-input");
      const row = document.getElementById("popup-calc-row");
      return {
        inputHeight:
          input.getBoundingClientRect().height * 0.75,
        rowHeight: row.getBoundingClientRect().height * 0.75,
        fontSize: Number.parseFloat(getComputedStyle(input).fontSize),
      };
    })()
  `);
  const popupInputScale130 = await window.webContents.executeJavaScript(`
    (async () => {
      window.__applyInputFontScale(1.3);
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const input = document.getElementById("popup-calc-input");
      const row = document.getElementById("popup-calc-row");
      return {
        inputHeight:
          input.getBoundingClientRect().height * 0.75,
        rowHeight: row.getBoundingClientRect().height * 0.75,
        fontSize: Number.parseFloat(getComputedStyle(input).fontSize),
      };
    })()
  `);

  for (const [id, surface] of Object.entries(noZoom.surfaces)) {
    assert.deepEqual(
      before.surfaces[id].style,
      surface.style,
      `${id} computed styles changed at 100%`,
    );
    for (const dimension of ["left", "top", "width", "height"]) {
      assert.ok(
        Math.abs(
          before.surfaces[id].rect[dimension] - surface.rect[dimension],
        ) <= 0.5,
        `${id} ${dimension} changed at 100%`,
      );
    }
  }
  const anchoredSpecs = {
    "popup-fittings": { right: 24, top: 72 },
    "popup-check-window": { right: 24, bottom: 24 },
    "popup-room-trace": { left: 24, top: 24 },
    "popup-call-window": { right: 24, top: 90 },
    "popup-create-window": { left: 24, top: 90 },
    "popup-transfer-window": { right: 24, top: 90 },
    "popup-furniture-settings": { right: 24, top: 90 },
    "popup-aggregate-window": { right: 12, top: 90 },
  };
  const centeredIds = [
    "popup-ask-box",
    "popup-modal",
    "popup-other-box",
    "popup-drawing-picker",
    "popup-sheet-copy-box",
    "popup-paste-preview",
  ];
  for (const measurement of [before, zoom75, zoom125]) {
    assert.ok(
      Math.abs(measurement.pickListAnchorDelta) <= 1 &&
        Math.abs(measurement.pickListAnchorLeftDelta) <= 1,
      `PickInput list missed its anchor at ${measurement.factor}`,
    );
    for (const [id, surface] of Object.entries(measurement.surfaces)) {
      assert.ok(
        surface.rect.left >= -1 &&
          surface.rect.top >= -1 &&
          surface.rect.left + surface.rect.width <=
            measurement.viewport.width + 1 &&
          surface.rect.top + surface.rect.height <=
            measurement.viewport.height + 1,
        `${id} exceeded the ${measurement.factor} viewport: ${JSON.stringify({
          rect: surface.rect,
          viewport: measurement.viewport,
        })}`,
      );
    }
  }
  for (const measurement of [zoom75, zoom125]) {
    const factor = measurement.factor;
    for (const [id, surface] of Object.entries(measurement.surfaces)) {
      const baseline = before.surfaces[id].rect;
      for (const dimension of ["width", "height"]) {
        assert.ok(
          Math.abs(surface.rect[dimension] - baseline[dimension]) <= 1,
          `${id} ${dimension} changed from ${baseline[dimension]} to ${surface.rect[dimension]} at ${factor}`,
        );
      }
    }
    for (const id of centeredIds) {
      const rect = measurement.surfaces[id].rect;
      assert.ok(
        Math.abs(rect.left + rect.width / 2 - measurement.viewport.width / 2) <=
          1 &&
          Math.abs(
            rect.top + rect.height / 2 - measurement.viewport.height / 2,
          ) <= 1,
        `${id} lost its centered position at ${factor}`,
      );
    }
    for (const [id, anchor] of Object.entries(anchoredSpecs)) {
      const rect = measurement.surfaces[id].rect;
      const expectedLeft =
        anchor.left === undefined
          ? measurement.viewport.width - anchor.right * factor - rect.width
          : anchor.left * factor;
      const expectedTop =
        anchor.top === undefined
          ? measurement.viewport.height - anchor.bottom * factor - rect.height
          : anchor.top * factor;
      assert.ok(
        Math.abs(rect.left - expectedLeft) <= 1 &&
          Math.abs(rect.top - expectedTop) <= 1,
        `${id} lost its screen anchor at ${factor}`,
      );
    }
    const pitRect = measurement.surfaces["popup-pit-beam"].rect;
    assert.ok(
      Math.abs(
        pitRect.left -
          (measurement.pitParent.left +
            measurement.pitParent.width -
            10 * factor -
            pitRect.width),
      ) <= 1 &&
        Math.abs(pitRect.top - (measurement.pitParent.top + 30 * factor)) <= 1,
      `Pit popup lost its drawing anchor at ${factor}`,
    );
    const shapePrompt = measurement.surfaces["popup-shape-prompt"].rect;
    assert.ok(
      Math.abs(
        shapePrompt.left +
          shapePrompt.width / 2 -
          measurement.viewport.width / 2,
      ) <= 1 && Math.abs(shapePrompt.top - 120 * factor) <= 1,
      `Shape prompt lost its screen anchor at ${factor}`,
    );
  }
  for (const measurement of [before, zoom75, zoom125]) {
    for (const pointer of [
      measurement.tracePointer,
      measurement.miniDrawingPointer,
    ]) {
      assert.ok(
        Math.abs(pointer.mapped.x - pointer.expected.x) < 0.01 &&
          Math.abs(pointer.mapped.y - pointer.expected.y) < 0.01,
        `SVG pointer coordinates changed at ${measurement.factor}`,
      );
    }
  }
  for (const dimension of ["inputHeight", "rowHeight"]) {
    assert.ok(
      Math.abs(popupInputScale130[dimension] - popupInputScaleOne[dimension]) <=
        0.5,
      `Popup ${dimension} changed with input font scale`,
    );
  }
  assert.ok(
    Math.abs(popupInputScale130.fontSize - 15.6) <= 0.05,
    "Popup input text did not scale to 15.6px",
  );
  await setDisplayZoom(1);
  await window.webContents.executeJavaScript(
    "window.__applyInputFontScale(1); true;",
  );
  return {
    noZoom,
    before,
    zoom75,
    zoom125,
    popupInputScaleOne,
    popupInputScale130,
  };
}

app.whenReady().then(async () => {
  let window;
  try {
    window = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { backgroundThrottling: false, sandbox: false },
    });
    await window.loadFile(fixturePath);
    const cssUrls = getRendererCssFiles().map(
      (cssFile) => pathToFileURL(cssFile).href,
    );
    await window.webContents.executeJavaScript(`
      Promise.all(
        ${JSON.stringify(cssUrls)}.map(
          (href) =>
            new Promise((resolve, reject) => {
              const link = document.createElement("link");
              link.rel = "stylesheet";
              link.href = href;
              link.onload = resolve;
              link.onerror = () =>
                reject(new Error("Failed to load built renderer CSS"));
              document.head.append(link);
            }),
        ),
      )
    `);

    const hookBundle = await buildInputFontScaleHook();
    await window.webContents.executeJavaScript(`
      ${hookBundle}
      window.__applyInputFontScale =
        InputFontScaleHook.applyInputFontScale;
      const NativeMutationObserver = window.MutationObserver;
      window.__inputHeightObserverStats = { created: 0, active: 0 };
      window.MutationObserver = class extends NativeMutationObserver {
        constructor(callback) {
          super(callback);
          this.trackedAsActive = false;
          window.__inputHeightObserverStats.created += 1;
        }

        observe(target, options) {
          super.observe(target, options);
          if (!this.trackedAsActive) {
            this.trackedAsActive = true;
            window.__inputHeightObserverStats.active += 1;
          }
        }

        disconnect() {
          super.disconnect();
          if (this.trackedAsActive) {
            this.trackedAsActive = false;
            window.__inputHeightObserverStats.active -= 1;
          }
        }
      };
      true;
    `);

    if (process.argv.includes("--popup-only")) {
      const popupDisplayZoom = await runPopupDisplayZoomCheck(window);
      console.log(
        JSON.stringify(
          { popupDisplayZoom, css: getRendererCssFiles() },
          null,
          2,
        ),
      );
      return;
    }

    const normal = await measure(window, 1);
    const scaled130 = await measure(window, 1.3);
    const scaled150 = await measure(window, 1.5);
    assert.equal(normal.calculated, 12);
    assert.equal(normal.input, 12);
    assert.equal(normal.heading, 12);
    assert.equal(normal.error, 11);
    assert.equal(normal.checkName, 12);
    assert.equal(normal.explicitLineHeight, "18px");
    assert.equal(normal.negativeCheck, 14);
    assert.equal(normal.negativeCheckColor, "rgb(220, 38, 38)");
    assert.equal(normal.inputHeightObserverActive, 0);
    assert.equal(normal.inputHeightObserverCreated, 0);
    assert.equal(normal.fontScaleClass, false);
    assert.equal(normal.preservedInputCount, 0);
    assert.equal(normal.preservedInputRowCount, 0);
    assert.equal(normal.preservedLineHeightCount, 0);
    const transformedSelect = normal.selectVariants.find(
      (variant) => variant.id === "transformed-select",
    );
    assert.ok(transformedSelect);
    assert.ok(
      Math.abs(transformedSelect.height * 2 - transformedSelect.offsetHeight) <=
        0.5,
    );
    assert.equal(scaled130.calculated, 15.6);
    assert.equal(scaled130.input, 15.6);
    assert.equal(scaled130.heading, normal.heading);
    assert.equal(scaled130.error, 14.3);
    assert.equal(scaled130.checkName, 15.6);
    assert.equal(scaled130.explicitLineHeight, normal.explicitLineHeight);
    assert.equal(scaled130.preservedLineHeightCount, 3);
    assert.ok(scaled130.preservedInputRowCount > 0);
    assert.ok(
      Math.abs(scaled130.negativeCheck - normal.negativeCheck * 1.3) < 0.01,
    );
    assert.equal(scaled130.negativeCheckColor, normal.negativeCheckColor);
    assert.ok(Math.abs(scaled130.select - normal.select * 1.3) < 0.05);
    assert.equal(scaled130.fontScaleClass, true);
    assert.ok(Math.abs(scaled130.textarea - normal.textarea * 1.3) < 0.01);
    assert.ok(
      Math.abs(scaled130.calcSubjectSelect - normal.calcSubjectSelect * 1.3) <
        0.05,
    );
    assert.equal(scaled150.calculated, 18);
    assert.equal(scaled150.input, 18);
    assert.equal(scaled150.heading, normal.heading);
    assert.equal(scaled150.error, 16.5);
    assert.equal(scaled150.checkName, 18);
    assert.equal(scaled150.explicitLineHeight, normal.explicitLineHeight);
    assert.equal(scaled150.preservedLineHeightCount, 3);
    assert.ok(scaled150.preservedInputRowCount > 0);
    assert.ok(
      Math.abs(scaled150.negativeCheck - normal.negativeCheck * 1.5) < 0.01,
    );
    assert.equal(scaled150.negativeCheckColor, normal.negativeCheckColor);
    assert.ok(Math.abs(scaled150.select - normal.select * 1.5) < 0.05);
    assert.equal(scaled150.fontScaleClass, true);
    assert.ok(Math.abs(scaled150.textarea - normal.textarea * 1.5) < 0.01);
    assert.ok(
      Math.abs(scaled150.calcSubjectSelect - normal.calcSubjectSelect * 1.5) <
        0.05,
    );
    for (const [scaled, factor] of [
      [scaled130, 1.3],
      [scaled150, 1.5],
    ]) {
      for (const metric of [
        "rowHeight",
        "cellHeight",
        "inputCellHeight",
        "inputHeight",
        "textareaRowHeight",
        "textareaHeight",
        "explicitInputHeight",
        "errorRowHeight",
        "checkNameRowHeight",
        "checkNameHeight",
        "negativeCheckRowHeight",
        "negativeCheckHeight",
        "calcSubjectSelectRowHeight",
        "calcSubjectSelectHeight",
      ]) {
        assert.ok(
          Math.abs(scaled[metric] - normal[metric]) <= 0.05,
          `${metric} changed from ${normal[metric]} to ${scaled[metric]}`,
        );
      }
      for (const [id, baselineHeight] of Object.entries(
        normal.fixtureHeights,
      )) {
        assert.ok(
          Math.abs(scaled.fixtureHeights[id] - baselineHeight) <= 0.05,
          `${id} changed from ${baselineHeight} to ${scaled.fixtureHeights[id]}`,
        );
      }
      const baselineSelects = new Map(
        normal.selectVariants.map((variant) => [variant.id, variant]),
      );
      assert.equal(scaled.selectVariants.length, normal.selectVariants.length);
      for (const variant of scaled.selectVariants) {
        const baseline = baselineSelects.get(variant.id);
        assert.ok(baseline, `Missing baseline select: ${variant.id}`);
        for (const key of ["height", "offsetHeight"]) {
          assert.ok(
            Math.abs(variant[key] - baseline[key]) <= 0.05,
            `${variant.id} ${key} changed from ${baseline[key]} to ${variant[key]}`,
          );
        }
        if (baseline.rowHeight !== null) {
          assert.ok(
            Math.abs(variant.rowHeight - baseline.rowHeight) <= 0.05,
            `${variant.id} row changed from ${baseline.rowHeight} to ${variant.rowHeight}`,
          );
        }
        assert.ok(
          Math.abs(variant.fontSize - baseline.fontSize * factor) < 0.05,
          `${variant.id} font size did not scale: ${baseline.fontSize} -> ${variant.fontSize}`,
        );
        assert.equal(
          variant.preservedHeight,
          `${baseline.offsetHeight}px`,
          `${variant.id} did not preserve its layout height`,
        );
        if (baseline.rowHeight !== null) {
          assert.equal(
            variant.preservedRowHeight,
            `${baseline.rowHeight}px`,
            `${variant.id} did not preserve its row height`,
          );
        }
      }
    }
    assert.equal(
      normal.selectVariants.find((variant) => variant.id === "estimate-select")
        ?.fontSize,
      12,
    );
    assert.ok(
      Math.abs(
        scaled130.selectVariants.find(
          (variant) => variant.id === "estimate-select",
        ).fontSize - 15.6,
      ) < 0.05,
    );
    assert.ok(
      Math.abs(
        scaled150.selectVariants.find(
          (variant) => variant.id === "estimate-select",
        ).fontSize - 18,
      ) < 0.05,
    );
    assert.equal(scaled130.printPreview, normal.printPreview);
    assert.equal(scaled150.printPreview, normal.printPreview);
    assert.equal(scaled130.printError, normal.printError);
    assert.equal(scaled150.printError, normal.printError);

    const debuggerSession = window.webContents.debugger;
    debuggerSession.attach("1.3");
    await debuggerSession.sendCommand("Emulation.setEmulatedMedia", {
      media: "print",
    });
    const print100 = await measure(window, 1);
    const print130 = await measure(window, 1.3);
    const print150 = await measure(window, 1.5);
    await debuggerSession.sendCommand("Emulation.setEmulatedMedia", {
      media: "screen",
    });
    debuggerSession.detach();
    assert.notEqual(print100.negativeCheckColor, "rgb(220, 38, 38)");
    for (const metric of [
      "rowHeight",
      "cellHeight",
      "inputHeight",
      "selectHeight",
      "textareaHeight",
      "explicitInputHeight",
      "checkNameRowHeight",
      "checkNameHeight",
      "negativeCheckRowHeight",
      "negativeCheckHeight",
      "calculated",
      "input",
      "select",
      "textarea",
      "explicitLineHeight",
      "checkName",
      "negativeCheck",
      "negativeCheckColor",
      "printMediaValue",
      "printMediaInput",
    ]) {
      assert.equal(print130[metric], print100[metric]);
      assert.equal(print150[metric], print100[metric]);
    }
    for (const scaled of [print130, print150]) {
      for (const [id, baselineHeight] of Object.entries(
        print100.fixtureHeights,
      )) {
        assert.equal(scaled.fixtureHeights[id], baselineHeight);
      }
      const baselineSelects = new Map(
        print100.selectVariants.map((variant) => [variant.id, variant]),
      );
      assert.equal(
        scaled.selectVariants.length,
        print100.selectVariants.length,
      );
      for (const variant of scaled.selectVariants) {
        const baseline = baselineSelects.get(variant.id);
        assert.ok(baseline, `Missing print baseline select: ${variant.id}`);
        assert.equal(variant.height, baseline.height);
        assert.equal(variant.offsetHeight, baseline.offsetHeight);
        assert.equal(variant.rowHeight, baseline.rowHeight);
        assert.equal(variant.fontSize, baseline.fontSize);
      }
    }
    const popupDisplayZoom = await runPopupDisplayZoomCheck(window);
    const performanceCheck = await runInputHeightPerformanceCheck(window);
    assert.equal(performanceCheck.scaleOneObserverCount, 0);
    assert.equal(performanceCheck.scaleOnePreservedCount, 0);
    assert.equal(performanceCheck.scaleOnePreservedLineHeightCount, 0);
    assert.equal(performanceCheck.scaleOnePreservedRowCount, 0);
    assert.equal(performanceCheck.rows, 2000);
    assert.equal(performanceCheck.inputs, 6000);
    assert.equal(performanceCheck.missingPreservedHeights, 0);
    assert.equal(performanceCheck.preservedRows, 2000);
    assert.equal(performanceCheck.missingPreservedRowHeights, 0);
    assert.equal(performanceCheck.animationFrameRequests, 1);
    assert.equal(performanceCheck.animationFrameCallbacks, 1);
    assert.ok(
      Math.abs(
        performanceCheck.minInputHeight - performanceCheck.baselineInputHeight,
      ) <= 0.5,
    );
    assert.ok(
      Math.abs(
        performanceCheck.maxInputHeight - performanceCheck.baselineInputHeight,
      ) <= 0.5,
    );
    assert.ok(
      Math.abs(
        performanceCheck.minRowHeight - performanceCheck.baselineRowHeight,
      ) <= 0.5,
    );
    assert.ok(
      Math.abs(
        performanceCheck.maxRowHeight - performanceCheck.baselineRowHeight,
      ) <= 0.5,
    );
    assert.ok(
      Math.abs(
        performanceCheck.existingRowHeightAfter -
          performanceCheck.existingRowHeightBefore,
      ) <= 0.5,
    );
    console.log(
      JSON.stringify(
        {
          screen: {
            scale1: normal,
            scale1_3: scaled130,
            scale1_5: scaled150,
          },
          printMedia: {
            scale1: print100,
            scale1_3: print130,
            scale1_5: print150,
          },
          popupDisplayZoom,
          performanceCheck,
          css: getRendererCssFiles(),
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    window?.close();
    app.quit();
  }
});
