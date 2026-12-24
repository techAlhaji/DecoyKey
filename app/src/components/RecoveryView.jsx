import React, { useEffect, useState } from "react";
import { explorerTxUrl } from "../config.js";
import {
  completeOnChainRecovery,
  getLatestTestnetLedger,
  requestOnChainRecovery,
} from "../lib/stellar.js";

export function RecoveryView({
  wallet,
  snapshot,
  onBack,
  onStateUpdated,
  onRecordTx,
}) {
  const [recoverySecret, setRecoverySecret] = useState("");
  const [liveLedger, setLiveLedger] = useState(snapshot?.latestLedger || 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [lastTx, setLastTx] = useState("");

  const policyState = snapshot?.policyState;
  const locked = policyState?.locked ?? false;
  const requestedAt = policyState?.recoveryRequestedAt ?? null;
  const delayLedgers = policyState?.recoveryDelayLedgers ?? 0;
  const unlockLedger =
    requestedAt != null ? requestedAt + delayLedgers : null;
  const remainingLedgers =
    unlockLedger != null ? Math.max(0, unlockLedger - liveLedger) : null;

  // Clear secret from memory on unmount.
  useEffect(() => {
    return () => {
      setRecoverySecret("");
    };
  }, []);

  function handleBack() {
    setRecoverySecret("");
    onBack();
  }

  function handleClearSecret() {
    setRecoverySecret("");
    setError("");
  }

  function isAuthMismatchError(msg) {
    return (
      msg.includes("Invalid Stellar secret key") ||
      msg.includes("does not match the on-chain recovery address")
    );
  }
  useEffect(() => {
    setLiveLedger(snapshot?.latestLedger || 0);
  }, [snapshot?.latestLedger]);

  useEffect(() => {
    if (!locked || requestedAt == null || remainingLedgers === 0) return;
    const id = setInterval(async () => {
      try {
        const seq = await getLatestTestnetLedger();
        setLiveLedger(seq);
      } catch {}
    }, 4000);
    return () => clearInterval(id);
  }, [locked, requestedAt, remainingLedgers]);

  async function handleRequestRecovery() {
    setError("");
    setInfo("");
    setBusy(true);
    try {
      const { hash, snapshot: nextSnap } = await requestOnChainRecovery({
        contractId: wallet.contractId,
        recoverySecret,
        expectedRecoveryAddress: policyState.recoveryAddress,
      });
      setLastTx(hash);
      setLiveLedger(nextSnap.latestLedger);
      setInfo(
        `Recovery requested on-chain at ledger #${nextSnap.policyState.recoveryRequestedAt}. Wait until ledger #${
          nextSnap.policyState.recoveryRequestedAt +
          nextSnap.policyState.recoveryDelayLedgers
        } to complete recovery.`
      );
      onRecordTx({
        type: "Request Recovery",
        status: "SETTLED",
        hash,
        detail: `Timelock: ${nextSnap.policyState.recoveryDelayLedgers} ledgers`,
      });
      onStateUpdated(nextSnap);
    } catch (err) {
      const msg = err?.message || String(err);
      if (isAuthMismatchError(msg)) {
        setRecoverySecret("");
        setError(`${msg} The entered secret has been cleared.`);
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteRecovery() {
    setError("");
    setInfo("");
    setBusy(true);
    try {
      const { hash, snapshot: nextSnap } = await completeOnChainRecovery({
        contractId: wallet.contractId,
        recoverySecret,
        expectedRecoveryAddress: policyState.recoveryAddress,
      });
      // Immediately clear secret from component memory after recovery succeeds.
      setRecoverySecret("");
      setLastTx(hash);
      setInfo(
        `Recovery completed and verified via RPC: locked = ${nextSnap.policyState.locked}. Normal transfers are now restored.`
      );
      onRecordTx({
        type: "Complete Recovery",
        status: "SETTLED",
        hash,
        detail: "On-chain locked=false verified via RPC",
      });
      onStateUpdated(nextSnap);
    } catch (err) {
      const msg = err?.message || String(err);
      const isTimelock = msg.includes("#13") || msg.includes("Error(Contract, #13)");
      if (isAuthMismatchError(msg)) {
        setRecoverySecret("");
        setError(`${msg} The entered secret has been cleared.`);
      } else if (isTimelock) {
        setError(
          `Rejected on-chain: Timelock has not elapsed yet (${msg}). Your secret remains ready in memory for retry once the timelock elapses, or click Clear Secret.`
        );
      } else {
        setError(msg);
      }
      onRecordTx({
        type: "Complete Recovery Attempt",
        status: "REJECTED ON-CHAIN",
        detail: msg,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack">
      <div className="row-between">
        <div>
          <h2>Protected Timelocked Recovery</h2>
          <p className="subtitle">
            Authorized strictly by your separate Recovery account. Recovery
            cannot initiate transfers or alter account rules.
          </p>
        </div>
        <button className="btn btn-ghost" onClick={handleBack} disabled={busy}>
          Back to Dashboard
        </button>
      </div>

      <div className="kv-table">
        <div className="kv-key">On-Chain Status</div>
        <div id="recovery-lock-status" className="kv-val">
          {locked ? "LOCKED" : "UNLOCKED"}
        </div>
        <div className="kv-key">Recovery Address</div>
        <div className="kv-val">{policyState?.recoveryAddress ?? "—"}</div>
        <div className="kv-key">Configured Delay</div>
        <div className="kv-val">{delayLedgers} ledgers</div>
        <div className="kv-key">Current Testnet Ledger</div>
        <div id="recovery-live-ledger" className="kv-val">
          #{liveLedger}
        </div>
        {unlockLedger != null && (
          <>
            <div className="kv-key">Unlock Ledger</div>
            <div id="recovery-unlock-ledger" className="kv-val">
              #{unlockLedger} (
              {remainingLedgers > 0
                ? `${remainingLedgers} ledgers remaining (~${remainingLedgers * 5}s)`
                : "Timelock elapsed — ready to complete"}
              )
            </div>
          </>
        )}
      </div>

      <div className="divider" />

      {error && (
        <div id="recovery-error" className="notice notice-error">
          {error}
        </div>
      )}
      {info && (
        <div id="recovery-info" className="notice notice-success stack">
          <div>{info}</div>
          {lastTx && (
            <div className="mono">
              Tx:{" "}
              <a href={explorerTxUrl(lastTx)} target="_blank" rel="noreferrer">
                {lastTx}
              </a>
            </div>
          )}
        </div>
      )}

      {!locked ? (
        <div className="notice">
          This account is currently <strong>UNLOCKED</strong>. Recovery is only
          needed when duress lockdown is active.
        </div>
      ) : (
        <div className="stack">
          <div className="field">
            <label htmlFor="recovery-secret-input">
              Testnet Recovery Secret Key (S…) — held only in memory for signing,
              never stored
            </label>
            <input
              id="recovery-secret-input"
              type="password"
              autoComplete="off"
              className="input"
              placeholder="S..."
              value={recoverySecret}
              onChange={(e) => setRecoverySecret(e.target.value)}
              disabled={busy}
            />
          </div>

          <div className="row">
            {requestedAt == null ? (
              <button
                id="btn-request-recovery"
                className="btn btn-primary"
                onClick={handleRequestRecovery}
                disabled={busy || !recoverySecret.trim()}
              >
                {busy
                  ? "Submitting request_recovery…"
                  : "1. Request Recovery On-Chain"}
              </button>
            ) : (
              <button
                id="btn-complete-recovery"
                className="btn btn-primary"
                onClick={handleCompleteRecovery}
                disabled={busy || !recoverySecret.trim()}
              >
                {busy
                  ? "Submitting complete_recovery…"
                  : remainingLedgers > 0
                  ? `Complete Recovery (Early — ${remainingLedgers} ledgers left)`
                  : "2. Complete Recovery On-Chain"}
              </button>
            )}
            {recoverySecret && (
              <button
                id="btn-clear-recovery-secret"
                className="btn"
                onClick={handleClearSecret}
                disabled={busy}
              >
                Clear Secret
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
