import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HARNESS_DIR = resolve(__dirname, "..", "harness");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const HARNESS_URL = "http://localhost:5173";
const CDP_PORT = 9229;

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
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.method === "Runtime.exceptionThrown") {
        console.error("[chrome exception]", JSON.stringify(msg.params.exceptionDetails));
      } else if (msg.method === "Runtime.consoleAPICalled") {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
        console.log(`[chrome ${msg.params.type}] ${text}`);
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

  close() {
    this.ws.close();
  }
}

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), "decoykey-chrome-"));
  let viteProc = null;
  let chromeProc = null;
  let cdp = null;

  try {
    console.log("1. Starting Vite dev server for harness/ on http://localhost:5173...");
    viteProc = spawn("npm.cmd", ["run", "dev"], {
      cwd: HARNESS_DIR,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    viteProc.stderr.on("data", (d) => process.stderr.write(`[vite] ${d}`));

    await waitForHttp(HARNESS_URL, 30000);
    console.log("   Vite server ready.");

    console.log("2. Launching real Google Chrome with CDP WebAuthn virtual authenticator...");
    chromeProc = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        HARNESS_URL,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`, 20000);
    let pageTarget = null;
    for (let i = 0; i < 20; i++) {
      const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      pageTarget = targets.find((t) => t.type === "page" && t.url.startsWith(HARNESS_URL));
      if (pageTarget) break;
      await sleep(500);
    }
    if (!pageTarget) throw new Error("Could not find Chrome page target for harness");

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    console.log(`   Virtual CTAP2 P-256 authenticator enabled: ${authenticatorId}`);

    // Reload page after attaching Runtime/WebAuthn so we capture any module load errors
    await cdp.send("Page.reload", { ignoreCache: true });
    for (let i = 0; i < 30; i++) {
      const { result } = await cdp.send("Runtime.evaluate", {
        expression: `Boolean(window.__harnessReady)`,
        returnByValue: true,
      });
      if (result?.value === true) break;
      await sleep(500);
    }
    console.log("3. Triggering #btn-run-all in real Chrome...");
    await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById("btn-run-all").click()`,
    });

    // Poll status and print incremental logs
    let lastLogLen = 0;
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
      await sleep(2000);
      const { result } = await cdp.send("Runtime.evaluate", {
        expression: `JSON.stringify({
          status: document.getElementById("status")?.textContent || "",
          log: document.getElementById("log")?.textContent || "",
          results: document.getElementById("results")?.textContent || "{}"
        })`,
        returnByValue: true,
      });
      const snapshot = JSON.parse(result.value);
      if (snapshot.log.length > lastLogLen) {
        process.stdout.write(snapshot.log.slice(lastLogLen));
        lastLogLen = snapshot.log.length;
      }
      if (snapshot.status === "PASS") {
        console.log("\n=== STRUCTURED BROWSER WEBAUTHN RESULTS ===");
        console.log(snapshot.results);
        return;
      }
      if (snapshot.status === "FAIL") {
        console.error("\n=== BROWSER WEBAUTHN E2E FAILED ===");
        console.error(snapshot.results);
        process.exitCode = 1;
        return;
      }
    }
    throw new Error("Timed out waiting for browser WebAuthn E2E completion");
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    if (viteProc) viteProc.kill();
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("HARNESS RUNNER ERROR:", err);
  process.exit(1);
});
