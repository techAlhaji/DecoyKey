import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(__dirname, "..", "app");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const APP_URL = "http://localhost:5175";
const CDP_PORT = 9231;
const SCREENSHOT_DIR =
  process.env.SCREENSHOT_DIR || resolve(__dirname, "..", "app", "e2e-screenshots");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 30000) {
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
    this.consoleErrors = [];
    this.exceptions = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params.exceptionDetails);
      } else if (
        msg.method === "Runtime.consoleAPICalled" &&
        msg.params.type === "error"
      ) {
        const text = (msg.params.args || [])
          .map((a) => a.value ?? a.description ?? "")
          .join(" ");
        this.consoleErrors.push(text);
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
    const bodyText = await this.evalVal(`document.body.innerText.slice(0, 800)`);
    throw new Error(`Timed out waiting for [${label}]. Page text:\n${bodyText}`);
  }

  async click(selector) {
    await this.waitFor(
      `document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`,
      `clickable ${selector}`
    );
    await this.evalVal(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }

  async setInput(selector, value) {
    await this.waitFor(`document.querySelector(${JSON.stringify(selector)})`, `input ${selector}`);
    await this.evalVal(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }

  async screenshot(filename) {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const outPath = join(SCREENSHOT_DIR, filename);
    writeFileSync(outPath, Buffer.from(data, "base64"));
    console.log(`   [screenshot] ${outPath}`);
    return outPath;
  }

  close() {
    this.ws.close();
  }
}

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), "decoykey-ui-e2e-"));
  let viteProc = null;
  let chromeProc = null;
  let cdp = null;
  const report = { txs: {}, checks: {} };

  try {
    console.log("1. Starting Stage 2 Demo Wallet Vite server on http://localhost:5175...");
    viteProc = spawn("npm.cmd", ["run", "dev"], {
      cwd: APP_DIR,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForHttp(APP_URL, 30000);

    console.log("2. Launching real Google Chrome with CTAP2 P-256 virtual authenticator...");
    chromeProc = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        "--window-size=1280,960",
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
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 920,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    // Screen A: Welcome
    await cdp.waitFor(`document.querySelector('#btn-create-wallet')`, "Welcome Screen");
    await cdp.screenshot("01-welcome.png");
    await cdp.click("#btn-create-wallet");

    // Screen B: Wallet Creation
    console.log("3. [UI E2E] Registering Normal & Duress passkeys + Recovery account...");
    await cdp.click("#btn-register-normal");
    await cdp.waitFor(`!document.querySelector('#btn-register-normal')`, "Normal passkey registered");
    await cdp.click("#btn-register-duress");
    await cdp.waitFor(`!document.querySelector('#btn-register-duress')`, "Duress passkey registered");
    await cdp.click("#btn-generate-recovery");
    await cdp.waitFor(`document.querySelector('#btn-toggle-secret')`, "Recovery generated");
    await cdp.click("#btn-toggle-secret");
    const recoverySecret = await cdp.evalVal(`document.querySelector('#recovery-secret-display').textContent.trim()`);
    const recoveryAddress = await cdp.evalVal(`document.querySelector('#recovery-address-input').value.trim()`);
    await cdp.click("#btn-toggle-secret"); // re-mask before screenshot
    await cdp.click("#chk-saved-secret");
    await cdp.screenshot("02-create-wallet.png");

    console.log("4. [UI E2E] Deploying atomic OZ v0.8.0 smart account + DuressPolicy...");
    await cdp.click("#btn-deploy-wallet");
    await cdp.waitFor(`document.querySelector('#btn-enter-dashboard')`, "Wallet deployed", 120000);
    const smartAccountId = await cdp.evalVal(`document.querySelector('.kv-val a').textContent.trim()`);
    report.smartAccountId = smartAccountId;
    report.recoveryAddress = recoveryAddress;
    console.log(`   Smart Account Deployed: ${smartAccountId}`);
    await cdp.click("#btn-enter-dashboard");

    // Verify localStorage contains NO recovery secret!
    const lsDump = await cdp.evalVal(`JSON.stringify(localStorage)`);
    if (lsDump.includes(recoverySecret)) {
      throw new Error("SECURITY FAILURE: Recovery secret was persisted in localStorage!");
    }
    report.checks.noSecretsInLocalStorage = true;

    // Screen C: Dashboard (Unlocked)
    await cdp.waitFor(`document.querySelector('#wallet-balance')?.textContent.includes('50')`, "Dashboard 50 XLM balance");
    await cdp.screenshot("03-dashboard-unlocked.png");

    // Responsive mobile check (390x844)
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    const noHorizontalOverflow = await cdp.evalVal(`document.documentElement.scrollWidth <= window.innerWidth + 2`);
    report.checks.mobileResponsiveNoOverflow = noHorizontalOverflow;
    await cdp.screenshot("04-dashboard-mobile.png");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 920,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Screen D: Normal Transfer (5 XLM -> recoveryAddress)
    console.log("5. [UI E2E] Executing Normal Passkey Transfer (5 XLM)...");
    await cdp.click("#btn-open-transfer");
    await cdp.setInput("#transfer-recipient", recoveryAddress);
    await cdp.setInput("#transfer-amount", "5");
    await cdp.click("#btn-review-transfer");
    await cdp.click("#btn-confirm-transfer");
    await cdp.waitFor(`document.querySelector('#transfer-success')`, "Normal transfer settled", 90000);
    report.txs.normalTransfer = await cdp.evalVal(`document.querySelector('#transfer-success a').textContent.trim()`);
    console.log(`   PASS - Normal Transfer Tx: ${report.txs.normalTransfer}`);
    await cdp.click("#transfer-success button");

    // Screen E: Duress Activation (decoy_checkin)
    console.log("6. [UI E2E] Activating Duress Mode via Duress Passkey...");
    await cdp.click("#btn-open-duress");
    await cdp.waitFor(`document.querySelector('#btn-confirm-duress')`, "Duress screen");
    await cdp.screenshot("05-duress-activation.png");
    await cdp.click("#btn-confirm-duress");
    await cdp.waitFor(`document.querySelector('#duress-confirmed')`, "Duress confirmed via RPC", 90000);
    report.txs.duressActivation = await cdp.evalVal(`document.querySelector('#duress-confirmed a').textContent.trim()`);
    console.log(`   PASS - Duress Activation Tx: ${report.txs.duressActivation}`);
    await cdp.click("#btn-duress-to-dashboard");

    // Screen F: Locked Account + On-Chain Rejection Proof
    console.log("7. [UI E2E] Verifying Locked Dashboard & On-Chain Normal Transfer Rejection...");
    await cdp.waitFor(`document.querySelector('#locked-banner')`, "Locked banner");
    const transferDisabled = await cdp.evalVal(`document.querySelector('#btn-open-transfer').disabled`);
    const lockText = await cdp.evalVal(`document.querySelector('#onchain-lock-status').textContent.trim()`);
    if (!transferDisabled || !lockText.includes("LOCKED")) {
      throw new Error(`Expected locked UI state, got disabled=${transferDisabled}, text=${lockText}`);
    }
    await cdp.click("#btn-prove-locked-rejection");
    await cdp.waitFor(`document.querySelector('#locked-rejection-result')`, "Locked transfer rejection", 60000);
    report.checks.lockedTransferRejected = await cdp.evalVal(`document.querySelector('#locked-rejection-result').textContent.trim()`);
    console.log(`   PASS - ${report.checks.lockedTransferRejected}`);
    await cdp.screenshot("06-dashboard-locked.png");

    // Screen G: Timelocked Recovery (Request -> Early Rejection -> Wait -> Complete)
    console.log("8. [UI E2E] Executing Timelocked Recovery...");
    await cdp.click("#btn-open-recovery-primary");
    await cdp.setInput("#recovery-secret-input", recoverySecret);
    await cdp.click("#btn-request-recovery");
    await cdp.waitFor(`document.querySelector('#btn-complete-recovery')`, "Recovery requested", 90000);
    report.txs.requestRecovery = await cdp.evalVal(`document.querySelector('#recovery-info a').textContent.trim()`);
    console.log(`   PASS - Request Recovery Tx: ${report.txs.requestRecovery}`);
    await cdp.screenshot("07-recovery-timelock.png");

    // Early complete_recovery attempt -> must fail with timelock error!
    await cdp.click("#btn-complete-recovery");
    await cdp.waitFor(`document.querySelector('#recovery-error')`, "Early recovery rejected", 45000);
    report.checks.earlyRecoveryRejected = await cdp.evalVal(`document.querySelector('#recovery-error').textContent.trim()`);
    console.log(`   PASS - ${report.checks.earlyRecoveryRejected}`);

    // Wait for timelock to elapse (live ledger poll in UI)
    console.log("   Waiting for Testnet timelock to elapse...");
    await cdp.waitFor(`document.querySelector('#recovery-unlock-ledger')?.textContent.includes('Timelock elapsed')`, "Timelock elapsed", 90000);
    await cdp.click("#btn-complete-recovery");
    await cdp.waitFor(`document.querySelector('#recovery-lock-status')?.textContent.trim() === 'UNLOCKED'`, "Recovery completed", 90000);
    report.txs.completeRecovery = await cdp.evalVal(`document.querySelector('#recovery-info a').textContent.trim()`);
    console.log(`   PASS - Complete Recovery Tx: ${report.txs.completeRecovery}`);

    // Post-Recovery Normal Transfer (2 XLM)
    console.log("9. [UI E2E] Executing Post-Recovery Normal Transfer (2 XLM)...");
    await cdp.click("button.btn-ghost"); // Back to Dashboard
    await cdp.click("#btn-open-transfer");
    await cdp.setInput("#transfer-recipient", recoveryAddress);
    await cdp.setInput("#transfer-amount", "2");
    await cdp.click("#btn-review-transfer");
    await cdp.click("#btn-confirm-transfer");
    await cdp.waitFor(`document.querySelector('#transfer-success')`, "Post-recovery transfer settled", 90000);
    report.txs.postRecoveryTransfer = await cdp.evalVal(`document.querySelector('#transfer-success a').textContent.trim()`);
    console.log(`   PASS - Post-Recovery Transfer Tx: ${report.txs.postRecoveryTransfer}`);

    report.checks.uncaughtExceptions = cdp.exceptions.length;
    report.checks.consoleErrors = cdp.consoleErrors.length;

    console.log("\n=== STAGE 2 UI E2E REPORT ===");
    console.log(JSON.stringify(report, null, 2));

    if (cdp.exceptions.length > 0) {
      throw new Error(`Uncaught browser exceptions: ${JSON.stringify(cdp.exceptions)}`);
    }
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    if (viteProc) viteProc.kill();
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("STAGE 2 UI E2E FAILED:", err);
  process.exit(1);
});
