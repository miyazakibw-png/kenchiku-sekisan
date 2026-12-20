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
      document.documentElement.style.setProperty("--input-font-scale", "${scale}");
      const fontSize = (id) => {
        const element = document.getElementById(id);
        if (!element) throw new Error("Missing fixture element: " + id);
        return Number.parseFloat(getComputedStyle(element).fontSize);
      };
      return {
        calculated: fontSize("calc-value"),
        inputCell: fontSize("input-cell"),
        input: fontSize("calc-input"),
        heading: fontSize("heading"),
        error: fontSize("error-value"),
        print: fontSize("print-value"),
        printError: fontSize("print-error"),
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
    const scaled = await measure(window, 1.3);
    assert.equal(normal.calculated, 12);
    assert.equal(normal.inputCell, 12);
    assert.equal(normal.input, 12);
    assert.equal(normal.heading, 12);
    assert.equal(normal.error, 11);
    assert.equal(scaled.calculated, 15.6);
    assert.equal(scaled.inputCell, normal.inputCell);
    assert.ok(Math.abs(scaled.input - normal.input * 1.3) < 0.01);
    assert.equal(scaled.heading, normal.heading);
    assert.ok(Math.abs(scaled.error - normal.error * 1.3) < 0.01);
    assert.equal(scaled.print, normal.print);
    assert.equal(scaled.printError, normal.printError);
    console.log(
      JSON.stringify(
        { scale1: normal, scale1_3: scaled, css: getRendererCssFiles() },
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
