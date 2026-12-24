import React from "react";
import { truncateMiddle } from "../config.js";

export function WelcomeScreen({
  savedWallet,
  reconnecting = false,
  onCreateNew,
  onReconnect,
}) {
  return (
    <div className="welcome-wrap">
      <div className="card">
        <div className="row" style={{ marginBottom: 16 }}>
          <span className="pill pill-testnet">
            <span className="pill-dot" />
            Stellar Testnet Demo
          </span>
        </div>

        <h1>Coercion-resistant smart wallet on Stellar.</h1>
        <p className="subtitle">
          DecoyKey binds two independently registered WebAuthn passkeys—a normal
          credential and a duress credential—to an on-chain Soroban policy that
          freezes outgoing transfers under coercion until timelocked recovery
          completes.
        </p>

        <div className="divider" />

        <div className="stack">
          <button
            id="btn-create-wallet"
            className="btn btn-primary"
            onClick={onCreateNew}
            disabled={reconnecting}
          >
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
                ? "Verifying Saved Wallet On-Chain…"
                : `Reconnect Saved Demo Wallet (${truncateMiddle(savedWallet.contractId, 6, 5)})`}
            </button>
          )}
        </div>

        <div className="divider" />

        <div className="notice">
          <strong>Security scope:</strong> Normal and duress passkeys are two
          distinct WebAuthn credentials (WebAuthn does not identify individual
          fingers). On-chain enforcement cannot protect assets if an attacker
          compels authentication with the normal credential, nor against
          pre-existing SEP-41 allowances granted before policy installation.
        </div>
      </div>
    </div>
  );
}
