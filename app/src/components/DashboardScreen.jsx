import React from "react";
import {
  CONFIG,
  explorerContractUrl,
  explorerTxUrl,
  truncateMiddle,
} from "../config.js";

/**
 * Zero-Giveaway Wallet Dashboard:
 * Never displays a "Duress Mode Active" or "LOCKED" alert inside the main wallet UI.
 * When locked on-chain, the wallet continues to render a clean, ordinary balance/activity view
 * while Soroban's DuressPolicy rejects outgoing transfers on-chain.
 * Verifiable lockdown and MPP 402 proofs live exclusively inside the discreet Judge Demo Bar inspector.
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
  return (
    <div className="stack">
      {/* Primary Balance & Actions Card (Zero-Giveaway) */}
      <div className="card">
        <div className="row-between">
          <div>
            <div className="muted">Stellar Testnet Balance (Live RPC)</div>
            <div id="wallet-balance" className="balance-value">
              {snapshot ? snapshot.balanceXlm : "—"}
              <span className="balance-unit">XLM</span>
            </div>
            <div className="row" style={{ marginTop: 4 }}>
              <a
                className="mono"
                href={explorerContractUrl(wallet.contractId)}
                target="_blank"
                rel="noreferrer"
              >
                {wallet.contractId}
              </a>
            </div>
          </div>

          <div className="row">
            <button
              id="btn-refresh-state"
              className="btn"
              onClick={onRefresh}
              disabled={loading}
            >
              {loading ? "Syncing RPC…" : "Refresh RPC"}
            </button>
            <button className="btn btn-ghost" onClick={onDisconnect}>
              Disconnect
            </button>
          </div>
        </div>

        <div className="divider" />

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
            Account Settings
          </button>
        </div>
      </div>

      {/* Account Summary Cards (Zero-Giveaway) */}
      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Account Details</h3>
          <div className="kv-table">
            <div className="kv-key">Network</div>
            <div className="kv-val">Stellar Testnet</div>
            <div className="kv-key">Latest Ledger</div>
            <div className="kv-val">{snapshot?.latestLedger ?? "—"}</div>
            <div className="kv-key">Policy Module</div>
            <div className="kv-val">
              <a
                href={explorerContractUrl(CONFIG.duressPolicyAddress)}
                target="_blank"
                rel="noreferrer"
              >
                {truncateMiddle(CONFIG.duressPolicyAddress, 8, 6)}
              </a>
            </div>
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Signer Configuration</h3>
          <div className="kv-table">
            <div className="kv-key">Primary Signer</div>
            <div className="kv-val">
              {wallet.isJudgeDemo
                ? "Ed25519 Judge Demo Key (Normal)"
                : truncateMiddle(wallet.normalCred.credentialId, 10, 6)}
            </div>
            <div className="kv-key">Secondary Signer</div>
            <div className="kv-val">
              {wallet.isJudgeDemo
                ? "Ed25519 Judge Demo Key (Duress)"
                : truncateMiddle(wallet.duressCred.credentialId, 10, 6)}
            </div>
            <div className="kv-key">Recovery Addr</div>
            <div className="kv-val">
              {truncateMiddle(
                snapshot?.policyState?.recoveryAddress || wallet.recoveryAddress,
                8,
                6
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3>Recent Testnet Activity</h3>
          <span className="muted">{txHistory.length} recorded</span>
        </div>
        {txHistory.length === 0 ? (
          <div className="muted">
            No transactions recorded yet in this session.
          </div>
        ) : (
          <div className="tx-list">
            {txHistory.map((tx, idx) => (
              <div key={`${tx.hash || tx.timestamp}-${idx}`} className="tx-row">
                <div>
                  <div style={{ fontWeight: 500 }}>{tx.type}</div>
                  <div className="muted">{tx.detail}</div>
                </div>
                <div className="row">
                  <span
                    className={`pill ${
                      tx.status === "SETTLED" ? "pill-unlocked" : "pill-locked"
                    }`}
                  >
                    {tx.status}
                  </span>
                  {tx.hash && (
                    <a
                      className="mono"
                      href={explorerTxUrl(tx.hash)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {truncateMiddle(tx.hash, 6, 6)}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
