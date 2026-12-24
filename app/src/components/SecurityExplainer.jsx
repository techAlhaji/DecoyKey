import React, { useState } from "react";

const STAGES = [
  {
    id: "normal",
    num: "01",
    label: "Normal Authorization",
    short: "Permitted transfer",
    statusTag: "POLICY STATE: UNLOCKED",
    statusClass: "tag-verified",
    headline: "Normal Passkey signs a standard SEP-41 transfer.",
    summary:
      "The user authenticates with Credential A. OpenZeppelin Smart Account v0.8.0 verifies the secp256r1 WebAuthn signature, then invokes DuressPolicy::enforce(). Because locked == false and the operation is an ordinary transfer, Soroban permits execution.",
    onChainFacts: [
      { key: "Credential", val: "Normal Passkey (WebAuthn P-256)" },
      { key: "Policy Check", val: "locked == false, transfer permitted" },
      { key: "Admin / Approve", val: "Rejected on-chain even while unlocked" },
    ],
  },
  {
    id: "duress",
    num: "02",
    label: "Duress Authorization",
    short: "Commits locked = true",
    statusTag: "TRANSITION: LOCKING ON-CHAIN",
    statusClass: "tag-testnet",
    headline: "Duress Passkey settles a valid decoy tx to persist lockdown.",
    summary:
      "Under coercion, the user authenticates with Credential B. Because Soroban rolls back storage writes on reverted transactions, DecoyKey executes a 1-stroop native XLM SAC self-transfer (zero principal loss, standard network fees apply) or a bounded decoy transfer so DuressPolicy commits locked = true permanently.",
    onChainFacts: [
      { key: "Credential", val: "Separate Duress Passkey (WebAuthn P-256)" },
      { key: "Settlement", val: "1-stroop XLM SAC self-transfer or bounded decoy" },
      { key: "Storage Write", val: "locked = true, locked_at_ledger recorded" },
    ],
  },
  {
    id: "restricted",
    num: "03",
    label: "Restricted Account",
    short: "Transfers rejected",
    statusTag: "POLICY STATE: LOCKED ON-CHAIN",
    statusClass: "tag-restricted",
    headline: "Subsequent outgoing transfers are rejected by Soroban.",
    summary:
      "Once locked == true is committed on-chain, DuressPolicy::enforce() rejects every outgoing SEP-41 transfer, burn, approval, signer edit, or policy removal. Even if an attacker obtains the Normal Passkey or submits directly to Soroban RPC, the contract blocks asset movement.",
    onChainFacts: [
      { key: "Normal Passkey", val: "Rejected by DuressPolicy::enforce()" },
      { key: "Direct RPC Call", val: "Rejected by smart-account __check_auth" },
      { key: "UI Presentation", val: "Neutral main view; proofs in inspector" },
    ],
  },
  {
    id: "recovery",
    num: "04",
    label: "Timelocked Recovery",
    short: "Separate G-address",
    statusTag: "RECOVERY: LEDGER TIMELOCK",
    statusClass: "tag-testnet",
    headline: "Separate Recovery key restores access after ledger delay.",
    summary:
      "A dedicated Stellar G-address configured at wallet deployment (never a spending signer) calls request_recovery(). After the on-chain ledger timelock elapses (6 ledgers on Testnet), complete_recovery() clears locked = false and restores normal transfers.",
    onChainFacts: [
      { key: "Authority", val: "Dedicated Recovery G-address only" },
      { key: "Early Attempt", val: "Rejected with Error(Contract, #13)" },
      { key: "Spending Rights", val: "None: strictly method-scoped to recovery" },
    ],
  },
];

export function SecurityExplainer() {
  const [activeId, setActiveId] = useState("normal");
  const stage = STAGES.find((s) => s.id === activeId) || STAGES[0];

  const isNormal = activeId === "normal";
  const isDuress = activeId === "duress";
  const isRestricted = activeId === "restricted";
  const isRecovery = activeId === "recovery";

  const strokeMuted = "#2b303b";
  const strokeBrass = "#c99a3b";
  const strokeSage = "#56a675";
  const strokeCrimson = "#c45751";

  return (
    <section
      id="security-architecture"
      className="editorial-section"
      aria-labelledby="explainer-heading"
    >
      <div className="section-header-split">
        <div>
          <span className="eyebrow">Interactive Architecture Model</span>
          <h2 id="explainer-heading" className="section-title" style={{ marginTop: 6 }}>
            One smart account. Two distinct authorization paths.
          </h2>
        </div>
        <p className="subtitle" style={{ margin: 0 }}>
          Select each stage below to inspect how OpenZeppelin{" "}
          <span className="mono">stellar-accounts v0.8.0</span> and{" "}
          <span className="mono">DuressPolicy</span> evaluate credentials on
          Stellar. This diagram is an illustrative walkthrough; live Testnet
          execution occurs inside the wallet.
        </p>
      </div>

      <div className="stack-md">
        <div
          className="explainer-tabs"
          role="tablist"
          aria-label="Authorization lifecycle stages"
        >
          {STAGES.map((s) => {
            const active = s.id === activeId;
            return (
              <button
                key={s.id}
                id={`tab-explainer-${s.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="explainer-panel"
                className={`explainer-tab ${active ? "is-active" : ""} ${
                  s.id === "restricted" ? "is-restricted" : ""
                }`}
                onClick={() => setActiveId(s.id)}
              >
                <span className="explainer-tab-num">{s.num}</span>
                <span className="explainer-tab-label">{s.label}</span>
                <span className="muted" style={{ fontSize: 12 }}>
                  {s.short}
                </span>
              </button>
            );
          })}
        </div>

        <div
          id="explainer-panel"
          role="tabpanel"
          aria-live="polite"
          className="explainer-stage stack-md"
        >
          <div className="row-between">
            <span className={`tag ${stage.statusClass}`}>
              <span className="tag-dot" />
              {stage.statusTag}
            </span>
            <span className="muted mono" style={{ fontSize: 11 }}>
              ILLUSTRATIVE ARCHITECTURE DIAGRAM (NOT A LIVE TX)
            </span>
          </div>

          <div className="explainer-svg-wrap">
            <svg
              viewBox="0 0 880 260"
              width="100%"
              height="auto"
              role="img"
              aria-label={`Architecture diagram showing ${stage.label}`}
              style={{ display: "block" }}
            >
              {/* Connection Paths */}
              {/* Normal -> Smart Account */}
              <path
                d="M 216 58 L 310 58 L 310 118 L 352 118"
                fill="none"
                stroke={
                  isNormal
                    ? strokeSage
                    : isRestricted
                    ? strokeCrimson
                    : strokeMuted
                }
                strokeWidth={isNormal || isRestricted ? 2 : 1.25}
                className={isNormal || isRestricted ? "svg-flow-active" : ""}
              />

              {/* Duress -> Smart Account */}
              <path
                d="M 216 146 L 352 146"
                fill="none"
                stroke={isDuress ? strokeBrass : strokeMuted}
                strokeWidth={isDuress ? 2 : 1.25}
                className={isDuress ? "svg-flow-active" : ""}
              />

              {/* Recovery -> DuressPolicy (direct, bypasses spending account) */}
              <path
                d="M 216 226 L 560 226 L 560 176"
                fill="none"
                stroke={isRecovery ? strokeBrass : strokeMuted}
                strokeWidth={isRecovery ? 2 : 1.25}
                className={isRecovery ? "svg-flow-active" : ""}
              />

              {/* Smart Account -> DuressPolicy */}
              <path
                d="M 508 132 L 548 132"
                fill="none"
                stroke={
                  isNormal
                    ? strokeSage
                    : isDuress
                    ? strokeBrass
                    : isRestricted
                    ? strokeCrimson
                    : strokeMuted
                }
                strokeWidth={isRecovery ? 1.25 : 2}
                className={!isRecovery ? "svg-flow-active" : ""}
              />

              {/* DuressPolicy -> Vault / XLM SAC */}
              <path
                d="M 704 132 L 752 132"
                fill="none"
                stroke={
                  isNormal
                    ? strokeSage
                    : isDuress
                    ? strokeBrass
                    : isRestricted
                    ? strokeCrimson
                    : strokeMuted
                }
                strokeWidth={isNormal || isDuress ? 2 : 1.25}
                strokeDasharray={isRestricted ? "3 4" : undefined}
                className={isNormal || isDuress ? "svg-flow-active" : ""}
              />

              {/* Gate barrier mark when restricted */}
              {isRestricted && (
                <g>
                  <line
                    x1="728"
                    y1="114"
                    x2="728"
                    y2="150"
                    stroke={strokeCrimson}
                    strokeWidth="2.5"
                  />
                  <text
                    x="728"
                    y="104"
                    textAnchor="middle"
                    fill="#e3948f"
                    fontFamily="IBM Plex Mono, monospace"
                    fontSize="9"
                  >
                    REJECT
                  </text>
                </g>
              )}

              {/* Node 1: Normal Passkey */}
              <rect
                x="16"
                y="28"
                width="200"
                height="60"
                rx="4"
                fill="#14161a"
                stroke={
                  isNormal
                    ? strokeSage
                    : isRestricted
                    ? strokeCrimson
                    : "#232730"
                }
                strokeWidth={isNormal || isRestricted ? 1.5 : 1}
              />
              <text
                x="30"
                y="50"
                fill={isNormal ? "#8fd0a6" : "#ece9e2"}
                fontFamily="IBM Plex Sans, sans-serif"
                fontSize="12"
                fontWeight="600"
              >
                Normal Passkey (A)
              </text>
              <text
                x="30"
                y="70"
                fill="#75726b"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="10"
              >
                WebAuthn P-256
              </text>

              {/* Node 2: Duress Passkey */}
              <rect
                x="16"
                y="116"
                width="200"
                height="60"
                rx="4"
                fill="#14161a"
                stroke={isDuress ? strokeBrass : "#232730"}
                strokeWidth={isDuress ? 1.5 : 1}
              />
              <text
                x="30"
                y="138"
                fill={isDuress ? "#e4be6c" : "#ece9e2"}
                fontFamily="IBM Plex Sans, sans-serif"
                fontSize="12"
                fontWeight="600"
              >
                Duress Passkey (B)
              </text>
              <text
                x="30"
                y="158"
                fill="#75726b"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="10"
              >
                Separate Credential
              </text>

              {/* Node 3: Recovery Key */}
              <rect
                x="16"
                y="198"
                width="200"
                height="50"
                rx="4"
                fill="#14161a"
                stroke={isRecovery ? strokeBrass : "#232730"}
                strokeWidth={isRecovery ? 1.5 : 1}
              />
              <text
                x="30"
                y="219"
                fill={isRecovery ? "#e4be6c" : "#ece9e2"}
                fontFamily="IBM Plex Sans, sans-serif"
                fontSize="12"
                fontWeight="600"
              >
                Recovery G-Address
              </text>
              <text
                x="30"
                y="236"
                fill="#75726b"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="10"
              >
                No spending authority
              </text>

              {/* Node 4: OZ Smart Account */}
              <rect
                x="352"
                y="88"
                width="156"
                height="88"
                rx="4"
                fill="#14161a"
                stroke={!isRecovery ? "#343946" : "#232730"}
                strokeWidth="1.25"
              />
              <text
                x="366"
                y="114"
                fill="#a5a29a"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="9.5"
              >
                OZ v0.8.0 ACCOUNT
              </text>
              <text
                x="366"
                y="136"
                fill="#ece9e2"
                fontFamily="IBM Plex Sans, sans-serif"
                fontSize="12.5"
                fontWeight="600"
              >
                __check_auth()
              </text>
              <text
                x="366"
                y="156"
                fill="#75726b"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="9.5"
              >
                Rule 0 (Default)
              </text>

              {/* Node 5: DuressPolicy Gate */}
              <rect
                x="548"
                y="88"
                width="156"
                height="88"
                rx="4"
                fill="#1a1d23"
                stroke={
                  isRestricted
                    ? strokeCrimson
                    : isDuress || isRecovery
                    ? strokeBrass
                    : strokeSage
                }
                strokeWidth="1.75"
              />
              <text
                x="562"
                y="114"
                fill="#c99a3b"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="9.5"
              >
                SOROBAN POLICY
              </text>
              <text
                x="562"
                y="136"
                fill="#ece9e2"
                fontFamily="IBM Plex Sans, sans-serif"
                fontSize="12.5"
                fontWeight="600"
              >
                DuressPolicy
              </text>
              <text
                x="562"
                y="156"
                fill={
                  isRestricted
                    ? "#e3948f"
                    : isDuress
                    ? "#e4be6c"
                    : isRecovery
                    ? "#e4be6c"
                    : "#8fd0a6"
                }
                fontFamily="IBM Plex Mono, monospace"
                fontSize="10"
              >
                {isNormal && "locked = false"}
                {isDuress && "set locked = true"}
                {isRestricted && "locked = true"}
                {isRecovery && "timelock -> unlock"}
              </text>

              {/* Node 6: SEP-41 XLM Vault */}
              <rect
                x="752"
                y="88"
                width="112"
                height="88"
                rx="4"
                fill="#14161a"
                stroke={
                  isNormal
                    ? strokeSage
                    : isDuress
                    ? strokeBrass
                    : isRestricted
                    ? strokeCrimson
                    : "#232730"
                }
                strokeWidth="1.25"
              />
              <text
                x="764"
                y="114"
                fill="#a5a29a"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="9.5"
              >
                SEP-41 SAC
              </text>
              <text
                x="764"
                y="136"
                fill="#ece9e2"
                fontFamily="IBM Plex Sans, sans-serif"
                fontSize="12"
                fontWeight="600"
              >
                XLM Vault
              </text>
              <text
                x="764"
                y="156"
                fill="#75726b"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="9.5"
              >
                {isNormal && "Transfer OK"}
                {isDuress && "1-stroop self"}
                {isRestricted && "Protected"}
                {isRecovery && "Restored"}
              </text>
            </svg>
          </div>

          <div className="explainer-detail-grid">
            <div className="stack-xs">
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
                {stage.headline}
              </h3>
              <p className="subtitle" style={{ margin: 0 }}>
                {stage.summary}
              </p>
            </div>
            <div className="kv-table">
              {stage.onChainFacts.map((fact) => (
                <React.Fragment key={fact.key}>
                  <div className="kv-key">{fact.key}</div>
                  <div className="kv-val">{fact.val}</div>
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
