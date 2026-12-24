import React from "react";
import { CONFIG, explorerContractUrl, truncateMiddle } from "../config.js";
import { ExternalLinkIcon, KeyIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";

export function WelcomeScreen({
  savedWallet,
  reconnecting = false,
  onCreateNew,
  onReconnect,
}) {
  return (
    <div className="welcome-grid">
      {/* Left column: editorial positioning and primary actions */}
      <section className="stack-md" aria-labelledby="welcome-heading">
        <div className="row">
          <span className="tag tag-testnet">
            <span className="tag-dot" />
            Stellar Testnet
          </span>
          <span className="eyebrow">Soroban Smart Account</span>
        </div>

        <h1 id="welcome-heading" className="display-title">
          Coercion-resistant custody enforced on-chain.
        </h1>

        <p className="lead">
          DecoyKey registers two independent WebAuthn passkeys on a single
          OpenZeppelin smart account. Normal authentication permits standard
          transfers. Duress authentication commits a persistent restriction on
          Stellar until a separate, timelocked recovery key restores access.
        </p>

        <div className="row" style={{ marginTop: 8 }}>
          <button
            id="btn-create-wallet"
            className="btn btn-primary"
            onClick={onCreateNew}
            disabled={reconnecting}
          >
            <KeyIcon size={15} />
            Create Protected Wallet
          </button>

          {savedWallet && (
            <button
              id="btn-connect-existing"
              className="btn"
              onClick={onReconnect}
              disabled={reconnecting}
            >
              {reconnecting
                ? "Verifying On-Chain State..."
                : `Reconnect ${truncateMiddle(savedWallet.contractId, 6, 5)}`}
            </button>
          )}
        </div>

        {reconnecting && (
          <div className="panel-subtle stack-xs" role="status" aria-live="polite">
            <span className="muted">
              Verifying saved account rules, policy binding, and credentials via
              Stellar Testnet RPC...
            </span>
            <Skeleton width="72%" height={12} />
            <Skeleton width="48%" height={12} />
          </div>
        )}

        <div className="notice" style={{ marginTop: 8 }}>
          <strong>Security boundaries:</strong> WebAuthn registers distinct
          cryptographic credentials and does not identify individual fingers.
          On-chain enforcement cannot prevent loss if an attacker compels
          authentication with the normal credential, nor can it intercept
          pre-existing SEP-41 token allowances granted prior to policy
          installation. Network fees still apply to duress transactions.
        </div>
      </section>

      {/* Right column: structured protocol specification (no 3-card row, no bento) */}
      <aside className="panel stack-md" aria-label="Authorization model">
        <div>
          <span className="eyebrow">Authorization Architecture</span>
          <h2 className="section-title" style={{ marginTop: 6 }}>
            Three-tier credential separation
          </h2>
        </div>

        <div className="spec-list">
          <div className="spec-row">
            <span className="spec-index">01</span>
            <div>
              <h3 className="spec-heading">Normal Passkey (Credential A)</h3>
              <p className="spec-body">
                Authorizes outgoing SEP-41 transfers while the policy state is
                unlocked. Account administration, upgrades, and token approvals
                are rejected on-chain by default.
              </p>
            </div>
          </div>

          <div className="spec-row">
            <span className="spec-index">02</span>
            <div>
              <h3 className="spec-heading">Duress Passkey (Credential B)</h3>
              <p className="spec-body">
                Executes a bounded decoy operation or a 1-stroop self-transfer
                so Soroban commits a persistent locked state on-chain, blocking
                subsequent outgoing transfers.
              </p>
            </div>
          </div>

          <div className="spec-row">
            <span className="spec-index">03</span>
            <div>
              <h3 className="spec-heading">Separate Recovery Key</h3>
              <p className="spec-body">
                A dedicated Stellar G-address excluded from spending rules.
                Authorized solely to request and complete recovery after the
                on-chain ledger timelock elapses.
              </p>
            </div>
          </div>
        </div>

        <div className="row-between muted" style={{ fontSize: 12 }}>
          <span>Hardened DuressPolicy (Testnet)</span>
          <a
            className="mono row"
            style={{ gap: 4, fontSize: 12 }}
            href={explorerContractUrl(CONFIG.duressPolicyAddress)}
            target="_blank"
            rel="noreferrer"
          >
            {truncateMiddle(CONFIG.duressPolicyAddress, 6, 5)}
            <ExternalLinkIcon size={12} />
          </a>
        </div>
      </aside>
    </div>
  );
}
