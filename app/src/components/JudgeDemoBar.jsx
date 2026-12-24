import React, { useEffect, useState } from "react";
import { explorerContractUrl, explorerTxUrl, truncateMiddle } from "../config.js";
import { ExternalLinkIcon, LockIcon } from "./Icons.jsx";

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

  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        setDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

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
        <div
          id="security-inspector-drawer"
          className="inspector-drawer stack-md"
          role="dialog"
          aria-label="Silent Security Log and On-Chain Inspector"
        >
          <div className="row-between">
            <div>
              <span className="eyebrow">Judge Verification Drawer</span>
              <h2 className="section-title" style={{ fontSize: 21, marginTop: 2 }}>
                Silent Security Log and On-Chain Inspector
              </h2>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                The main wallet interface maintains a neutral appearance.
                Authoritative on-chain lock state and verifiable Testnet proofs
                are surfaced only inside this inspector.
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

          <div className="divider-tight" />

          <div className="inspector-grid">
            <div className="panel-subtle stack-sm">
              <div className="row-between">
                <h3 className="panel-title">On-Chain DuressPolicy State</h3>
                <span
                  id="inspector-lock-pill"
                  className={`tag ${locked ? "tag-restricted" : "tag-verified"}`}
                >
                  <span className="tag-dot" />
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
                      {truncateMiddle(snapshot.contractId, 8, 6)}{" "}
                      <ExternalLinkIcon />
                    </a>
                  </div>
                  <div className="kv-key">Locked At Ledger</div>
                  <div className="kv-val">
                    {locked ? `#${snapshot.policyState.lockedAtLedger}` : "None"}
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
                <div className="stack-xs" style={{ marginTop: 4 }}>
                  <div className="muted">
                    Protected outgoing transfers and account mutations are
                    rejected by Soroban while locked.
                  </div>
                  <div className="row">
                    <button
                      id="btn-inspector-probe-locked"
                      className="btn btn-sm btn-restricted"
                      onClick={handleProbeLocked}
                      disabled={probeBusy}
                    >
                      <LockIcon />
                      {probeBusy
                        ? "Verifying on-chain rejection..."
                        : "Test Normal Transfer (Confirm Rejection)"}
                    </button>
                    <button
                      id="btn-inspector-open-recovery"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setDrawerOpen(false);
                        onOpenRecovery();
                      }}
                    >
                      Open Recovery
                    </button>
                  </div>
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

            <div className="panel-subtle stack-sm">
              <h3 className="panel-title">Dual Stellar Testnet Proofs</h3>
              <div className="muted">
                Every duress trigger produces two independently verifiable
                Stellar Testnet transactions:
              </div>
              <ol className="muted" style={{ margin: 0, paddingLeft: 18 }}>
                <li style={{ marginBottom: 6 }}>
                  <strong>On-Chain Vault Freeze Tx:</strong> OpenZeppelin v0.8.0
                  Smart Account +{" "}
                  <span className="mono">DuressPolicy::enforce()</span> writing{" "}
                  <span className="mono">locked = true</span>.
                </li>
                <li>
                  <strong>MPP 402 Emergency Dispatch Tx:</strong>{" "}
                  <span className="mono">@stellar/mpp</span> Charge Mode settling{" "}
                  <span className="mono">0.05 XLM</span> via HTTP{" "}
                  <span className="mono">402 Payment Required</span> with zero
                  external facilitator.
                </li>
              </ol>
            </div>
          </div>

          <div className="stack-sm">
            <h3 className="panel-title">
              Silent Security Log ({securityLog.length})
            </h3>
            {securityLog.length === 0 ? (
              <div className="notice muted">
                No silent duress dispatches recorded yet. Trigger Duress
                (Credential B) to capture both the On-Chain Vault Freeze Tx and
                the MPP 402 Emergency Dispatch Payment Tx.
              </div>
            ) : (
              <div className="stack-sm">
                {securityLog.map((item, i) => (
                  <div
                    key={`${item.id || i}`}
                    className="panel-subtle stack-sm"
                  >
                    <div className="row-between">
                      <span className="mono" style={{ color: "var(--text-secondary)" }}>
                        {item.id || `EVENT-${i + 1}`} | {item.timestamp}
                      </span>
                      <span className="tag tag-restricted">
                        <span className="tag-dot" />
                        Duress Dispatched
                      </span>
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
                            {item.vaultFreezeTx} <ExternalLinkIcon />
                          </a>
                        ) : (
                          "Pending"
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
                            {item.mppPaymentTx} <ExternalLinkIcon />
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
                            <span className="mono">
                              {JSON.stringify(item.paymentReceipt)}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div id="judge-demo-bar" className="judge-bar">
        <div className="judge-bar-inner">
          <span className="judge-label">
            Judge Demo Bar {demoStatus ? `| ${demoStatus}` : ""}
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
