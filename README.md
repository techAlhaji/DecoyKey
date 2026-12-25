# DecoyKey

**A coercion-resistant Stellar smart wallet combining two Stellar 2026 primitives: OpenZeppelin `stellar-accounts v0.8.0` (Smart Account Kit + WebAuthn passkeys) and Stellar MPP Charge Mode (`@stellar/mpp` + `mppx` HTTP 402).**

Built for **Stellar Hacks: Full Orbit** (Stellar Testnet demonstration · Live UI: `https://decoy-key.vercel.app/`).

---

## Overview

Passkey-secured smart wallets remove seed phrases, but they do not protect a user who is coerced into unlocking their wallet on the spot. Ordinary passkey wallets treat every valid authentication identically—once unlocked, an attacker can drain funds or modify account permissions.

**DecoyKey** binds **two independently registered WebAuthn P-256 credentials** to a single unmodified OpenZeppelin `stellar-accounts v0.8.0` smart account, governed by a custom Soroban **`DuressPolicy`** contract installed atomically at account creation:

- **Normal Passkey:** Authorizes ordinary outgoing transfers while the wallet is unlocked.
- **Duress Passkey:** Authorizes a bounded decoy transaction (or zero-principal-loss self-transfer) that atomically commits `locked = true` to on-chain persistent storage. Once locked, **all subsequent outgoing transfers and account-management operations are rejected on-chain** until a separate, timelocked recovery credential completes recovery.

> **Important WebAuthn Note:** WebAuthn does **not** identify which individual finger or biometric was scanned. Normal and duress credentials in DecoyKey are two **independently registered WebAuthn credentials** with distinct `credentialId`s and P-256 public keys, explicitly selected at signing time via `allowCredentials`.

---

## How It Works

1. **Register Normal Passkey:** User registers a primary WebAuthn P-256 credential.
2. **Register Separate Duress Passkey:** User registers a second, independent WebAuthn P-256 credential (verified distinct from the normal credential).
3. **Configure Separate Recovery Address:** User supplies or generates a separate Stellar Testnet `G...` recovery account (never registered as a spending signer on the smart account and never persisted in browser storage).
4. **Atomic On-Chain Deployment:** DecoyKey deploys an unmodified OpenZeppelin `v0.8.0` smart account with **Rule 0 (`ContextRuleType::Default`)** containing both WebAuthn signers and `DuressPolicy` in a single constructor transaction.
5. **Normal Transfer:** Authenticating with the Normal Passkey signs a `preimage-v1` authorization entry for SEP-41 XLM transfers while `locked == false`.
6. **Duress Activation:** Authenticating with the Duress Passkey executes a non-reentrant **1-stroop native XLM SAC self-transfer** (`smart_account → smart_account`, zero principal loss) or a bounded decoy transfer (`≤ decoy_cap`, default `1 XLM`). Because the transaction succeeds on-chain, Soroban commits `locked = true` and `locked_at_ledger` to `DuressPolicy` persistent storage.
7. **On-Chain Lockdown Enforcement:** Once `locked == true`, `DuressPolicy::enforce()` rejects all subsequent outgoing transfers, burns, approvals, contract deployments, and smart-account admin calls on-chain—even if signed by the Normal Passkey or submitted directly via Soroban RPC.
8. **Request Recovery:** Using the separate Recovery `G...` credential, the owner submits `DuressPolicy::request_recovery(smart_account)`.
9. **Timelock Wait:** The contract enforces a ledger-based delay (`recovery_delay_ledgers`, set to `6` ledgers / ~30s for the Testnet demo). Early `complete_recovery` attempts fail on-chain with `Error(Contract, #13)` (`TimelockNotElapsed`).
10. **Complete Recovery & Resume:** After the timelock elapses, the Recovery credential executes `DuressPolicy::complete_recovery(smart_account)`, setting `locked = false` (verified via RPC) and restoring normal transfers.

---

## Architecture & Trust Boundaries

```mermaid
flowchart TB
    subgraph Browser["Browser Client (Untrusted UI / Convenience Layer)"]
        NP["Normal Passkey (WebAuthn P-256)"]
        DP["Duress Passkey (WebAuthn P-256)"]
        RC["Recovery Keypair (Separate G-Account, In-Memory Only)"]
    end

    subgraph Stellar["Stellar Testnet (Authoritative On-Chain Enforcement)"]
        SA["OpenZeppelin Smart Account v0.8.0 (Unmodified)\nRule 0 (Default): [Normal, Duress] + [DuressPolicy]\n(get_context_rules_count == 1)"]
        WV["WebAuthn Verifier (secp256r1)\nCC7E...OM3F"]
        POL["DuressPolicy Contract (Soroban)\nCBNQ...GMXE\n• Default-deny on smart_account self-calls & approve\n• Persistent locked state + TTL extension\n• Timelocked recovery gated by recovery_address"]
        XLM["Native XLM SAC (SEP-41)\nCDLZ...CYSC"]
    end

    NP -->|"preimage-v1 (allowCredentials)"| SA
    DP -->|"preimage-v1 (1-stroop self-transfer / decoy)"| SA
    SA -->|"verify secp256r1"| WV
    SA -->|"__check_auth → enforce()"| POL
    SA -->|"transfer (when unlocked)"| XLM
    RC -->|"request_recovery / complete_recovery\n(strictly method-scoped, no spending rights)"| POL
```

### Core Architectural Properties
- **Unmodified OpenZeppelin `stellar-accounts v0.8.0`:** Zero forks or edits to the smart-account contract.
- **Atomic Dual-Signer Constructor:** Both WebAuthn credentials and `DuressPolicy` are installed atomically in `__constructor`, avoiding `SmartAccountKit.connectWallet()`'s single-signer constructor constraint and eliminating any post-birth window where `add_signer` or `approve` could be abused.
- **On-Chain Default-Deny on Admin Operations:** `DuressPolicy::enforce()` unconditionally rejects `contract == smart_account` (`remove_policy`, `add_context_rule`, `remove_context_rule`, `update_context_rule_*`, `add_signer`, `upgrade`, `execute`), contract deployments, and `approve` even while unlocked.
- **Frontend vs. On-Chain Enforcement:** Disabling transfer buttons in the locked UI is purely a UX convenience; the smart contract itself enforces every transfer, admin, and timelock restriction.
- **Zero-Giveaway UI & Design System:** The frontend uses a custom private-vault editorial fintech design system (`Newsreader`, `IBM Plex Sans`, and `IBM Plex Mono`, custom inline SVG schematics and icons, an interactive 4-stage Security Architecture Explainer, a Verified Testnet Execution Record, skeleton loaders, real transaction lifecycle indicators, live ledger timelock progress, keyboard-accessible dialogs, and responsive layouts verified across `375px` to `1440px`). The main wallet view remains visually neutral when locked; authoritative on-chain lock status, a live 8-step Judge Verification Sequence, and dual Testnet proofs (Core Soroban Vault Freeze Tx + separate HTTP 402 MPP Charge Alert Demo) appear exclusively inside the discreet **Judge Demo Bar -> Inspect Silent Security Log** drawer. Built-in **Terms of Service** and **Privacy Policy** pages are accessible from the site footer.

---

## Technology Stack (Pinned Versions)

| Layer | Package / Tool | Pinned Version |
|---|---|---|
| **Soroban Contract SDK** | `soroban-sdk` | `=28.0.0` |
| **Smart Account Framework** | `stellar-accounts`, `stellar-contract-utils` (OpenZeppelin) | `=0.8.0` |
| **Rust / Stellar CLI** | `rustc` (`x86_64-pc-windows-gnu` + `wasm32v1-none`), `stellar-cli` | `1.100.1` / `30.1.0` |
| **Smart Account JS SDK** | `smart-account-kit`, `smart-account-kit-bindings` | `0.11.1` / `0.6.0` |
| **Stellar JS SDK** | `@stellar/stellar-sdk` | `17.5.0` |
| **Browser WebAuthn** | `@simplewebauthn/browser` | `13.3.0` |
| **MPP Charge Mode Server** | `@stellar/mpp`, `mppx`, `express`, `cors` (`/server`) | `0.7.1` / `0.6.31` / `^5.1.0` |
| **Demo Frontend** | `react`, `react-dom`, `vite`, `@vitejs/plugin-react` (`/app`) | `19.0.0` / `6.3.5` / `4.3.4` |

---

## Testnet Deployment & Verified Evidence (Stellar Testnet Only)

All addresses and transaction hashes below are **Stellar Testnet** (`Test SDF Network ; September 2015`, RPC `https://soroban-testnet.stellar.org`):

| Component | Testnet Identifier |
|---|---|
| **Hardened `DuressPolicy` Contract** | [`CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE`](https://stellar.expert/explorer/testnet/contract/CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE) |
| **Hardened `DuressPolicy` WASM Hash** | `6e7492cb1f3c7e8da4b4d0df979061b8d2ee93606f00910f6312b3f59d5c146a` |
| **OpenZeppelin `v0.8.0` Account WASM Hash** | `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` |
| **WebAuthn Verifier (`secp256r1`)** | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| **Ed25519 Verifier (Judge Demo Mode)** | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |
| **Native XLM SAC (SEP-41)** | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| **Verified Demo Smart Account (Stage 2)** | [`CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP`](https://stellar.expert/explorer/testnet/contract/CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP) |

### Verified Stage 2 End-to-End Testnet Transactions
- **Normal Transfer (5 XLM, Normal Passkey):** [`9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588`](https://stellar.expert/explorer/testnet/tx/9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588) (Ledger `6421822`)
- **Duress Activation (1-stroop XLM SAC Self-Transfer, Duress Passkey):** [`0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220`](https://stellar.expert/explorer/testnet/tx/0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220) (Ledger `6421823`)
- **Recovery Requested (`request_recovery`):** [`ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3`](https://stellar.expert/explorer/testnet/tx/ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3) (Ledger `6421824`)
- **Recovery Completed (`complete_recovery` after 6-ledger timelock):** [`8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd`](https://stellar.expert/explorer/testnet/tx/8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd) (Ledger `6421831`)
- **Post-Recovery Normal Transfer (2 XLM, Normal Passkey):** [`b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa`](https://stellar.expert/explorer/testnet/tx/b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa) (Ledger `6421833`)

### Verified Combined Smart Account + MPP 402 Duress Proofs (See [DEPLOYMENTS.md](DEPLOYMENTS.md))
- **Smart Account:** [`CAKSN75YYTSJCS6ZI3MVGHD7KLGXIAV63DDQLCYFO26B6L2QVUI4YHKD`](https://stellar.expert/explorer/testnet/contract/CAKSN75YYTSJCS6ZI3MVGHD7KLGXIAV63DDQLCYFO26B6L2QVUI4YHKD)
- **1) On-Chain Vault Freeze Tx:** [`b44430644f430575d306815abcf9241dc39ce9385e4f2685e87976912f00acf7`](https://stellar.expert/explorer/testnet/tx/b44430644f430575d306815abcf9241dc39ce9385e4f2685e87976912f00acf7)
- **2) MPP 402 Emergency Dispatch Payment Tx (`0.05 XLM`):** [`745caa35719dc417afb907b748facdc5372039c37462737bfc4f675fe26a9eb7`](https://stellar.expert/explorer/testnet/tx/745caa35719dc417afb907b748facdc5372039c37462737bfc4f675fe26a9eb7)

---

## Screenshots

### Redesigned Interface (Hero, Interactive Explainer, Evidence & Inspector)

| Hero & Dual-Credential Boundary (1440px) | Interactive Architecture Model (Restricted State) |
|---|---|
| ![Welcome Screen](docs/screenshots/01-welcome.png) | ![Interactive Architecture Model](docs/screenshots/11-explainer-restricted.png) |

| Silent Security Inspector & 8-Step Judge Sequence | Verified Testnet Execution Record |
|---|---|
| ![Silent Security Inspector](docs/screenshots/09-inspector-drawer.png) | ![Verified Testnet Execution Record](docs/screenshots/12-evidence-ledger.png) |

| Wallet Creation (Atomic Dual-Passkey Stepper) | Welcome (390px Mobile) |
|---|---|
| ![Wallet Creation Screen](docs/screenshots/02-create-wallet.png) | ![Welcome Mobile](docs/screenshots/08-welcome-mobile.png) |

### Live Testnet Flow Evidence (Stage 2 E2E)

| Unlocked Dashboard (Live RPC) | Duress Activation |
|---|---|
| ![Unlocked Dashboard](docs/screenshots/03-dashboard-unlocked.png) | ![Duress Activation](docs/screenshots/05-duress-activation.png) |

| Locked Account + On-Chain Rejection Proof | Timelocked Recovery |
|---|---|
| ![Locked Dashboard](docs/screenshots/06-dashboard-locked.png) | ![Timelocked Recovery](docs/screenshots/07-recovery-timelock.png) |

---

## Installation & Execution (Windows PowerShell)

### Prerequisites
- **Node.js** `20+` (verified on `v24.14.0`) and `npm.cmd`
- **Rust & Cargo** (`1.100.1+`) with `wasm32v1-none` target
- **Stellar CLI** (`30.1.0+`)
- **Google Chrome** (for automated browser WebAuthn E2E scripts)

### 1. Run the MPP Charge Server & Demo Wallet Locally

```powershell
# Terminal 1: Install & start the MPP Charge Mode server (http://127.0.0.1:3001)
npm.cmd install --prefix server --legacy-peer-deps
node server/index.js

# Terminal 2: Install & start the Vite Demo Wallet (http://localhost:5175)
npm.cmd install --prefix app
npm.cmd run dev --prefix app
```

> Desktop judges without biometric hardware can use the discreet **Judge Demo Bar** at the bottom of the screen (`Unlock Real`, `Unlock Duress`, `Inspect Silent Security Log`, `Reset Demo`) to execute real Stellar Testnet smart-account + HTTP 402 MPP transactions.

### 2. Production Build

```powershell
npm.cmd run build --prefix app
```

### 3. Local Security & Validation Tests (No Network / No Testnet Transactions)

```powershell
# Add Cargo/Stellar CLI to PATH for current session if needed
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

# Run all 32 Soroban security and adversarial unit/integration tests
cargo test --offline

# Build optimized DuressPolicy WASM artifact
stellar contract build --optimize

# Run client-side WebAuthn SPKI & DER validation unit tests
node scripts/test-webauthn-validation.mjs
```

### 4. Live Stellar Testnet E2E Scripts

> **Warning:** The E2E scripts below create ephemeral Testnet accounts via Friendbot, deploy contracts, and submit live Stellar Testnet transactions. Never use Mainnet credentials.

```powershell
# Install script dependencies (once)
npm.cmd install --prefix scripts

# Stage 1A: Live Testnet Ed25519 + Soroban host nonce replay-protection proof
node scripts/testnet-verify.mjs

# Stage 1B: Live real-Chrome WebAuthn harness E2E proof
node scripts/run-browser-webauthn-e2e.mjs

# Stage 2: Full real-Chrome UI E2E + screenshot capture
node scripts/run-stage2-ui-e2e.mjs
```

---

## Security Limitations & Roadmap

DecoyKey is a **Stellar Testnet hackathon MVP** and is **not** production-ready or independently audited. Explicit limitations:

1. **Normal-Passkey Coercion:** If an attacker compels authentication with the Normal Passkey, on-chain logic cannot distinguish coerced from voluntary normal signatures.
2. **Pre-Existing SEP-41 Allowances:** SEP-41 `transfer_from` and `burn_from` check `spender.require_auth()`, not `from.require_auth()`. Allowances created *prior* to `DuressPolicy` installation are not intercepted by `__check_auth` (mitigated for new DecoyKey wallets by atomic constructor installation and unconditional `approve` rejection).
3. **Recovery Credential Loss:** Loss of the single `recovery_address` credential while locked results in permanent lockdown.
4. **Immutable Post-Birth Configuration:** Blocking all `smart_account` self-calls closes admin/upgrade bypasses, meaning signer rotation or upgrades require migrating funds to a new smart account after recovery.
5. **Virtual vs. Physical Authenticators:** Automated browser E2E tests used Chrome's CTAP2 P-256 virtual authenticator; manual testing on physical Touch ID / Face ID / Windows Hello authenticators is still recommended.
6. **Unaudited Software:** Neither `DuressPolicy` nor `smart-account-kit@0.11.1` has undergone an independent third-party security audit.
7. **Network Fees on Zero-Loss Duress:** The 1-stroop XLM SAC self-transfer preserves the smart account's XLM principal (net 0 change), but still consumes Soroban network fees (covered in this Testnet demo by an in-memory Friendbot sponsor; production would use OpenZeppelin Relayer Channels).
8. **Legacy `decoy_checkin` Entry Point:** The deployed `DuressPolicy` contract still exports `decoy_checkin`, which cannot be invoked on-chain due to Soroban contract re-entrancy (`DuressPolicy → smart_account.__check_auth → DuressPolicy::enforce`). The frontend does **not** call `decoy_checkin`; it uses the verified non-reentrant XLM SAC self-transfer.

### Deferred Contract v2 Roadmap (Post-Hackathon)
- Remove unused `decoy_checkin` entry point (`DK-03`).
- Assert `args.len() == 3 && args[0] == smart_account` on duress `transfer` contexts (`DK-04`).
- Add an upper bound on `recovery_delay_ledgers` in `Policy::install` (`DK-07`).
- Support multisig / social-recovery guardian contracts as `recovery_address` and OpenZeppelin Relayer fee sponsorship.
