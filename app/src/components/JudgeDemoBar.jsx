import React, { useState } from "react";
import { explorerContractUrl, explorerTxUrl, truncateMiddle } from "../config.js";

export function JudgeDemoBar({
  wallet,
  snapshot,
  securityLog,
  demoBusy,
  demoStatus,
  onUnlockReal,
  onTriggerDuress,
  onTestLockedTransfer,
  onOpenRecovery,
  onResetDemo,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState(null);

  const locked = snapshot?.policyState?.locked ?? false;

  async function handleProbeLocked() {
    setProbeBusy(true);
    setProbeResult(null);
    try {
      const res = await onTestLockedTransfer();
      setProbeResult(res);
    } finally {
      setProbeBusy(false);
    }
  }

  return (
    <>
      {drawerOpen && (
        <div id="security-inspector-drawer" className="inspector-drawer">
          <div className="inspector-header">
            <div>
              <h3>Silent Security Log &amp; On-Chain Inspector (Judge Only)</h3>
              <p className="muted" style={{ margin: "2px 0 0" }}>
                Main wallet UI remains Zero-Giveaway. All verifiable Testnet
                proofs appear strictly inside this discreet inspector.
              </p>
            </div>
            <button
              id="btn-close-inspector"
              className="btn btn-ghost"
              onClick={() => setDrawerOpen(false)}
            >
              Close
            </button>
          </div>

          <div className="divider" />

          {/* Authoritative On-Chain Policy State */}
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <div className="notice stack">
              <div className="row-between">
                <strong>On-Chain DuressPolicy State</strong>
                <span
                  id="inspector-lock-pill"
                  className={`pill ${locked ? "pill-locked" : "pill-unlocked"}`}
                >
                  <span className="pill-dot" />
                  {locked ? "LOCKED ON-CHAIN" : "UNLOCKED"}
                </span>
              </div>
              {snapshot ? (
                <div className="kv-table">
                  <div className="kv-key">Smart Account</div>
                  <div className="kv-val">
                    <a
                      href={explorerContractUrl(snapshot.contractId)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {truncateMiddle(snapshot.contractId, 8, 6)}
                    </a>
                  </div>
                  <div className="kv-key">Locked At Ledger</div>
                  <div className="kv-val">
                    {locked ? `#${snapshot.policyState.lockedAtLedger}` : "—"}
                  </div>
                  <div className="kv-key">Timelock Delay</div>
                  <div className="kv-val">
                    {snapshot.policyState.recoveryDelayLedgers} ledgers
                  </div>
                </div>
              ) : (
                <div className="muted">No active wallet connected.</div>
              )}

              {wallet && locked && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button
                    id="btn-inspector-probe-locked"
                    className="btn btn-danger"
                    onClick={handleProbeLocked}
                    disabled={probeBusy}
                  >
                    {probeBusy
                      ? "Verifying on-chain rejection…"
                      : "Test Normal Transfer (Confirm Rejection)"}
                  </button>
                  <button
                    id="btn-inspector-open-recovery"
                    className="btn btn-primary"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenRecovery();
                    }}
                  >
                    Open Recovery
                  </button>
                </div>
              )}

              {probeResult && (
                <div
                  id="inspector-probe-result"
                  className={`notice ${
                    probeResult.ok ? "notice-success" : "notice-error"
                  }`}
                >
                  <strong>
                    {probeResult.ok
                      ? "On-chain rejection confirmed:"
                      : "Unexpected:"}
                  </strong>{" "}
                  <span className="mono">{probeResult.msg}</span>
                </div>
              )}
            </div>

            <div className="notice stack">
              <strong>Dual Stellar 2026 Primitive Proofs</strong>
              <div className="muted">
                Every duress trigger produces two independently verifiable
                Stellar Testnet transactions:
              </div>
              <ol className="muted" style={{ margin: 0, paddingLeft: 18 }}>
                <li>
                  <strong>On-Chain Vault Freeze Tx:</strong> OpenZeppelin v0.8.0
                  Smart Account + <code>DuressPolicy::enforce()</code> setting{" "}
                  <code>locked = true</code>.
                </li>
                <li>
                  <strong>MPP 402 Emergency Dispatch Tx:</strong>{" "}
                  <code>@stellar/mpp</code> Charge Mode settling{" "}
                  <code>0.05 XLM</code> via HTTP <code>402 Payment Required</code>{" "}
                  with zero external facilitator.
                </li>
              </ol>
            </div>
          </div>

          {/* Silent Security Log Entries */}
          <h3 style={{ marginBottom: 10 }}>
            Silent Security Log ({securityLog.length})
          </h3>
          {securityLog.length === 0 ? (
            <div className="notice muted">
              No silent duress dispatches recorded yet. Trigger Duress
              (Credential B) to capture both the On-Chain Vault Freeze Tx and
              the MPP 402 Emergency Dispatch Payment Tx.
            </div>
          ) : (
            <div className="stack">
              {securityLog.map((item, i) => (
                <div key={`${item.id || i}`} className="step-item stack">
                  <div className="row-between">
                    <span className="step-num">
                      {item.id || `EVENT-${i + 1}`} · {item.timestamp}
                    </span>
                    <span className="pill pill-locked">DURESS DISPATCHED</span>
                  </div>

                  <div className="kv-table">
                    <div className="kv-key">1) On-Chain Vault Freeze Tx</div>
                    <div className="kv-val">
                      {item.vaultFreezeTx ? (
                        <a
                          href={explorerTxUrl(item.vaultFreezeTx)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {item.vaultFreezeTx}
                        </a>
                      ) : (
                        "—"
                      )}
                    </div>

                    <div className="kv-key">
                      2) MPP 402 Dispatch Payment Tx (0.05 XLM)
                    </div>
                    <div className="kv-val">
                      {item.mppPaymentTx ? (
                        <a
                          href={explorerTxUrl(item.mppPaymentTx)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {item.mppPaymentTx}
                        </a>
                      ) : (
                        <span className="muted">
                          {item.mppError || "Pending / MPP server offline"}
                        </span>
                      )}
                    </div>

                    {item.paymentReceipt && (
                      <>
                        <div className="kv-key">HTTP 402 Payment-Receipt</div>
                        <div className="kv-val">
                          <code>{JSON.stringify(item.paymentReceipt)}</code>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div id="judge-demo-bar" className="judge-bar">
        <div className="judge-bar-inner">
          <span className="judge-label">
            Judge Demo Bar {demoStatus ? `· ${demoStatus}` : ""}
          </span>
          <div className="row">
            <button
              id="btn-judge-unlock-real"
              className="btn btn-sm"
              onClick={onUnlockReal}
              disabled={demoBusy}
            >
              Unlock Real
            </button>
            <button
              id="btn-judge-unlock-duress"
              className="btn btn-sm"
              onClick={onTriggerDuress}
              disabled={demoBusy || !wallet}
            >
              Unlock Duress
            </button>
            <button
              id="btn-judge-inspector"
              className="btn btn-sm btn-primary"
              onClick={() => setDrawerOpen((v) => !v)}
            >
              Inspect Silent Security Log ({securityLog.length})
            </button>
            <button
              id="btn-judge-reset"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setProbeResult(null);
                setDrawerOpen(false);
                onResetDemo();
              }}
              disabled={demoBusy}
            >
              Reset Demo
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
