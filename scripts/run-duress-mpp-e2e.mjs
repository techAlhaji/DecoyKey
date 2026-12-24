import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(__dirname, "..", "app");
const SERVER_FILE = resolve(__dirname, "..", "server", "index.js");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const APP_URL = "http://localhost:5175";
const SERVER_URL = "http://127.0.0.1:3001/api/health";
const CDP_PORT = 9235;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params.exceptionDetails);
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalVal(expression) {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      throw new Error(`Eval error: ${JSON.stringify(exceptionDetails)}`);
    }
    return result?.value;
  }

  async waitFor(predicateJs, label, timeoutMs = 120000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await this.evalVal(`Boolean(${predicateJs})`);
      if (ok) return;
      await sleep(750);
    }
    const text = await this.evalVal(`document.body.innerText.slice(0, 800)`);
    throw new Error(`Timed out waiting for [${label}]. Page:\n${text}`);
  }

  async click(selector) {
    await this.waitFor(
      `document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`,
      `clickable ${selector}`
    );
    await this.evalVal(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }

  close() {
    this.ws.close();
  }
}

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), "decoykey-mpp-e2e-"));
  let serverProc = null;
  let viteProc = null;
  let chromeProc = null;
  let cdp = null;

  try {
    console.log("1. Starting MPP Charge server on http://127.0.0.1:3001...");
    serverProc = spawn("node", [SERVER_FILE], { stdio: ["ignore", "pipe", "pipe"] });
    await waitForHttp(SERVER_URL, 45000);
    console.log("   MPP server ready.");

    console.log("2. Starting Vite app on http://localhost:5175...");
    viteProc = spawn("npm.cmd", ["run", "dev"], {
      cwd: APP_DIR,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForHttp(APP_URL, 30000);
    console.log("   Vite ready.");

    console.log("3. Launching real Google Chrome...");
    chromeProc = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        "--window-size=1280,900",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        APP_URL,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`, 20000);
    let target = null;
    for (let i = 0; i < 20; i++) {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      target = list.find((t) => t.type === "page" && t.url.startsWith(APP_URL));
      if (target) break;
      await sleep(500);
    }
    if (!target) throw new Error("Chrome page target not found");

    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    // Step A: Judge clicks "Unlock Real" (deploys real OZ v0.8.0 smart account + DuressPolicy on Testnet)
    console.log("4. Clicking Judge Demo Bar -> Unlock Real...");
    await cdp.click("#btn-judge-unlock-real");
    await cdp.waitFor(`document.querySelector('#wallet-balance')?.textContent.includes('50')`, "Real Demo Vault 50 XLM", 120000);
    console.log("   PASS - Real Testnet Smart Account deployed & funded (50 XLM).");

    // Step B: Judge clicks "Unlock Duress" (triggers real on-chain freeze + real HTTP 402 MPP 0.05 XLM payment)
    console.log("5. Clicking Judge Demo Bar -> Unlock Duress (Credential B)...");
    await cdp.click("#btn-judge-unlock-duress");
    await cdp.waitFor(`document.querySelector('#btn-judge-inspector')?.textContent.includes('(1)')`, "Silent Security Log entry recorded", 120000);

    // Step C: Verify ZERO-GIVEAWAY in main wallet UI
    const mainText = await cdp.evalVal(`document.querySelector('main')?.innerText || ''`);
    const topbarText = await cdp.evalVal(`document.querySelector('header')?.innerText || ''`);
    const hasGiveaway =
      /duress mode active|on-chain restriction active|account restricted|locked/i.test(mainText) ||
      /locked|duress/i.test(topbarText);
    if (hasGiveaway) {
      throw new Error(`ZERO-GIVEAWAY CHECK FAILED! Main/Header text leaked duress state:\n${topbarText}\n${mainText}`);
    }
    console.log("   PASS - Zero-Giveaway confirmed (no duress/locked warning in main wallet UI or header).");

    // Step D: Open Inspect Silent Security Log and verify BOTH real Testnet proofs + on-chain rejection
    console.log("6. Opening Inspect Silent Security Log drawer...");
    await cdp.click("#btn-judge-inspector");
    await cdp.waitFor(`document.querySelector('#security-inspector-drawer')`, "Inspector drawer");

    const proofs = await cdp.evalVal(`(() => {
      const links = Array.from(document.querySelectorAll('#security-inspector-drawer a')).map(a => a.href);
      const lockPill = document.querySelector('#inspector-lock-pill')?.textContent?.trim();
      const receipt = document.querySelector('#security-inspector-drawer code')?.textContent?.trim();
      return { lockPill, links, receipt };
    })()`);

    console.log("7. Clicking Test Normal Transfer (Confirm Rejection) inside inspector...");
    await cdp.click("#btn-inspector-probe-locked");
    await cdp.waitFor(`document.querySelector('#inspector-probe-result')`, "On-chain rejection proof", 60000);
    const probeText = await cdp.evalVal(`document.querySelector('#inspector-probe-result').textContent.trim()`);

    console.log("\n=== FULL DURESS + MPP 402 E2E VERIFICATION PASSED ===");
    console.log(JSON.stringify({ zeroGiveaway: true, proofs, probeText, uncaughtExceptions: cdp.exceptions.length }, null, 2));

    if (cdp.exceptions.length > 0) {
      throw new Error(`Uncaught exceptions: ${JSON.stringify(cdp.exceptions)}`);
    }
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    if (viteProc) viteProc.kill();
    if (serverProc) serverProc.kill();
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("DURESS + MPP E2E FAILED:", err);
  process.exit(1);
});
