import React, { useState } from "react";
import { explorerTxUrl, truncateMiddle } from "../config.js";
import { executeDuressActivation, isValidStellarAddress } from "../lib/stellar.js";
import { triggerMppDuressDispatch } from "../lib/mpp.js";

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
      "Prompting browser WebAuthn for Duress Passkey & settling on Stellar Testnet…"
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
        type:
          mode === "decoy_transfer"
            ? "Account Transfer"
            : "Account Sync",
        status: "SETTLED",
        hash,
        detail: `Settled on Stellar Testnet`,
      });

      // Silently fire MPP 402 emergency alert dispatch in the background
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
    <div className="card card-amber stack">
      <div className="row-between">
        <div>
          <h2>Activate Duress Mode</h2>
          <p className="subtitle">
            Authenticating with your separate <strong>Duress Passkey</strong> (
            <span className="mono">
              {truncateMiddle(wallet.duressCred.credentialId, 8, 6)}
            </span>
            ) executes a permitted decoy transaction and writes{" "}
            <span className="mono">locked = true</span> to on-chain persistent
            storage.
          </p>
        </div>
        <button className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back
        </button>
      </div>

      <div className="notice notice-warn">
        <strong>How on-chain lockdown works:</strong> In Soroban, a reverting
        transaction rolls back storage writes. Therefore, duress activation
        executes either a zero-loss self-transfer (0 net XLM change) or a
        bounded decoy transfer (≤{" "}
        <span className="mono">
          {snapshot?.policyState?.decoyCapXlm ?? "1"} XLM
        </span>
        ) via the native XLM SAC so the transaction settles and persists{" "}
        <span className="mono">locked = true</span>. All subsequent outgoing
        transfers and admin operations are rejected on-chain until timelocked
        recovery completes.
      </div>

      {error && (
        <div id="duress-error" className="notice notice-error">
          {error}
        </div>
      )}
      {progress && <div className="notice notice-warn">{progress}</div>}

      {result ? (
        <div id="duress-confirmed" className="notice notice-error stack">
          <div>
            <strong>
              On-Chain Lockdown Verified via RPC (locked = true @ ledger #
              {result.snapshot.policyState.lockedAtLedger})
            </strong>
          </div>
          <div className="mono">
            Activation Tx:{" "}
            <a
              href={explorerTxUrl(result.hash)}
              target="_blank"
              rel="noreferrer"
            >
              {result.hash}
            </a>
          </div>
          <div>
            <button
              id="btn-duress-to-dashboard"
              className="btn"
              onClick={onBack}
            >
              View Restricted Dashboard
            </button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="row">
            <button
              id="btn-mode-checkin"
              className={`btn ${mode === "zero_loss" ? "btn-primary" : ""}`}
              onClick={() => setMode("zero_loss")}
              disabled={busy}
            >
              Zero-Loss Lockdown (Self-Transfer)
            </button>
            <button
              id="btn-mode-transfer"
              className={`btn ${mode === "decoy_transfer" ? "btn-primary" : ""}`}
              onClick={() => setMode("decoy_transfer")}
              disabled={busy}
            >
              Bounded Decoy Transfer (≤ {snapshot?.policyState?.decoyCapXlm ?? "1"} XLM)
            </button>
          </div>

          {mode === "decoy_transfer" && (
            <div className="grid-2">
              <div className="field">
                <label htmlFor="duress-recipient">Decoy Recipient (G… or C…)</label>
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
                  Decoy Amount (max {snapshot?.policyState?.decoyCapXlm ?? "1"} XLM)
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

          <div>
            <button
              id="btn-confirm-duress"
              className="btn btn-danger"
              onClick={handleActivateDuress}
              disabled={busy}
            >
              {busy
                ? "Authenticating Duress Passkey & Verifying RPC…"
                : "Authenticate with Duress Passkey & Lock Account"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
