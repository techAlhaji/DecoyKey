import { CONFIG } from "../config.js";

/**
 * Call the DecoyKey MPP Charge server (`POST /api/duress/trigger`), which
 * automatically settles the HTTP 402 `0.05 XLM` payment challenge on Stellar Testnet
 * via `@stellar/mpp/charge/client` and returns the Payment-Receipt + Soroban tx hash.
 */
export async function triggerMppDuressDispatch({
  smartAccountId,
  vaultFreezeTx,
  lockedAtLedger,
  mode = "duress",
}) {
  try {
    const res = await fetch(`${CONFIG.mppServerUrl}/api/duress/trigger`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        smartAccountId,
        vaultFreezeTx,
        lockedAtLedger,
        mode,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `MPP server returned HTTP ${res.status}`,
      };
    }
    return { ok: true, entry: data.entry };
  } catch (err) {
    return {
      ok: false,
      error: `MPP server unreachable at ${CONFIG.mppServerUrl}: ${err?.message || err}`,
    };
  }
}

export async function fetchSilentSecurityLog() {
  try {
    const res = await fetch(`${CONFIG.mppServerUrl}/api/security-log`);
    if (!res.ok) return { ok: false, entries: [] };
    const data = await res.json();
    return { ok: true, entries: data.entries || [] };
  } catch {
    return { ok: false, entries: [] };
  }
}

export async function resetSilentSecurityLog() {
  try {
    await fetch(`${CONFIG.mppServerUrl}/api/security-log/reset`, {
      method: "POST",
    });
  } catch {}
}
