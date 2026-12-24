import React, { useEffect, useRef, useState } from "react";
import {
  CONFIG,
  explorerContractUrl,
  explorerTxUrl,
  truncateMiddle,
} from "../config.js";
import { ExternalLinkIcon, RefreshIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";

function formatBalanceParts(balanceStr) {
  const raw = String(balanceStr || "0");
  const [whole, frac] = raw.split(".");
  return {
    whole: whole || "0",
    frac: frac ? `.${frac}` : ".00",
  };
}

/**
 * Zero-Giveaway Wallet Dashboard:
 * Never displays a "Duress Mode Active" or "LOCKED" alert inside the main wallet UI.
 * Displays live Stellar Testnet RPC balance, account metadata, and session activity
 * with calm skeleton loaders while RPC data is fetching.
 * Verifiable lockdown and MPP 402 proofs live inside the discreet Judge Demo Bar inspector.
 */
export function DashboardScreen({
  wallet,
  snapshot,
  txHistory,
  loading,
  onRefresh,
  onOpenTransfer,
  onOpenDuress,
  onOpenRecovery,
  onDisconnect,
}) {
  const [copied, setCopied] = useState(false);
  const [balanceFlash, setBalanceFlash] = useState(false);
  const prevBalanceRef = useRef(snapshot?.balanceXlm);

  useEffect(() => {
    if (
      snapshot?.balanceXlm != null &&
      prevBalanceRef.current != null &&
      snapshot.balanceXlm !== prevBalanceRef.current
    ) {
      setBalanceFlash(true);
      const t = setTimeout(() => setBalanceFlash(false), 900);
      prevBalanceRef.current = snapshot.balanceXlm;
      return () => clearTimeout(t);
    }
    prevBalanceRef.current = snapshot?.balanceXlm;
  }, [snapshot?.balanceXlm]);

  async function handleCopyAddress() {
    try {
      await navigator.clipboard.writeText(wallet.contractId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  const { whole, frac } = formatBalanceParts(snapshot?.balanceXlm);

  return (
    <div className="dashboard-grid enter-1">
      {/* Primary Left Column: Balance Ledger & Recent Activity */}
      <div className="stack-lg">
        <section className="balance-block" aria-label="Account balance">
          <div className="row-between">
            <span className="panel-title">Available Balance (Testnet RPC)</span>
            <div className="row">
              <button
                id="btn-refresh-state"
                className="btn btn-sm"
                onClick={onRefresh}
                disabled={loading}
              >
                <RefreshIcon size={13} />
                {loading ? "Syncing..." : "Refresh"}
              </button>
              <button className="btn btn-sm btn-ghost" onClick={onDisconnect}>
                Disconnect
              </button>
            </div>
          </div>

          <div
            id="wallet-balance"
            className={`balance-figure ${balanceFlash ? "balance-updated" : ""}`}
          >
            {loading && !snapshot ? (
              <Skeleton width={200} height={44} />
            ) : (
              <>
                {whole}
                <span className="balance-decimal">{frac}</span>
                <span className="balance-unit">XLM</span>
              </>
            )}
          </div>

          <div className="row" style={{ marginBottom: 20 }}>
            <a
              className="mono row"
              style={{ gap: 5, fontSize: 12 }}
              href={explorerContractUrl(wallet.contractId)}
              target="_blank"
              rel="noreferrer"
            >
              {wallet.contractId}
              <ExternalLinkIcon size={12} />
            </a>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={handleCopyAddress}
              style={{ minHeight: 26, padding: "0 8px", fontSize: 11 }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          <div className="row">
            <button
              id="btn-open-transfer"
              className="btn btn-primary"
              onClick={onOpenTransfer}
              disabled={!snapshot}
            >
              Send XLM
            </button>

            {!wallet.isJudgeDemo && (
              <button
                id="btn-open-duress"
                className="btn"
                onClick={onOpenDuress}
                disabled={!snapshot}
              >
                Secondary Credential
              </button>
            )}

            <button
              id="btn-open-recovery"
              className="btn"
              onClick={onOpenRecovery}
              disabled={!snapshot}
            >
              Recovery
            </button>
          </div>
        </section>

        {/* Activity Ledger */}
        <section aria-label="Recent Testnet activity">
          <div className="row-between" style={{ marginBottom: 14 }}>
            <h2 className="panel-title">Recent Testnet Activity</h2>
            <span className="muted mono" style={{ fontSize: 12 }}>
              {txHistory.length} recorded
            </span>
          </div>

          {txHistory.length === 0 ? (
            <div className="panel-subtle muted">
              No transactions recorded yet in this browser session.
            </div>
          ) : (
            <div className="ledger-list">
              {txHistory.map((tx, idx) => (
                <div
                  key={`${tx.hash || tx.timestamp}-${idx}`}
                  className="ledger-row"
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{tx.type}</div>
                    <div className="muted">{tx.detail}</div>
                  </div>
                  <div className="row">
                    <span
                      className={`tag ${
                        tx.status === "SETTLED"
                          ? "tag-verified"
                          : "tag-restricted"
                      }`}
                    >
                      {tx.status}
                    </span>
                    {tx.hash && (
                      <a
                        className="mono row"
                        style={{ gap: 4, fontSize: 12 }}
                        href={explorerTxUrl(tx.hash)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {truncateMiddle(tx.hash, 6, 5)}
                        <ExternalLinkIcon size={11} />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Column: Structured Account & Signer Specification */}
      <aside className="stack-md" aria-label="Account configuration">
        <div className="panel stack-sm">
          <h2 className="panel-title">Contract Configuration</h2>
          <div className="divider-tight" />
          <div className="kv-table">
            <div className="kv-key">Network</div>
            <div className="kv-val">Stellar Testnet</div>
            <div className="kv-key">Account Standard</div>
            <div className="kv-val">OpenZeppelin v0.8.0</div>
            <div className="kv-key">Latest Ledger</div>
            <div className="kv-val">
              {loading && !snapshot ? (
                <Skeleton width={90} height={14} />
              ) : snapshot?.latestLedger ? (
                `#${snapshot.latestLedger}`
              ) : (
                "Pending"
              )}
            </div>
            <div className="kv-key">Policy Contract</div>
            <div className="kv-val">
              <a
                className="row"
                style={{ gap: 4 }}
                href={explorerContractUrl(CONFIG.duressPolicyAddress)}
                target="_blank"
                rel="noreferrer"
              >
                {truncateMiddle(CONFIG.duressPolicyAddress, 8, 6)}
                <ExternalLinkIcon size={11} />
              </a>
            </div>
          </div>
        </div>

        <div className="panel stack-sm">
          <h2 className="panel-title">Registered Credentials</h2>
          <div className="divider-tight" />
          <div className="kv-table">
            <div className="kv-key">Primary Signer</div>
            <div className="kv-val">
              {wallet.isJudgeDemo
                ? "Ed25519 Judge Demo (Normal)"
                : truncateMiddle(wallet.normalCred.credentialId, 10, 6)}
            </div>
            <div className="kv-key">Secondary Signer</div>
            <div className="kv-val">
              {wallet.isJudgeDemo
                ? "Ed25519 Judge Demo (Duress)"
                : truncateMiddle(wallet.duressCred.credentialId, 10, 6)}
            </div>
            <div className="kv-key">Recovery Address</div>
            <div className="kv-val">
              {truncateMiddle(
                snapshot?.policyState?.recoveryAddress || wallet.recoveryAddress,
                8,
                6
              )}
            </div>
            <div className="kv-key">Recovery Delay</div>
            <div className="kv-val">
              {snapshot?.policyState?.recoveryDelayLedgers ??
                CONFIG.defaultRecoveryDelayLedgers}{" "}
              ledgers
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
