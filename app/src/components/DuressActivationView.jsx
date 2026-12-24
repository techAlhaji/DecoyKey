import React, { useState } from "react";
import { explorerTxUrl, truncateMiddle } from "../config.js";
import { executeDuressActivation, isValidStellarAddress } from "../lib/stellar.js";
import { triggerMppDuressDispatch } from "../lib/mpp.js";
import { ExternalLinkIcon, LockIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";

export function DuressActivationView({
  wallet,
  snapshot,
  onBack,
  onLocked,
  onRecordTx,
}) {
  const [mode, setMode] = useState("zero_loss");
  const [recipient, setRecipient] = useState("");
  const [decoyAmount, setDecoyAmount] = useState(
    snapshot?.policyState?.decoyCapXlm || "1"
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function handleActivateDuress() {
    setError("");
    if (mode === "decoy_transfer" && !isValidStellarAddress(recipient)) {
      setError("Enter a valid Stellar recipient for the decoy transfer.");
      return;
    }

    setBusy(true);
    setProgress(
      "Prompting browser WebAuthn for Duress Passkey and settling on Stellar Testnet..."
    );
    try {
      const { hash, snapshot: newSnap } = await executeDuressActivation({
        contractId: wallet.contractId,
        duressCred: wallet.duressCred,
        mode,
        recipient: recipient.trim(),
        decoyAmountXlm: decoyAmount.trim(),
      });

      onRecordTx({
        type: mode === "decoy_transfer" ? "Account Transfer" : "Account Sync",
        status: "SETTLED",
        hash,
        detail: "Settled on Stellar Testnet",
      });

      const mppRes = await triggerMppDuressDispatch({
        smartAccountId: wallet.contractId,
        vaultFreezeTx: hash,
        lockedAtLedger: newSnap.policyState.lockedAtLedger,
        mode: "webauthn-duress",
      });

      const logEntry = mppRes.ok
        ? mppRes.entry
        : {
            id: `DK-LOCAL-${Date.now()}`,
            timestamp: new Date().toISOString(),
            smartAccountId: wallet.contractId,
            vaultFreezeTx: hash,
            lockedAtLedger: newSnap.policyState.lockedAtLedger,
            mppPaymentTx: null,
            mppError: mppRes.error,
          };

      setResult({ hash, snapshot: newSnap });
      onLocked(newSnap, logEntry);
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <div className="narrow-container stack-md">
      <div className="row-between">
        <div>
          <span className="eyebrow">Duress Authorization</span>
          <h1 className="section-title" style={{ marginTop: 4 }}>
            Activate On-Chain Restriction
          </h1>
        </div>
        <button className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back to Dashboard
        </button>
      </div>

      <p className="subtitle" style={{ marginTop: 0 }}>
        Authenticating with your separately registered{" "}
        <strong>Duress Passkey</strong> (
        <span className="mono">
          {truncateMiddle(wallet.duressCred.credentialId, 8, 6)}
        </span>
        ) submits a valid transaction so Soroban persists{" "}
        <span className="mono">locked = true</span> inside{" "}
        <span className="mono">DuressPolicy</span>.
      </p>

      <div className="panel stack-md">
        <div className="notice">
          <strong>Settlement mechanics and fees:</strong> In Soroban, a reverting
          transaction rolls back storage mutations. Duress activation therefore
          settles either a 1-stroop native XLM SAC self-transfer (zero principal
          loss; standard Stellar network fees still apply) or a bounded decoy
          transfer up to{" "}
          <span className="mono">
            {snapshot?.policyState?.decoyCapXlm ?? "1"} XLM
          </span>
          . All subsequent protected outgoing transfers and account mutations
          are rejected on-chain until timelocked recovery completes.
        </div>

        {error && (
          <div id="duress-error" className="notice notice-error" role="alert">
            {error}
          </div>
        )}

        {progress && (
          <div className="stack-sm" aria-live="polite">
            <div className="lifecycle-steps">
              <div className="lifecycle-step is-done">01 Prepared</div>
              <div className="lifecycle-step is-active">02 Duress Auth</div>
              <div className="lifecycle-step is-active">03 Settling Tx</div>
              <div className="lifecycle-step">04 RPC Verified</div>
            </div>
            <div className="notice notice-warn row">
              <Skeleton width="14px" height="14px" />
              <span>{progress}</span>
            </div>
          </div>
        )}

        {result ? (
          <div id="duress-confirmed" className="stack-md">
            <div className="notice notice-warn stack-xs">
              <div className="row-between">
                <strong>On-Chain Restriction Verified via RPC</strong>
                <span className="tag tag-restricted">
                  <span className="tag-dot" />
                  Locked @ #{result.snapshot.policyState.lockedAtLedger}
                </span>
              </div>
              <div className="mono">
                Activation Tx:{" "}
                <a
                  href={explorerTxUrl(result.hash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {result.hash} <ExternalLinkIcon />
                </a>
              </div>
              <div className="muted">
                The main dashboard maintains a neutral appearance. Inspect
                on-chain lockdown proofs and initiate recovery via the security
                inspector or recovery screen.
              </div>
            </div>
            <div className="row">
              <button
                id="btn-duress-to-dashboard"
                className="btn btn-primary"
                onClick={onBack}
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-md">
            <div className="stack-xs">
              <span className="panel-title">Activation Mode</span>
              <div className="row" style={{ marginTop: 4 }}>
                <button
                  id="btn-mode-checkin"
                  type="button"
                  className={`btn ${mode === "zero_loss" ? "btn-primary" : ""}`}
                  onClick={() => setMode("zero_loss")}
                  disabled={busy}
                >
                  Zero-Principal-Loss Self-Transfer
                </button>
                <button
                  id="btn-mode-transfer"
                  type="button"
                  className={`btn ${
                    mode === "decoy_transfer" ? "btn-primary" : ""
                  }`}
                  onClick={() => setMode("decoy_transfer")}
                  disabled={busy}
                >
                  Bounded Decoy Transfer (max{" "}
                  {snapshot?.policyState?.decoyCapXlm ?? "1"} XLM)
                </button>
              </div>
            </div>

            {mode === "decoy_transfer" && (
              <div className="inspector-grid">
                <div className="field">
                  <label htmlFor="duress-recipient">
                    Decoy Recipient (G... or C...)
                  </label>
                  <input
                    id="duress-recipient"
                    className="input"
                    placeholder="G..."
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="field">
                  <label htmlFor="duress-amount">
                    Decoy Amount (max{" "}
                    {snapshot?.policyState?.decoyCapXlm ?? "1"} XLM)
                  </label>
                  <input
                    id="duress-amount"
                    className="input"
                    value={decoyAmount}
                    onChange={(e) => setDecoyAmount(e.target.value)}
                    disabled={busy}
                  />
                </div>
              </div>
            )}

            <div className="divider-tight" />

            <div className="row">
              <button
                id="btn-confirm-duress"
                className="btn btn-restricted"
                onClick={handleActivateDuress}
                disabled={busy}
              >
                <LockIcon />
                {busy
                  ? "Authenticating Duress Passkey and Verifying RPC..."
                  : "Authenticate with Duress Passkey and Lock Account"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
