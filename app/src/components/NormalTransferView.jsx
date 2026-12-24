import React, { useState } from "react";
import { explorerTxUrl, truncateMiddle } from "../config.js";
import {
  executeJudgeDemoNormalTransfer,
  executeNormalTransfer,
  isValidStellarAddress,
  xlmToStroops,
} from "../lib/stellar.js";
import { ExternalLinkIcon, KeyIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";

export function NormalTransferView({
  wallet,
  snapshot,
  onBack,
  onCompleted,
  onRecordTx,
}) {
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("5");
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [settledHash, setSettledHash] = useState("");

  function handleReview(e) {
    e.preventDefault();
    setError("");
    if (!isValidStellarAddress(recipient)) {
      setError("Enter a valid Stellar G-address or C-address.");
      return;
    }
    try {
      const stroops = xlmToStroops(amount);
      if (snapshot && stroops > snapshot.balanceStroops) {
        setError(
          `Insufficient balance. Available: ${snapshot.balanceXlm} XLM.`
        );
        return;
      }
    } catch (err) {
      setError(err.message);
      return;
    }
    setReviewing(true);
  }

  async function handleConfirmSign() {
    setError("");
    setBusy(true);
    try {
      const { hash } = wallet.isJudgeDemo
        ? await executeJudgeDemoNormalTransfer({
            contractId: wallet.contractId,
            normalKp: wallet.demoKeys.normalKp,
            recipient: recipient.trim(),
            amountXlm: amount.trim(),
          })
        : await executeNormalTransfer({
            contractId: wallet.contractId,
            normalCred: wallet.normalCred,
            recipient: recipient.trim(),
            amountXlm: amount.trim(),
          });
      setSettledHash(hash);
      onRecordTx({
        type: "Normal Transfer",
        status: "SETTLED",
        hash,
        detail: `${amount.trim()} XLM to ${truncateMiddle(recipient.trim(), 6, 5)}`,
      });
      await onCompleted();
    } catch (err) {
      const msg = err?.message || String(err);
      setError(msg);
      if (err?.onChainRejected) {
        onRecordTx({
          type: "Normal Transfer",
          status: "REJECTED ON-CHAIN",
          detail: msg,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow-container stack-md">
      <div className="row-between">
        <div>
          <span className="eyebrow">Normal Authorization</span>
          <h1 className="section-title" style={{ marginTop: 4 }}>
            Send XLM
          </h1>
        </div>
        <button className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back to Dashboard
        </button>
      </div>

      <p className="subtitle" style={{ marginTop: 0 }}>
        {wallet.isJudgeDemo ? (
          <>Signs with your Primary Judge Demo Credential (Ed25519).</>
        ) : (
          <>
            Authenticates explicitly with your Normal WebAuthn credential (
            <span className="mono">
              {truncateMiddle(wallet.normalCred.credentialId, 8, 6)}
            </span>
            ). Transfers are rejected on-chain if duress lockdown is active.
          </>
        )}
      </p>

      <div className="panel stack-md">
        {error && (
          <div id="transfer-error" className="notice notice-error" role="alert">
            {error}
          </div>
        )}

        {settledHash ? (
          <div id="transfer-success" className="stack-md">
            <div className="notice notice-success stack-xs">
              <div>
                <strong>Transfer confirmed on Stellar Testnet.</strong>
              </div>
              <div className="mono">
                Tx Hash:{" "}
                <a
                  href={explorerTxUrl(settledHash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {settledHash} <ExternalLinkIcon />
                </a>
              </div>
            </div>
            <div className="row">
              <button className="btn btn-primary" onClick={onBack}>
                Return to Dashboard
              </button>
            </div>
          </div>
        ) : !reviewing ? (
          <form className="stack-md" onSubmit={handleReview}>
            <div className="field">
              <label htmlFor="transfer-recipient">
                Recipient Address (G... or C...)
              </label>
              <input
                id="transfer-recipient"
                className="input"
                placeholder="G..."
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                disabled={busy}
              />
            </div>

            <div className="field">
              <label htmlFor="transfer-amount">
                Amount (XLM) | Available:{" "}
                {snapshot ? (
                  `${snapshot.balanceXlm} XLM`
                ) : (
                  <Skeleton width="64px" height="12px" />
                )}
              </label>
              <input
                id="transfer-amount"
                className="input"
                placeholder="5"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={busy}
              />
            </div>

            <div className="row">
              <button
                id="btn-review-transfer"
                type="submit"
                className="btn btn-primary"
                disabled={busy}
              >
                Review Transfer
              </button>
            </div>
          </form>
        ) : (
          <div className="stack-md">
            <div className="panel-subtle stack-sm">
              <h2 className="panel-title">Transaction Summary</h2>
              <div className="kv-table">
                <div className="kv-key">From</div>
                <div className="kv-val">{wallet.contractId}</div>
                <div className="kv-key">To</div>
                <div className="kv-val">{recipient.trim()}</div>
                <div className="kv-key">Amount</div>
                <div className="kv-val">{amount.trim()} XLM (Testnet)</div>
                <div className="kv-key">Credential</div>
                <div className="kv-val">
                  {wallet.isJudgeDemo
                    ? "Judge Demo Primary Key (Ed25519)"
                    : `Normal Passkey (${truncateMiddle(
                        wallet.normalCred.credentialId,
                        8,
                        6
                      )})`}
                </div>
              </div>
            </div>

            {busy && (
              <div className="stack-sm" aria-live="polite">
                <div className="lifecycle-steps">
                  <div className="lifecycle-step is-done">01 Prepared</div>
                  <div className="lifecycle-step is-active">02 Authorizing</div>
                  <div className="lifecycle-step is-active">03 Submitting</div>
                  <div className="lifecycle-step">04 Settled</div>
                </div>
                <div className="notice notice-warn row">
                  <Skeleton width="14px" height="14px" />
                  <span>
                    Awaiting signature and Stellar Testnet settlement confirmation...
                  </span>
                </div>
              </div>
            )}

            <div className="row">
              <button
                id="btn-confirm-transfer"
                className="btn btn-primary"
                onClick={handleConfirmSign}
                disabled={busy}
              >
                <KeyIcon />
                {busy
                  ? "Signing and Settling..."
                  : wallet.isJudgeDemo
                  ? "Sign with Primary Key and Send"
                  : "Authenticate with Normal Passkey and Send"}
              </button>
              <button
                className="btn"
                onClick={() => setReviewing(false)}
                disabled={busy}
              >
                Edit
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
