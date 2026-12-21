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

app.whenReady().then(async () => {
  let window;
  try {
    window = new BrowserWindow({
      show: false,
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
