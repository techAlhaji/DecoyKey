# DecoyKey — Coercion-Resistant Stellar Smart Wallet

**Dual-passkey Stellar smart wallet combining OpenZeppelin `stellar-accounts v0.8.0` + custom Soroban `DuressPolicy` on-chain lockdown with Stellar MPP Charge Mode (`@stellar/mpp` + `mppx` HTTP 402).**

![Stellar Testnet](https://img.shields.io/badge/Stellar-Testnet-000000?style=flat-square&logo=stellar)
![Soroban](https://img.shields.io/badge/Soroban-DuressPolicy-10b981?style=flat-square)
![OpenZeppelin](https://img.shields.io/badge/OpenZeppelin-stellar--accounts%20v0.8.0-e0b04f?style=flat-square)
![@stellar/mpp](https://img.shields.io/badge/%40stellar%2Fmpp-0.7.1-f59e0b?style=flat-square)
![React + Vite](https://img.shields.io/badge/React%2019-Vite%206-111827?style=flat-square&logo=react)
![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8?style=flat-square)

- **Live Wallet UI (Vercel):** https://decoy-key.vercel.app
- **Verified Testnet Deployments & Proofs:** [DEPLOYMENTS.md](./DEPLOYMENTS.md)
- **Hardened `DuressPolicy` Contract:** [`CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE`](https://stellar.expert/explorer/testnet/contract/CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE)

Built for **Stellar Hacks: Full Orbit**.

---

## 1. What It Does & Why It Matters

### The Problem
Passkey-secured smart wallets eliminate seed phrases, but they still fail under physical coercion. Ordinary smart wallets treat every valid unlock identically — once an attacker forces a user to authenticate in person, every asset can be drained or account permissions can be rewritten on the spot.

### The DecoyKey Solution
**DecoyKey** binds **two independently registered WebAuthn P-256 credentials** atomically at construction to a single unmodified OpenZeppelin `stellar-accounts v0.8.0` smart account, governed by a custom Soroban **`DuressPolicy`** contract:

1. **Normal Passkey (Credential A):** Authorizes ordinary outgoing SEP-41 XLM transfers while `locked == false`. Account administration, upgrades, policy removal, and SEP-41 `approve` calls are rejected on-chain even while unlocked.
2. **Duress Passkey (Credential B):** Under coercion, authenticating with the separate duress credential settles a non-reentrant **1-stroop native XLM SAC self-transfer** (`smart_account -> smart_account`, zero principal loss; standard network fees apply) or a bounded decoy transfer (`<= 1 XLM`). Because the transaction succeeds, Soroban permanently commits `locked = true` and `locked_at_ledger` to `DuressPolicy` persistent storage.
3. **Zero-Giveaway UI + On-Chain Rejection:** After duress activates, the main dashboard stays visually calm with zero red banners or giveaways. Any subsequent outgoing transfer — even if signed by the Normal Passkey or submitted directly via Soroban RPC — is rejected on-chain by `DuressPolicy::enforce()` (`HostError: Error(Auth, InvalidAction)`).
4. **Separate HTTP 402 MPP Emergency Dispatch (`@stellar/mpp`):** Alongside the core Soroban lockdown, DecoyKey demonstrates Stellar MPP Charge Mode (`POST /api/duress/dispatch`), paying `0.05 XLM` per emergency alert dispatch via `HTTP 402 Payment Required` with zero external facilitator and logging the verifiable `Payment-Receipt` inside the discreet Silent Security Inspector.
5. **Method-Scoped Timelocked Recovery:** Only a dedicated separate Recovery `G...` address (never registered as a spending signer) can call `request_recovery()` and, after the on-chain ledger timelock elapses (`6` ledgers on Testnet), call `complete_recovery()` to restore normal transfers. Early attempts fail on-chain with `Error(Contract, #13)` (`TimelockNotElapsed`).

> **Important WebAuthn Note:** WebAuthn does **not** identify individual fingers. Normal and duress credentials in DecoyKey are two **independently registered WebAuthn credentials** with distinct `credentialId`s and uncompressed P-256 public keys, explicitly selected at signing time via `allowCredentials`.

---

## 2. Who It Is For (Market Fit)

- **Self-Custody Users & Travelers Holding Meaningful On-Chain Value:** Anyone using passkey smart wallets who needs an enforceable, protocol-level response to physical coercion rather than a fragile frontend-only decoy screen.
- **Stellar & Soroban Smart-Account Builders:** A verified, test-hardened reference implementation combining unmodified OpenZeppelin `stellar-accounts v0.8.0` atomic dual-signer constructors, default-deny Soroban policies (`32/32` adversarial tests), strict WebAuthn SPKI/DER validation (`13/13` tests), and Stellar MPP Charge Mode (`@stellar/mpp`).

---

## 3. Verifiable Stellar Testnet Proof

All contracts and end-to-end transactions below are live on **Stellar Testnet** (`Test SDF Network ; September 2015`, RPC `https://soroban-testnet.stellar.org`) and recorded in [DEPLOYMENTS.md](./DEPLOYMENTS.md):

### Core Deployed Contracts
| Component | Testnet Identifier | Stellar Expert (Testnet) |
| --- | --- | --- |
| **Hardened `DuressPolicy` Contract** | `CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE` | [View Contract](https://stellar.expert/explorer/testnet/contract/CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE) |
| **Hardened `DuressPolicy` WASM Hash** | `6e7492cb1f3c7e8da4b4d0df979061b8d2ee93606f00910f6312b3f59d5c146a` | [Upload Tx](https://stellar.expert/explorer/testnet/tx/195a93e0876b50688ba356c32291e787f18b514de42bf923b9dc4af5c8b59a73) · [Deploy Tx](https://stellar.expert/explorer/testnet/tx/b6ed9c9ddd2a2f2e3f57b095f1196366e26c6ae202cb0626b45924fbf89bc7dc) |
| **OpenZeppelin `v0.8.0` Account WASM Hash** | `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` | Canonical unmodified OZ `v0.8.0` |
| **WebAuthn Verifier (`secp256r1`)** | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` | [View Contract](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| **Ed25519 Verifier (Judge Demo Mode)** | `CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4` | [View Contract](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |
| **Native XLM SAC (SEP-41 / MPP Asset)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [View Token](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

### End-to-End Live Testnet Transactions
| Lifecycle Proof | Transaction / Account Hash | Stellar Expert (Testnet) |
| --- | --- | --- |
| **WebAuthn Demo Smart Account** | `CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP` | [View Account](https://stellar.expert/explorer/testnet/contract/CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP) |
| **Normal Transfer (5 XLM, Normal Passkey)** | `9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588` | [View Tx](https://stellar.expert/explorer/testnet/tx/9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588) |
| **Duress Activation (1-Stroop Self-Transfer)** | `0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220` | [View Tx](https://stellar.expert/explorer/testnet/tx/0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220) |
| **Recovery Requested (`request_recovery`)** | `ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3` | [View Tx](https://stellar.expert/explorer/testnet/tx/ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3) |
| **Recovery Completed (After 6-Ledger Timelock)** | `8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd` | [View Tx](https://stellar.expert/explorer/testnet/tx/8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd) |
| **Post-Recovery Normal Transfer (2 XLM)** | `b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa` | [View Tx](https://stellar.expert/explorer/testnet/tx/b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa) |
| **Combined Vault Freeze + MPP 402 Smart Account** | `CAVJR7Q2MYOMNQJOBXCYNCCYU75JB6BDADMAJ3XOCXIWFYMVJSGGWWXU` | [View Account](https://stellar.expert/explorer/testnet/contract/CAVJR7Q2MYOMNQJOBXCYNCCYU75JB6BDADMAJ3XOCXIWFYMVJSGGWWXU) |
| **1) On-Chain Vault Freeze Tx (Ledger `#6438778`)** | `71786ac2c68d7de813d796418f641f16642876a0b8210266f94aa1b5011b55f9` | [View Freeze Tx](https://stellar.expert/explorer/testnet/tx/71786ac2c68d7de813d796418f641f16642876a0b8210266f94aa1b5011b55f9) |
| **2) MPP 402 Emergency Dispatch Tx (`0.05 XLM`)** | `feb829dc8e7262ab029c3ae4208cdc502b025ff0b233fd76ee038ed674648c72` | [View MPP Tx](https://stellar.expert/explorer/testnet/tx/feb829dc8e7262ab029c3ae4208cdc502b025ff0b233fd76ee038ed674648c72) |

---

## 4. Architecture & Interface

```mermaid
flowchart TB
    subgraph Browser["Browser Client (Zero-Giveaway UI + Convenience Layer)"]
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
    SA -->|"__check_auth -> enforce()"| POL
    SA -->|"transfer (when unlocked)"| XLM
    RC -->|"request_recovery / complete_recovery\n(strictly method-scoped, no spending rights)"| POL
```

### Interface Screenshots
| Hero & Dual-Credential Boundary (1440px) | Interactive Architecture Model (Restricted State) |
| --- | --- |
| ![Welcome Screen](docs/screenshots/01-welcome.png) | ![Interactive Architecture Model](docs/screenshots/11-explainer-restricted.png) |

| Silent Security Inspector & 8-Step Judge Sequence | Verified Testnet Execution Record |
| --- | --- |
| ![Silent Security Inspector](docs/screenshots/09-inspector-drawer.png) | ![Verified Testnet Execution Record](docs/screenshots/12-evidence-ledger.png) |

| Wallet Creation (Atomic Dual-Passkey Stepper) | Welcome (390px Mobile) |
| --- | --- |
| ![Wallet Creation Screen](docs/screenshots/02-create-wallet.png) | ![Welcome Mobile](docs/screenshots/08-welcome-mobile.png) |

---

## 5. Technology Stack & API Endpoints

### Pinned Stack
| Layer | Package / Tool | Pinned Version | Role |
| --- | --- | --- | --- |
| **Soroban Contract SDK** | `soroban-sdk` | `=28.0.0` | `DuressPolicy` contract & 32 unit/adversarial tests |
| **Smart Account Standard** | `stellar-accounts`, `stellar-contract-utils` | `=0.8.0` | Unmodified OpenZeppelin smart account & policy traits |
| **Rust / Stellar CLI** | `rustc` (`wasm32v1-none`), `stellar-cli` | `1.100.1` / `30.1.0` | Contract build & Testnet deployment |
| **Smart Account JS SDK** | `smart-account-kit`, `smart-account-kit-bindings` | `0.11.1` / `0.6.0` | `preimage-v1` auth-entry signing & WebAuthn/Ed25519 signers |
| **Stellar JS SDK** | `@stellar/stellar-sdk` | `17.5.0` | Soroban RPC simulation, assembly, and submission |
| **Browser WebAuthn** | `@simplewebauthn/browser` | `13.3.0` | Dual passkey registration & `allowCredentials` signing |
| **MPP Charge Server** | `@stellar/mpp`, `mppx`, `express`, `cors` (`/server`) | `0.7.1` / `0.6.31` | HTTP 402 `0.05 XLM` emergency duress alert dispatch |
| **Frontend** | `react`, `react-dom`, `vite` (`/app`) | `19.0.0` / `6.3.5` | Editorial fintech UI (`Playfair Display`, `Montserrat`, `JetBrains Mono`) |

### MPP Charge Mode Server Endpoints (`/server`)
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health status, active Testnet recipient/payer public keys, and XLM SAC address |
| `POST` | `/api/duress/dispatch` | Protected by `stellar.charge(...)` (`0.05 XLM`, `HTTP 402 Payment Required` when unpaid) |
| `POST` | `/api/duress/trigger` | Automatically pays the `402` challenge via `@stellar/mpp/charge/client`, records `Payment-Receipt` + tx hash |
| `GET` | `/api/security-log` | Returns recorded Silent Security Log entries (Vault Freeze Tx + MPP 402 Dispatch Tx) |
| `POST` | `/api/security-log/reset` | Clears in-memory session log entries for fresh demo runs |

---

## 6. How to Run Locally

### Prerequisites
- **Node.js `>= 20.0.0`** (verified on `v24.14.0`)
- *(Optional, for Soroban contract tests/builds only)* **Rust `1.100.1+`** (`wasm32v1-none`) and **Stellar CLI `30.1.0+`**

### Step 1: Start the MPP Charge Mode Server (`/server`)
```powershell
npm.cmd install --prefix server --legacy-peer-deps
node server/index.js
```
On startup, the server automatically funds ephemeral Stellar Testnet payer/recipient accounts via Friendbot and listens on `http://127.0.0.1:3001`.

### Step 2: Start the Demo Wallet Frontend (`/app`)
```powershell
npm.cmd install --prefix app
npm.cmd run dev --prefix app
```
Open **http://localhost:5175** in your browser.

> **Desktop Judges Without Biometric Hardware:** Use the discreet **Judge Demo Bar** at the bottom of the screen (`Unlock Real`, `Unlock Duress`, `Inspect Silent Security Log`, `Reset Demo`) to deploy and exercise a real OpenZeppelin `v0.8.0` smart account + `DuressPolicy` + HTTP 402 MPP Charge flow on Stellar Testnet with zero mocks.

### Step 3: Verification & Test Commands
```powershell
# Production frontend build
npm.cmd run build --prefix app

# 32 Soroban security & adversarial contract tests (offline)
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
cargo test --offline

# 13 client-side WebAuthn SPKI & DER validation unit tests
node scripts/test-webauthn-validation.mjs
```

### Required Environment Variables
See [`app/.env.example`](./app/.env.example) and [`server/.env.example`](./server/.env.example):
- **`/app`:** All Stellar Testnet RPC, verifier, XLM SAC, and `DuressPolicy` contract defaults are preconfigured in `app/src/config.js`. Set `VITE_MPP_SERVER_URL` in Vercel if connecting to a hosted `/server` deployment.
- **`/server`:** Optional `PORT` (default `3001`), `CORS_ORIGIN`, and `MPP_SECRET_KEY` (auto-generated on startup for Testnet demos).

---

## 7. What Is Unfinished / Security Limitations & Hackathon Scope

In the spirit of transparent engineering for **Stellar Hacks: Full Orbit**, DecoyKey is a **Stellar Testnet demonstration** and is **not** production-ready or independently audited:

- **Normal-Passkey Coercion:** If an attacker compels authentication with the Normal Passkey, on-chain logic cannot distinguish coerced from voluntary normal signatures.
- **Pre-Existing SEP-41 Allowances:** SEP-41 `transfer_from` / `burn_from` check `spender.require_auth()`, not `from.require_auth()`. Allowances created *prior* to `DuressPolicy` installation are not intercepted by `__check_auth` (mitigated for DecoyKey wallets by atomic constructor installation and unconditional `approve` rejection).
- **Single Recovery Key Custody:** Loss of the configured `recovery_address` credential while locked results in permanent lockdown. Post-hackathon roadmap replaces the single `G-address` with a multisig / social-recovery guardian contract.
- **Immutable Post-Birth Configuration:** Blocking all `smart_account` self-calls closes admin and upgrade bypasses, meaning signer rotation requires migrating funds to a new smart account after recovery.
- **Network Fees on Zero-Loss Duress:** The 1-stroop XLM SAC self-transfer preserves XLM principal (net 0 principal loss) but still consumes Soroban network fees (covered in this Testnet demo by an ephemeral Friendbot sponsor; production would use OpenZeppelin Relayer Channels).
- **Hosted MPP Server:** On the Vercel frontend (`https://decoy-key.vercel.app/`), core Soroban smart-account operations run directly against Stellar Testnet RPC; live HTTP 402 MPP alert dispatches require either running `node server/index.js` locally or setting `VITE_MPP_SERVER_URL` to a hosted `/server` URL.
- **Legacy `decoy_checkin` Entry Point (Deferred Contract v2):** The deployed `DuressPolicy` contract still exports `decoy_checkin`, which cannot be called on-chain due to Soroban contract re-entrancy. The frontend exclusively uses the verified non-reentrant XLM SAC self-transfer; removing `decoy_checkin` (`DK-03`), asserting transfer arg length (`DK-04`), and bounding `recovery_delay_ledgers` (`DK-07`) are queued for Contract v2.

---

## 8. License

MIT
