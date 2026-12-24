import React, { useState } from "react";
import { CONFIG, explorerContractUrl, truncateMiddle } from "../config.js";
import { registerPasskeyCredential } from "../lib/webauthn.js";
import {
  deployProtectedWallet,
  generateFundedTestnetRecoveryKeypair,
  isValidGAddress,
} from "../lib/stellar.js";

export function CreateWalletScreen({ onBack, onCreated }) {
  const [normalCred, setNormalCred] = useState(null);
  const [duressCred, setDuressCred] = useState(null);
  const [recoveryAddress, setRecoveryAddress] = useState("");
  const [generatedSecret, setGeneratedSecret] = useState(null);
  const [secretRevealed, setSecretRevealed] = useState(false);
  const [secretSavedAck, setSecretSavedAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [deployed, setDeployed] = useState(null);

  async function handleRegisterNormal() {
    setError("");
    setBusy(true);
    setProgress("Prompting browser WebAuthn for Normal credential…");
    try {
      const cred = await registerPasskeyCredential("normal");
      setNormalCred(cred);
    } catch (err) {
      setError(`Normal passkey registration failed: ${err?.message || err}`);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function handleRegisterDuress() {
    setError("");
    setBusy(true);
    setProgress("Prompting browser WebAuthn for separate Duress credential…");
    try {
      const cred = await registerPasskeyCredential("duress");
      if (normalCred && cred.credentialId === normalCred.credentialId) {
        throw new Error(
          "Authenticator returned the same credential ID as the Normal passkey. Two distinct credentials are required."
        );
      }
      setDuressCred(cred);
    } catch (err) {
      setError(`Duress passkey registration failed: ${err?.message || err}`);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function handleGenerateRecovery() {
    setError("");
    setBusy(true);
    setProgress("Generating & Friendbot-funding Testnet recovery account…");
    try {
      const kp = await generateFundedTestnetRecoveryKeypair();
      setRecoveryAddress(kp.publicKey);
      setGeneratedSecret(kp.secret);
      setSecretRevealed(false);
      setSecretSavedAck(false);
    } catch (err) {
      setError(`Failed to generate recovery account: ${err?.message || err}`);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function handleDeploy() {
    setError("");
    if (!normalCred || !duressCred) {
      setError("Register both Normal and Duress passkeys before deployment.");
      return;
    }
    if (!isValidGAddress(recoveryAddress)) {
      setError("Enter a valid Stellar Testnet G-address for recovery.");
      return;
    }
    if (generatedSecret && !secretSavedAck) {
      setError("Confirm you have copied your one-time Testnet recovery secret.");
      return;
    }

    setBusy(true);
    try {
      const res = await deployProtectedWallet({
        normalCred,
        duressCred,
        recoveryAddress: recoveryAddress.trim(),
        decoyCapXlm: CONFIG.defaultDecoyCapXlm,
        recoveryDelayLedgers: CONFIG.defaultRecoveryDelayLedgers,
        onProgress: setProgress,
      });

      const walletMeta = {
        contractId: res.contractId,
        normalCred,
        duressCred,
        recoveryAddress: recoveryAddress.trim(),
        createdAt: new Date().toISOString(),
      };
      // Clear any one-time recovery secret from component memory once deployed.
      setGeneratedSecret(null);
      setDeployed({ ...res, walletMeta });
    } catch (err) {
      setError(`Deployment failed: ${err?.message || err}`);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  if (deployed) {
    return (
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="pill pill-unlocked">
            <span className="pill-dot" />
            Protected Wallet Deployed &amp; Verified
          </span>
        </div>
        <h2>Your DecoyKey Smart Account is live on Stellar Testnet.</h2>
        <p className="subtitle">
          Both WebAuthn credentials and the hardened DuressPolicy were installed
          atomically in the contract constructor and verified via RPC.
        </p>
        <div className="divider" />
        <div className="kv-table">
          <div className="kv-key">Smart Account</div>
          <div className="kv-val">
            <a
              href={explorerContractUrl(deployed.contractId)}
              target="_blank"
              rel="noreferrer"
            >
              {deployed.contractId}
            </a>
          </div>
          <div className="kv-key">Testnet Balance</div>
          <div className="kv-val">{deployed.snapshot.balanceXlm} XLM</div>
          <div className="kv-key">On-Chain Status</div>
          <div className="kv-val">
            {deployed.snapshot.policyState.locked ? "LOCKED" : "UNLOCKED"}
          </div>
          <div className="kv-key">Recovery Address</div>
          <div className="kv-val">{deployed.walletMeta.recoveryAddress}</div>
          <div className="kv-key">Recovery Timelock</div>
          <div className="kv-val">
            {deployed.snapshot.policyState.recoveryDelayLedgers} ledgers
          </div>
        </div>
        <div className="divider" />
        <button
          id="btn-enter-dashboard"
          className="btn btn-primary"
          onClick={() =>
            onCreated(deployed.walletMeta, deployed.snapshot, [
              {
                type: "Deploy Smart Account",
                status: "SETTLED",
                hash: deployed.deployTx,
                detail: "Atomic constructor: 2 WebAuthn signers + DuressPolicy",
              },
              {
                type: "Friendbot Funding",
                status: "SETTLED",
                hash: deployed.fundTx,
                detail: "50 XLM (Testnet)",
              },
            ])
          }
        >
          Open Wallet Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h2>Create Protected Wallet</h2>
          <p className="subtitle">
            Register two independent WebAuthn credentials and a separate
            recovery address. All protections are installed atomically at
            contract creation.
          </p>
        </div>
        <button className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back
        </button>
      </div>

      {error && <div className="notice notice-error">{error}</div>}
      {progress && <div className="notice notice-warn">{progress}</div>}

      <div className="step-list">
        {/* Step 1: Normal Passkey */}
        <div className={`step-item ${normalCred ? "step-item-done" : ""}`}>
          <div className="step-header">
            <span className="step-num">Step 1 · Normal Passkey</span>
            {normalCred && (
              <span className="pill pill-unlocked">Registered</span>
            )}
          </div>
          <p className="muted" style={{ margin: "0 0 12px" }}>
            Used for ordinary outgoing transfers while the wallet is unlocked.
          </p>
          {normalCred ? (
            <div className="mono">
              Credential ID: {truncateMiddle(normalCred.credentialId, 12, 8)}
            </div>
          ) : (
            <button
              id="btn-register-normal"
              className="btn btn-primary"
              onClick={handleRegisterNormal}
              disabled={busy}
            >
              Register Normal Passkey
            </button>
          )}
        </div>

        {/* Step 2: Duress Passkey */}
        <div className={`step-item ${duressCred ? "step-item-done" : ""}`}>
          <div className="step-header">
            <span className="step-num">Step 2 · Separate Duress Passkey</span>
            {duressCred && (
              <span className="pill pill-unlocked">Registered</span>
            )}
          </div>
          <p className="muted" style={{ margin: "0 0 12px" }}>
            An independently registered passkey credential (distinct from Step
            1). Authenticating with this credential triggers a persistent
            on-chain lockdown.
          </p>
          {duressCred ? (
            <div className="mono">
              Credential ID: {truncateMiddle(duressCred.credentialId, 12, 8)}
            </div>
          ) : (
            <button
              id="btn-register-duress"
              className="btn"
              onClick={handleRegisterDuress}
              disabled={busy || !normalCred}
            >
              Register Duress Passkey
            </button>
          )}
        </div>

        {/* Step 3: Recovery Address */}
        <div
          className={`step-item ${
            isValidGAddress(recoveryAddress) ? "step-item-done" : ""
          }`}
        >
          <div className="step-header">
            <span className="step-num">Step 3 · Recovery Address</span>
            {isValidGAddress(recoveryAddress) && (
              <span className="pill pill-unlocked">Configured</span>
            )}
          </div>
          <p className="muted" style={{ margin: "0 0 12px" }}>
            A separate Stellar Testnet G-address authorized strictly to request
            and complete timelocked recovery ({CONFIG.defaultRecoveryDelayLedgers}{" "}
            ledgers). It is never added as a spending signer on the smart
            account.
          </p>
          <div className="stack">
            <div className="field">
              <label htmlFor="recovery-address-input">
                Recovery Public Address (G…)
              </label>
              <input
                id="recovery-address-input"
                className="input"
                placeholder="G..."
                value={recoveryAddress}
                onChange={(e) => {
                  setRecoveryAddress(e.target.value);
                  setGeneratedSecret(null);
                }}
                disabled={busy}
              />
            </div>

            <div className="row">
              <button
                id="btn-generate-recovery"
                className="btn"
                onClick={handleGenerateRecovery}
                disabled={busy}
              >
                Generate &amp; Fund Testnet Recovery Account
              </button>
            </div>

            {generatedSecret && (
              <div className="notice notice-warn stack">
                <div>
                  <strong>Save this Testnet recovery secret now.</strong>{" "}
                  DecoyKey never stores private keys or recovery secrets. You
                  will need this secret to test recovery after activating duress
                  mode.
                </div>
                <div className="row">
                  <code id="recovery-secret-display" className="mono">
                    {secretRevealed
                      ? generatedSecret
                      : "S•••••••••••••••••••••••••••••••••••••••••••••••••••••••"}
                  </code>
                  <button
                    id="btn-toggle-secret"
                    className="btn"
                    onClick={() => setSecretRevealed((v) => !v)}
                  >
                    {secretRevealed ? "Hide" : "Reveal"}
                  </button>
                  <button
                    id="btn-copy-secret"
                    className="btn"
                    onClick={() =>
                      navigator.clipboard?.writeText(generatedSecret)
                    }
                  >
                    Copy
                  </button>
                </div>
                <label className="row" style={{ cursor: "pointer", fontSize: 13 }}>
                  <input
                    id="chk-saved-secret"
                    type="checkbox"
                    checked={secretSavedAck}
                    onChange={(e) => setSecretSavedAck(e.target.checked)}
                  />
                  I have saved this Testnet recovery secret outside the browser.
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Step 4: Atomic Deploy */}
        <div className="step-item">
          <div className="step-header">
            <span className="step-num">
              Step 4 · Atomic On-Chain Deployment
            </span>
          </div>
          <p className="muted" style={{ margin: "0 0 12px" }}>
            Deploys an unmodified OpenZeppelin v0.8.0 smart account with both
            WebAuthn credentials and hardened DuressPolicy in one constructor
            transaction, then funds it with 50 Testnet XLM.
          </p>
          <button
            id="btn-deploy-wallet"
            className="btn btn-primary"
            onClick={handleDeploy}
            disabled={
              busy ||
              !normalCred ||
              !duressCred ||
              !isValidGAddress(recoveryAddress) ||
              (Boolean(generatedSecret) && !secretSavedAck)
            }
          >
            Deploy &amp; Verify Smart Account
          </button>
        </div>
      </div>
    </div>
  );
}
