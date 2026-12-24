import React, { useState } from "react";
import { CONFIG, explorerContractUrl, truncateMiddle } from "../config.js";
import { registerPasskeyCredential } from "../lib/webauthn.js";
import {
  deployProtectedWallet,
  generateFundedTestnetRecoveryKeypair,
  isValidGAddress,
} from "../lib/stellar.js";
import { ExternalLinkIcon, KeyIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";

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
    setProgress("Prompting browser WebAuthn for Normal credential...");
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
    setProgress("Prompting browser WebAuthn for separate Duress credential...");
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
    setProgress("Generating and Friendbot-funding Testnet recovery account...");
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
      setError("Confirm you have saved your one-time Testnet recovery secret.");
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
      <div className="narrow-container">
        <div className="panel stack-md">
          <div className="row">
            <span className="tag tag-verified">
              <span className="tag-dot" />
              Verified on Stellar Testnet
            </span>
          </div>

          <div>
            <h1 className="section-title">Smart account deployed</h1>
            <p className="subtitle">
              Both WebAuthn credentials and the hardened DuressPolicy were
              installed atomically in the contract constructor and verified via
              RPC.
            </p>
          </div>

          <div className="divider-tight" />

          <div className="kv-table">
            <div className="kv-key">Smart Account</div>
            <div className="kv-val">
              <a
                className="row"
                style={{ gap: 5 }}
                href={explorerContractUrl(deployed.contractId)}
                target="_blank"
                rel="noreferrer"
              >
                {deployed.contractId}
                <ExternalLinkIcon size={12} />
              </a>
            </div>
            <div className="kv-key">Testnet Balance</div>
            <div className="kv-val">{deployed.snapshot.balanceXlm} XLM</div>
            <div className="kv-key">Policy State</div>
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

          <div className="divider-tight" />

          <div className="row">
            <button
              id="btn-enter-dashboard"
              className="btn btn-primary"
              onClick={() =>
                onCreated(deployed.walletMeta, deployed.snapshot, [
                  {
                    type: "Deploy Smart Account",
                    status: "SETTLED",
                    hash: deployed.deployTx,
                    detail:
                      "Atomic constructor: 2 WebAuthn signers and DuressPolicy",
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
        </div>
      </div>
    );
  }

  return (
    <div className="narrow-container stack-md">
      <div className="row-between">
        <div>
          <span className="eyebrow">Account Provisioning</span>
          <h1 className="section-title" style={{ marginTop: 4 }}>
            Create a protected wallet
          </h1>
          <p className="subtitle">
            Register two separate WebAuthn credentials and a recovery address.
            Post-birth signer changes are disabled on-chain, so all credentials
            are bound atomically at deployment.
          </p>
        </div>
        <button className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back
        </button>
      </div>

      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}

      {progress && (
        <div className="panel-subtle stack-xs" role="status" aria-live="polite">
          <span className="muted" style={{ color: "var(--accent-brass)" }}>
            {progress}
          </span>
          <Skeleton width="65%" height={10} />
        </div>
      )}

      <div className="panel">
        {/* Step 1: Normal Passkey */}
        <div className="step-row">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <span className="eyebrow">01 / Normal Passkey</span>
            {normalCred && <span className="tag tag-verified">Registered</span>}
          </div>
          <p className="subtitle" style={{ marginBottom: 14 }}>
            Primary credential used for ordinary outgoing XLM transfers while
            the wallet is unlocked.
          </p>
          {normalCred ? (
            <div className="mono muted">
              Credential ID: {truncateMiddle(normalCred.credentialId, 14, 10)}
            </div>
          ) : (
            <button
              id="btn-register-normal"
              className="btn btn-primary"
              onClick={handleRegisterNormal}
              disabled={busy}
            >
              <KeyIcon size={14} />
              Register Normal Passkey
            </button>
          )}
        </div>

        {/* Step 2: Separate Duress Passkey */}
        <div className="step-row">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <span className="eyebrow">02 / Separate Duress Passkey</span>
            {duressCred && <span className="tag tag-verified">Registered</span>}
          </div>
          <p className="subtitle" style={{ marginBottom: 14 }}>
            An independently registered passkey credential (distinct from Step
            01). Authenticating with this credential activates a persistent
            on-chain restriction.
          </p>
          {duressCred ? (
            <div className="mono muted">
              Credential ID: {truncateMiddle(duressCred.credentialId, 14, 10)}
            </div>
          ) : (
            <button
              id="btn-register-duress"
              className="btn"
              onClick={handleRegisterDuress}
              disabled={busy || !normalCred}
            >
              <KeyIcon size={14} />
              Register Duress Passkey
            </button>
          )}
        </div>

        {/* Step 3: Recovery Address */}
        <div className="step-row">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <span className="eyebrow">03 / Recovery Address</span>
            {isValidGAddress(recoveryAddress) && (
              <span className="tag tag-verified">Configured</span>
            )}
          </div>
          <p className="subtitle" style={{ marginBottom: 14 }}>
            A separate Stellar Testnet G-address authorized solely to request
            and complete recovery after {CONFIG.defaultRecoveryDelayLedgers}{" "}
            ledgers. It is never added as a spending signer.
          </p>
          <div className="stack-sm">
            <div className="field">
              <label htmlFor="recovery-address-input">
                Recovery Public Address (G...)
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
                Generate Funded Testnet Recovery Account
              </button>
            </div>

            {generatedSecret && (
              <div className="notice notice-warn stack-sm">
                <div>
                  <strong>Save this Testnet recovery secret now.</strong>{" "}
                  DecoyKey never stores private keys or recovery secrets. Losing
                  this secret while locked results in permanent lockdown.
                </div>
                <div className="row">
                  <code id="recovery-secret-display" className="mono">
                    {secretRevealed
                      ? generatedSecret
                      : "S*******************************************************"}
                  </code>
                  <button
                    id="btn-toggle-secret"
                    className="btn btn-sm"
                    onClick={() => setSecretRevealed((v) => !v)}
                  >
                    {secretRevealed ? "Hide" : "Reveal"}
                  </button>
                  <button
                    id="btn-copy-secret"
                    className="btn btn-sm"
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
                  I have stored this Testnet recovery secret outside the
                  browser.
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Step 4: Atomic Deploy */}
        <div className="step-row">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <span className="eyebrow">04 / Atomic Deployment</span>
          </div>
          <p className="subtitle" style={{ marginBottom: 14 }}>
            Deploys an unmodified OpenZeppelin v0.8.0 smart account with both
            credentials and DuressPolicy in one transaction, then funds it with
            50 Testnet XLM.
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
            {busy ? "Deploying Smart Account..." : "Deploy and Verify Account"}
          </button>
        </div>
      </div>
    </div>
  );
}
