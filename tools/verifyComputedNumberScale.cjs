const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow } = require("electron");

const repoRoot = path.resolve(__dirname, "..");
const fixturePath = path.join(__dirname, "computedNumberScaleFixture.html");
const rendererAssets = path.join(repoRoot, "out", "renderer", "assets");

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
      const root = document.documentElement;
      const controls = [
        ...document.querySelectorAll("input, textarea"),
      ];
      if (${scale} === 1) {
        controls.forEach((control) =>
          control.style.removeProperty("--input-preserved-height"),
        );
      } else if (!root.classList.contains("input-font-scaled")) {
        controls.forEach((control) =>
          control.style.setProperty(
            "--input-preserved-height",
            control.getBoundingClientRect().height + "px",
          ),
        );
      }
      root.style.setProperty("--input-font-scale", "${scale}");
      root.classList.toggle("input-font-scaled", ${scale} !== 1);
      const height = (id) => {
        const element = document.getElementById(id);
        if (!element) throw new Error("Missing fixture element: " + id);
        return element.getBoundingClientRect().height;
      };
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
      const measureLineRatio = (fontFamily, text = "Mg", fontSize = "100px") => {
        const span = document.createElement("span");
        Object.assign(span.style, {
          position: "absolute",
          visibility: "hidden",
          display: "inline-block",
          fontFamily,
          fontSize,
          lineHeight: "normal",
          whiteSpace: "nowrap",
          padding: "0",
          margin: "0",
          border: "0",
        });
        span.textContent = text;
        document.body.append(span);
        const ratio = span.getBoundingClientRect().height / Number.parseFloat(fontSize);
        span.remove();
        return ratio;
      };
      const appFontFamily = getComputedStyle(document.body).fontFamily;
      const appLineRatio = measureLineRatio(appFontFamily, "Mg");
      const appCjkLineRatio = measureLineRatio(appFontFamily, "あ");
      const uaInput = document.createElement("input");
      Object.assign(uaInput.style, {
        position: "absolute",
        visibility: "hidden",
      });
      document.body.append(uaInput);
      const uaFontFamily = getComputedStyle(uaInput).fontFamily;
      uaInput.remove();
      const uaLineRatio =
        uaFontFamily === appFontFamily
          ? appLineRatio
          : measureLineRatio(uaFontFamily);
      root.style.setProperty("--input-line-ratio", String(appLineRatio));
      root.style.setProperty(
        "--input-cjk-line-ratio",
        String(appCjkLineRatio),
      );
      root.style.setProperty("--input-ua-line-ratio", String(uaLineRatio));
      return {
        appFontFamily,
        appLineRatio,
        appCjkLineRatio,
        uaFontFamily,
        uaLineRatio,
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
        selectVariants: [
          "pit-select",
          "frame-select",
          "room-select",
          "fireproof-select",
        ].map((id) => ({ id, height: height(id), fontSize: fontSize(id) })),
        textareaRowHeight: height("textarea-row"),
        textareaHeight: height("calc-textarea"),
        textarea: fontSize("calc-textarea"),
        textareaStyles: inputStyles("calc-textarea"),
        explicitInputHeight: height("explicit-line-height"),
        explicitLineHeight: lineHeight("explicit-line-height"),
        error: fontSize("error-value"),
        errorRowHeight: height("error-row"),
        printPreview: fontSize("print-value"),
        printError: fontSize("print-error"),
        checkNameRowHeight: height("check-name-row"),
        checkNameHeight: height("check-name"),
        checkName: fontSize("check-name"),
        checkNameLineHeight: lineHeight("check-name"),
        negativeCheckRowHeight: height("negative-check-row"),
        negativeCheckHeight: height("negative-check-quantity"),
        negativeCheck: fontSize("negative-check-quantity"),
        negativeCheckColor: color("negative-check-quantity"),
        printMediaValue: fontSize("print-media-value"),
        printMediaInput: fontSize("print-media-input"),
      };
    })()
  `);
}

app.whenReady().then(async () => {
  let window;
  try {
    window = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: false },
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
    assert.equal(scaled130.calculated, 15.6);
    assert.equal(scaled130.input, 15.6);
    assert.equal(scaled130.heading, normal.heading);
    assert.equal(scaled130.error, 14.3);
    assert.equal(scaled130.checkName, 15.6);
    assert.equal(scaled130.explicitLineHeight, normal.explicitLineHeight);
    assert.ok(
      Math.abs(scaled130.negativeCheck - normal.negativeCheck * 1.3) < 0.01,
    );
    assert.equal(scaled130.negativeCheckColor, normal.negativeCheckColor);
    assert.ok(Math.abs(scaled130.select - normal.select * 1.3) < 0.01);
    assert.ok(Math.abs(scaled130.textarea - normal.textarea * 1.3) < 0.01);
    assert.equal(scaled150.calculated, 18);
    assert.equal(scaled150.input, 18);
    assert.equal(scaled150.heading, normal.heading);
    assert.equal(scaled150.error, 16.5);
    assert.equal(scaled150.checkName, 18);
    assert.equal(scaled150.explicitLineHeight, normal.explicitLineHeight);
    assert.ok(
      Math.abs(scaled150.negativeCheck - normal.negativeCheck * 1.5) < 0.01,
    );
    assert.equal(scaled150.negativeCheckColor, normal.negativeCheckColor);
    assert.ok(Math.abs(scaled150.select - normal.select * 1.5) < 0.01);
    assert.ok(Math.abs(scaled150.textarea - normal.textarea * 1.5) < 0.01);
    for (const scaled of [scaled130, scaled150]) {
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
      ]) {
        assert.ok(
          Math.abs(scaled[metric] - normal[metric]) <= 0.5,
          `${metric} changed from ${normal[metric]} to ${scaled[metric]}`,
        );
      }
    }
    assert.ok(scaled130.selectHeight > normal.selectHeight);
    assert.ok(scaled150.selectHeight > normal.selectHeight);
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
