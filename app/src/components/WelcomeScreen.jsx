import React from "react";
import {
  CONFIG,
  explorerContractUrl,
  explorerTxUrl,
  truncateMiddle,
} from "../config.js";
import { ExternalLinkIcon, KeyIcon } from "./Icons.jsx";
import { Skeleton } from "./Skeleton.jsx";
import { SecurityExplainer } from "./SecurityExplainer.jsx";

const VERIFIED_TESTNET_EVIDENCE = [
  {
    step: "01",
    label: "Normal Passkey Transfer (5 XLM)",
    ledger: "6421822",
    hash: "9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588",
  },
  {
    step: "02",
    label: "Duress Activation (1-Stroop XLM SAC Self-Transfer)",
    ledger: "6421823",
    hash: "0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220",
  },
  {
    step: "03",
    label: "Recovery Request (Separate Recovery G-Address)",
    ledger: "6421824",
    hash: "ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3",
  },
  {
    step: "04",
    label: "Recovery Completion (After 6-Ledger Timelock)",
    ledger: "6421831",
    hash: "8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd",
  },
  {
    step: "05",
    label: "Post-Recovery Normal Transfer (2 XLM)",
    ledger: "6421833",
    hash: "b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa",
  },
];

export function WelcomeScreen({
  savedWallet,
  reconnecting = false,
  onCreateNew,
  onReconnect,
}) {
  function scrollToArchitecture() {
    const el = document.getElementById("security-architecture");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div>
      {/* Hero Composition */}
      <div className="welcome-grid">
        <section className="stack-md enter-1" aria-labelledby="welcome-heading">
          <div className="kicker">
            <span className="kicker-rule" aria-hidden="true" />
            <span className="kicker-accent">Soroban Smart Account</span>
            <span className="muted">/</span>
            <span>Stellar Testnet</span>
          </div>

          <h1 id="welcome-heading" className="display-title">
            Financial access should have a way to refuse coercion.
          </h1>

          <p className="lead">
            DecoyKey binds two independently registered WebAuthn passkeys to one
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

            {savedWallet ? (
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
            ) : (
              <button
                id="btn-inspect-architecture"
                type="button"
                className="btn"
                onClick={scrollToArchitecture}
              >
                Inspect Architecture
              </button>
            )}
          </div>

          {reconnecting && (
            <div
              className="panel-subtle stack-xs"
              role="status"
              aria-live="polite"
            >
              <span className="muted">
                Verifying saved account rules, policy binding, and credentials
                via Stellar Testnet RPC...
              </span>
              <Skeleton width="72%" height={12} />
              <Skeleton width="48%" height={12} />
            </div>
          )}

          <div className="notice" style={{ marginTop: 6 }}>
            <strong>Testnet disclosure:</strong> Operates exclusively on Stellar
            Testnet. Desktop judges without biometric hardware can also launch a
            real Testnet smart account in one click from the Judge Demo Bar
            below.
          </div>
        </section>

        {/* Original Architectural Dual-Path Schematic */}
        <aside
          className="hero-schematic enter-2"
          aria-label="Dual-credential vault schematic"
        >
          <div className="row-between" style={{ marginBottom: 14 }}>
            <span className="eyebrow">Dual-Credential Boundary</span>
            <span className="mono muted" style={{ fontSize: 11 }}>
              OZ v0.8.0 + SOROBAN
            </span>
          </div>

          <svg
            viewBox="0 0 420 248"
            width="100%"
            height="auto"
            role="img"
            aria-label="Architectural schematic showing Normal Passkey and Duress Passkey converging through DuressPolicy into one protected Stellar account"
            style={{ display: "block" }}
          >
            {/* Outer architectural frame */}
            <rect
              x="2"
              y="2"
              width="416"
              height="244"
              rx="4"
              fill="#0b0c0f"
              stroke="#232730"
              strokeWidth="1"
            />

            {/* Vertical policy boundary line */}
            <line
              x1="214"
              y1="18"
              x2="214"
              y2="230"
              stroke="#343946"
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            <text
              x="214"
              y="239"
              textAnchor="middle"
              fill="#75726b"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="8.5"
            >
              POLICY BOUNDARY
            </text>

            {/* Path A: Normal Credential */}
            <rect
              x="18"
              y="32"
              width="146"
              height="52"
              rx="3"
              fill="#14161a"
              stroke="#56a675"
              strokeWidth="1"
            />
            <text
              x="30"
              y="52"
              fill="#8fd0a6"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="9"
            >
              CREDENTIAL A
            </text>
            <text
              x="30"
              y="70"
              fill="#ece9e2"
              fontFamily="IBM Plex Sans, sans-serif"
              fontSize="12"
              fontWeight="600"
            >
              Normal Passkey
            </text>
            <path
              d="M 164 58 L 214 58 L 214 106 L 254 106"
              fill="none"
              stroke="#56a675"
              strokeWidth="1.5"
            />

            {/* Path B: Duress Credential */}
            <rect
              x="18"
              y="108"
              width="146"
              height="52"
              rx="3"
              fill="#14161a"
              stroke="#c99a3b"
              strokeWidth="1"
            />
            <text
              x="30"
              y="128"
              fill="#e4be6c"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="9"
            >
              CREDENTIAL B
            </text>
            <text
              x="30"
              y="146"
              fill="#ece9e2"
              fontFamily="IBM Plex Sans, sans-serif"
              fontSize="12"
              fontWeight="600"
            >
              Duress Passkey
            </text>
            <path
              d="M 164 134 L 254 134"
              fill="none"
              stroke="#c99a3b"
              strokeWidth="1.5"
              className="svg-flow-active"
            />

            {/* Path C: Recovery */}
            <rect
              x="18"
              y="178"
              width="146"
              height="42"
              rx="3"
              fill="#14161a"
              stroke="#343946"
              strokeWidth="1"
            />
            <text
              x="30"
              y="196"
              fill="#a5a29a"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="8.5"
            >
              TIMELOCKED RECOVERY
            </text>
            <text
              x="30"
              y="211"
              fill="#ece9e2"
              fontFamily="IBM Plex Sans, sans-serif"
              fontSize="11"
              fontWeight="500"
            >
              Separate G-Address
            </text>
            <path
              d="M 164 199 L 328 199 L 328 166"
              fill="none"
              stroke="#343946"
              strokeWidth="1.25"
            />

            {/* Protected Smart Account Vault */}
            <rect
              x="254"
              y="72"
              width="148"
              height="94"
              rx="4"
              fill="#1a1d23"
              stroke="#c99a3b"
              strokeWidth="1.4"
            />
            <text
              x="268"
              y="95"
              fill="#c99a3b"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="9"
            >
              ON-CHAIN ENFORCEMENT
            </text>
            <text
              x="268"
              y="116"
              fill="#ece9e2"
              fontFamily="IBM Plex Sans, sans-serif"
              fontSize="13"
              fontWeight="600"
            >
              DuressPolicy
            </text>
            <text
              x="268"
              y="135"
              fill="#a5a29a"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="9.5"
            >
              A: Permit XLM tx
            </text>
            <text
              x="268"
              y="151"
              fill="#e3948f"
              fontFamily="IBM Plex Mono, monospace"
              fontSize="9.5"
            >
              B: Set locked = true
            </text>
          </svg>

          <div className="hero-schematic-caption">
            <span>Hardened DuressPolicy (Stellar Testnet)</span>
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

      {/* Interactive Security Architecture Explainer */}
      <SecurityExplainer />

      {/* Product Brief: Problem, Architecture, and Honest Boundaries */}
      <section
        className="editorial-section"
        aria-labelledby="product-brief-heading"
      >
        <div className="brief-grid">
          <div className="stack-sm">
            <span className="eyebrow">Security Product Brief</span>
            <h2 id="product-brief-heading" className="section-title">
              Why ordinary passkey custody breaks under coercion.
            </h2>
            <p className="subtitle" style={{ margin: 0 }}>
              Passkeys eliminate seed phrases, but standard smart accounts treat
              every valid signature identically. If an adversary compels an
              unlock in person, a single-path wallet cannot distinguish normal
              consent from duress.
            </p>
            <div className="notice" style={{ marginTop: 8 }}>
              <strong>Explicit security boundaries:</strong> WebAuthn registers
              distinct cryptographic credentials and does not identify
              individual fingers. On-chain enforcement cannot prevent loss if an
              attacker compels authentication with the normal credential, nor
              can it intercept pre-existing SEP-41 token allowances created
              before policy installation.
            </div>
          </div>

          <div className="panel">
            <div className="brief-item">
              <div className="spec-index" style={{ marginBottom: 4 }}>
                01 / ATOMIC DUAL-CREDENTIAL BIRTH
              </div>
              <h3 className="spec-heading">
                No post-deployment configuration window
              </h3>
              <p className="spec-body">
                Both WebAuthn P-256 credentials and the Soroban{" "}
                <span className="mono">DuressPolicy</span> are installed inside
                the unmodified OpenZeppelin <span className="mono">v0.8.0</span>{" "}
                constructor. Self-calls to add signers, remove policies, or
                approve allowances are rejected on-chain even while unlocked.
              </p>
            </div>

            <div className="brief-item">
              <div className="spec-index" style={{ marginBottom: 4 }}>
                02 / NON-REENTRANT ON-CHAIN LOCKDOWN
              </div>
              <h3 className="spec-heading">
                Zero principal loss with persistent Soroban state
              </h3>
              <p className="spec-body">
                Because reverting Soroban transactions roll back storage writes,
                duress activation settles a 1-stroop native XLM SAC
                self-transfer (or a bounded decoy transfer). Principal remains
                intact (standard network fees apply) while{" "}
                <span className="mono">locked = true</span> persists across
                sessions.
              </p>
            </div>

            <div className="brief-item">
              <div className="spec-index" style={{ marginBottom: 4 }}>
                03 / METHOD-SCOPED TIMELOCKED RECOVERY
              </div>
              <h3 className="spec-heading">
                Recovery authority separated from spending
              </h3>
              <p className="spec-body">
                The recovery <span className="mono">G-address</span> is never
                registered as a smart-account signer. It can only call{" "}
                <span className="mono">request_recovery</span> and{" "}
                <span className="mono">complete_recovery</span> after the
                on-chain ledger delay elapses.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Verified On-Chain Testnet Evidence Ledger */}
      <section
        className="editorial-section"
        aria-labelledby="evidence-ledger-heading"
      >
        <div className="section-header-split">
          <div>
            <span className="eyebrow">Independent On-Chain Verification</span>
            <h2
              id="evidence-ledger-heading"
              className="section-title"
              style={{ marginTop: 6 }}
            >
              Verified Stellar Testnet execution record
            </h2>
          </div>
          <p className="subtitle" style={{ margin: 0 }}>
            Every transaction below settled on Stellar Testnet against the
            deployed <span className="mono">DuressPolicy</span> contract and can
            be inspected directly on Stellar Expert.
          </p>
        </div>

        <div className="panel">
          <div className="row-between" style={{ marginBottom: 14 }}>
            <span className="panel-title">
              Stage 2 End-to-End Lifecycle (Smart Account CDN6...RCLP)
            </span>
            <a
              className="mono row"
              style={{ gap: 4, fontSize: 12 }}
              href={explorerContractUrl(
                "CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP"
              )}
              target="_blank"
              rel="noreferrer"
            >
              Inspect Account Contract <ExternalLinkIcon size={11} />
            </a>
          </div>

          <div className="ledger-list">
            {VERIFIED_TESTNET_EVIDENCE.map((row) => (
              <div key={row.hash} className="ledger-row">
                <div className="row">
                  <span className="spec-index">{row.step}</span>
                  <div>
                    <div style={{ fontWeight: 500 }}>{row.label}</div>
                    <div className="muted mono" style={{ fontSize: 12 }}>
                      Stellar Testnet Ledger #{row.ledger}
                    </div>
                  </div>
                </div>
                <a
                  className="mono row"
                  style={{ gap: 4, fontSize: 12 }}
                  href={explorerTxUrl(row.hash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {truncateMiddle(row.hash, 8, 6)}
                  <ExternalLinkIcon size={11} />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
