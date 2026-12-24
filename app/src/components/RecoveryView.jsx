import React, { useEffect, useState } from "react";
import { explorerTxUrl } from "../config.js";
import {
  completeOnChainRecovery,
  getLatestTestnetLedger,
  requestOnChainRecovery,
} from "../lib/stellar.js";
import { ClockIcon, ExternalLinkIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";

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
      const isTimelock =
        msg.includes("#13") || msg.includes("Error(Contract, #13)");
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
    <div className="narrow-container stack-md">
      <div className="row-between">
        <div>
          <span className="eyebrow">Timelocked Recovery</span>
          <h1 className="section-title" style={{ marginTop: 4 }}>
            Restore Wallet Access
          </h1>
        </div>
        <button className="btn btn-ghost" onClick={handleBack} disabled={busy}>
          Back to Dashboard
        </button>
      </div>

      <p className="subtitle" style={{ marginTop: 0 }}>
        Recovery is authorized strictly by the separate Recovery account
        configured at wallet deployment. The recovery key cannot initiate token
        transfers or alter smart-account policy rules.
      </p>

      <div className="panel stack-md">
        <div className="row-between">
          <h2 className="panel-title">On-Chain Policy State</h2>
          <span
            id="recovery-lock-status"
            className={`tag ${locked ? "tag-restricted" : "tag-verified"}`}
          >
            <span className="tag-dot" />
            {locked ? "LOCKED" : "UNLOCKED"}
          </span>
        </div>

        <div className="kv-table">
          <div className="kv-key">Recovery Address</div>
          <div className="kv-val">
            {policyState?.recoveryAddress ?? (
              <Skeleton width="220px" height="14px" />
            )}
          </div>
          <div className="kv-key">Configured Delay</div>
          <div className="kv-val">{delayLedgers} ledgers</div>
          <div className="kv-key">Current Testnet Ledger</div>
          <div id="recovery-live-ledger" className="kv-val">
            {liveLedger > 0 ? (
              `#${liveLedger}`
            ) : (
              <Skeleton width="90px" height="14px" />
            )}
          </div>
          {unlockLedger != null && (
            <>
              <div className="kv-key">Unlock Ledger</div>
              <div id="recovery-unlock-ledger" className="kv-val">
                #{unlockLedger} (
                {remainingLedgers > 0
                  ? `${remainingLedgers} ledgers remaining (~${
                      remainingLedgers * 5
                    }s)`
                  : "Timelock elapsed: ready to complete"}
                )
              </div>
            </>
          )}
        </div>

        {unlockLedger != null && delayLedgers > 0 && (
          <div className="stack-xs" aria-label="On-chain timelock progress">
            <div className="row-between muted mono" style={{ fontSize: 11 }}>
              <span>TIMELOCK PROGRESS (LIVE LEDGERS)</span>
              <span>
                {Math.min(delayLedgers, Math.max(0, liveLedger - requestedAt))}{" "}
                / {delayLedgers} ledgers
              </span>
            </div>
            <div className="timelock-track">
              <div
                className="timelock-fill"
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(
                      0,
                      ((liveLedger - requestedAt) / delayLedgers) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="divider-tight" />

        {error && (
          <div id="recovery-error" className="notice notice-error" role="alert">
            {error}
          </div>
        )}
        {info && (
          <div
            id="recovery-info"
            className="notice notice-success stack-xs"
            aria-live="polite"
          >
            <div>{info}</div>
            {lastTx && (
              <div className="mono">
                Tx:{" "}
                <a
                  href={explorerTxUrl(lastTx)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {lastTx} <ExternalLinkIcon />
                </a>
              </div>
            )}
          </div>
        )}

        {!locked ? (
          <div className="notice">
            This account is currently <strong>UNLOCKED</strong>. Recovery is
            only required when duress lockdown is active on-chain.
          </div>
        ) : (
          <div className="stack-md">
            <div className="field">
              <label htmlFor="recovery-secret-input">
                Testnet Recovery Secret Key (S...) : held only in memory for
                signing, never persisted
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

            {busy && (
              <div className="notice notice-warn row" aria-live="polite">
                <Skeleton width="14px" height="14px" />
                <span>Submitting recovery transaction to Stellar Testnet...</span>
              </div>
            )}

            <div className="row">
              {requestedAt == null ? (
                <button
                  id="btn-request-recovery"
                  className="btn btn-primary"
                  onClick={handleRequestRecovery}
                  disabled={busy || !recoverySecret.trim()}
                >
                  <ClockIcon />
                  {busy
                    ? "Submitting request_recovery..."
                    : "1. Request Recovery On-Chain"}
                </button>
              ) : (
                <button
                  id="btn-complete-recovery"
                  className="btn btn-primary"
                  onClick={handleCompleteRecovery}
                  disabled={busy || !recoverySecret.trim()}
                >
                  <ClockIcon />
                  {busy
                    ? "Submitting complete_recovery..."
                    : remainingLedgers > 0
                    ? `Complete Recovery (Early: ${remainingLedgers} ledgers left)`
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
    </div>
  );
}
