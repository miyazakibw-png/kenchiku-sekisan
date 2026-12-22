const assert = require("node:assert/strict");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");
const esbuild = require("esbuild");

const repoRoot = path.resolve(__dirname, "..");
const fixturePath = path.join(__dirname, "tableSelectHeightsFixture.html");

async function buildHookRunner() {
  const { outputFiles } = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { useTableSelectHeights } from "./src/renderer/src/hooks/useTableSelectHeights";

        function HookRunner() {
          useTableSelectHeights();
          return null;
        }

        createRoot(document.getElementById("hook")).render(
          React.createElement(HookRunner),
        );
      `,
      loader: "js",
      resolveDir: repoRoot,
      sourcefile: "tableSelectHeightsFixture.js",
    },
    bundle: true,
    define: { "process.env.NODE_ENV": '"production"' },
    format: "iife",
    platform: "browser",
    write: false,
  });
  return outputFiles[0].text;
}

function benchmarkRows() {
  return Array.from(
    { length: 2000 },
    () => `
      <tr>
        <td><input type="text" value="A" /></td>
        <td><input type="number" value="1" /></td>
        <td><input type="search" value="B" /></td>
        <td><select><option>計算書</option></select></td>
      </tr>
    `,
  ).join("");
}

async function waitForResult(webContents, script, isReady, description) {
  const deadline = Date.now() + 30000;
  let result;
  while (Date.now() < deadline) {
    result = await webContents.executeJavaScript(script);
    if (isReady(result)) return result;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(
    `Timed out waiting for ${description}: ${JSON.stringify(result)}`,
  );
}

async function main() {
  await app.whenReady();
  const window = new BrowserWindow({
    show: true,
    width: 1200,
    height: 900,
    webPreferences: { backgroundThrottling: false, sandbox: false },
  });
  window.webContents.on("console-message", (...args) => {
    console.error("Renderer console:", ...args.slice(1));
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    console.error("Renderer process exited:", details);
  });

  try {
    await window.loadFile(fixturePath);
    console.log("Loaded table select height fixture");
    await window.webContents.executeJavaScript(
      `document.querySelector("#benchmark tbody").innerHTML = ${JSON.stringify(benchmarkRows())}`,
    );
    const before = await window.webContents.executeJavaScript(`
      (() => {
        const height = (id) => document.getElementById(id).offsetHeight;
        return {
          input: height("mechanism-input"),
          select: height("mechanism-select"),
          row: document.getElementById("mechanism-row").getBoundingClientRect().height,
          benchmarkInput: document.querySelector("#benchmark input").offsetHeight,
          benchmarkSelect: document.querySelector("#benchmark select").offsetHeight,
          benchmarkRow: document.querySelector("#benchmark tr").getBoundingClientRect().height,
          untouchedSelects: [
            "no-input-select",
            "checkbox-select",
            "password-select",
            "hidden-select",
            "multiple-select",
            "size-select",
            "print-select",
          ].map((id) => ({ id, height: height(id) })),
        };
      })()
    `);

    const bundle = await buildHookRunner();
    console.log("Built table select height hook bundle");
    try {
      await window.webContents.executeJavaScript(`
        window.__tableSelectFixtureStarted = performance.now();
        ${bundle}
      `);
      console.log("Executed table select height hook bundle");
    } catch (error) {
      console.error(
        "Failed to execute table select height hook bundle:",
        error,
      );
      throw error;
    }
    const result = await waitForResult(
      window.webContents,
      `
        (() => {
          const height = (id) =>
            document.getElementById(id).offsetHeight;
          const rowHeight = (selector) =>
            document.querySelector(selector).getBoundingClientRect().height;
          return {
            elapsedMs:
              performance.now() - window.__tableSelectFixtureStarted,
            matchedBenchmarkSelects: document.querySelectorAll(
              "#benchmark td select[data-match-input-height]",
            ).length,
            mechanism: {
              input: height("mechanism-input"),
              select: height("mechanism-select"),
              matched: document
                .getElementById("mechanism-select")
                .hasAttribute("data-match-input-height"),
              row: rowHeight("#mechanism-row"),
            },
            date: {
              input: height("date-input"),
              select: height("date-select"),
              matched: document
                .getElementById("date-select")
                .hasAttribute("data-match-input-height"),
            },
            benchmark: {
              inputs: document.querySelectorAll("#benchmark input").length,
              select: document.querySelector("#benchmark select").offsetHeight,
              row: rowHeight("#benchmark tr"),
            },
            untouchedSelects: [
              "no-input-select",
              "checkbox-select",
              "password-select",
              "hidden-select",
              "multiple-select",
              "size-select",
              "print-select",
            ].map((id) => ({
              id,
              height: height(id),
              matched: document
                .getElementById(id)
                .hasAttribute("data-match-input-height"),
            })),
          };
        })()
      `,
      (snapshot) =>
        snapshot.matchedBenchmarkSelects === 2000 &&
        snapshot.mechanism.matched &&
        snapshot.date.matched,
      "initial table select height matching",
    );

    assert.equal(result.mechanism.input, 28);
    assert.equal(result.mechanism.select, result.mechanism.input);
    assert.equal(result.mechanism.row, before.row);
    assert.equal(result.date.select, result.date.input);
    assert.equal(result.benchmark.inputs, 6000);
    assert.ok(before.benchmarkInput > before.benchmarkSelect);
    assert.equal(result.benchmark.select, before.benchmarkInput);
    assert.equal(result.benchmark.row, before.benchmarkRow);
    assert.equal(result.matchedBenchmarkSelects, 2000);
    const untouchedHeights = new Map(
      before.untouchedSelects.map(({ id, height }) => [id, height]),
    );
    result.untouchedSelects.forEach(({ id, height, matched }) => {
      assert.equal(matched, false, `${id} should not be matched`);
      assert.equal(
        height,
        untouchedHeights.get(id),
        `${id} should stay natural`,
      );
    });

    await window.webContents.executeJavaScript(`
      document.getElementById("dynamic").innerHTML = \`
        <table>
          <tbody>
            <tr id="dynamic-row">
              <td><input id="dynamic-input" style="height: 30px; padding: 6px" /></td>
              <td>
                <select id="dynamic-select">
                  <option>動的追加</option>
                </select>
              </td>
            </tr>
          </tbody>
        </table>
      \`;
    `);
    const dynamic = await waitForResult(
      window.webContents,
      `
        (() => {
          const input = document.getElementById("dynamic-input");
          const select = document.getElementById("dynamic-select");
          return {
            input: input?.offsetHeight,
            select: select?.offsetHeight,
            matched: select?.hasAttribute("data-match-input-height"),
          };
        })()
      `,
      (snapshot) => snapshot?.matched && snapshot.select === snapshot.input,
      "dynamically added row",
    );
    assert.equal(dynamic.select, dynamic.input);

    const changed = await waitForResult(
      window.webContents,
      `
      (() => {
        const input = document.getElementById("mechanism-input");
        const select = document.getElementById("mechanism-select");
        if (input.style.height !== "32px") {
          input.style.height = "32px";
          input.style.padding = "6px";
        }
        return {
          input: input.offsetHeight,
          select: select.offsetHeight,
        };
      })()
    `,
      (snapshot) => snapshot.select === snapshot.input,
      "changed input height",
    );
    assert.equal(changed.select, changed.input);

    const rootRefresh = await waitForResult(
      window.webContents,
      `
      (() => {
        const input = document.getElementById("mechanism-input");
        const select = document.getElementById("mechanism-select");
        if (!document.documentElement.dataset.fixtureRefresh) {
          select.style.setProperty("--table-select-height", "12px");
          select.setAttribute("data-match-input-height", "");
          document.documentElement.dataset.fixtureRefresh = "true";
        }
        const height = input.offsetHeight;
        const savedHeight = select.style.getPropertyValue(
          "--table-select-height",
        );
        return {
          input: height,
          select: select.offsetHeight,
          savedHeight,
        };
      })()
    `,
      (snapshot) => snapshot.savedHeight === snapshot.input + "px",
      "root settings refresh",
    );
    assert.equal(rootRefresh.select, rootRefresh.input);

    console.log(
      JSON.stringify(
        {
          before,
          after: result,
          observerChecks: { dynamic, changed, rootRefresh },
        },
        null,
        2,
      ),
    );
  } finally {
    if (!window.isDestroyed()) window.destroy();
    app.quit();
  }
}

void main().catch((error) => {
  console.error(error);
  app.exit(1);
});
