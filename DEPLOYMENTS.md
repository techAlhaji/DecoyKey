# DecoyKey — Verified Stellar Testnet Deployments & Transaction Proofs

All contracts and transactions listed below are live and publicly verifiable on **Stellar Testnet** (`Test SDF Network ; September 2015`, RPC `https://soroban-testnet.stellar.org`).

---

## Core Testnet Contracts

| Component | Testnet Contract ID / WASM Hash | Stellar Expert |
|---|---|---|
| **Hardened `DuressPolicy` Contract** | `CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE` | [View Contract](https://stellar.expert/explorer/testnet/contract/CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE) |
| **Hardened `DuressPolicy` WASM Hash** | `6e7492cb1f3c7e8da4b4d0df979061b8d2ee93606f00910f6312b3f59d5c146a` | [Upload Tx](https://stellar.expert/explorer/testnet/tx/195a93e0876b50688ba356c32291e787f18b514de42bf923b9dc4af5c8b59a73) · [Deploy Tx](https://stellar.expert/explorer/testnet/tx/b6ed9c9ddd2a2f2e3f57b095f1196366e26c6ae202cb0626b45924fbf89bc7dc) |
| **OpenZeppelin `stellar-accounts v0.8.0` WASM Hash** | `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` | Unmodified canonical OZ `v0.8.0` |
| **WebAuthn Verifier (`secp256r1`)** | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` | [View Contract](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| **Ed25519 Verifier (Judge Demo Mode)** | `CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4` | [View Contract](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |
| **Native XLM SAC (SEP-41 / MPP Currency)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [View Contract](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

---

## Verified End-to-End Proofs

### 1. Real Browser WebAuthn Dual-Passkey Lifecycle (Stage 2)
- **Smart Account:** [`CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP`](https://stellar.expert/explorer/testnet/contract/CDN65B3PU6BQABX2EDLKZHXA7DZ547LLNCCPCWLH5L3R2JUG7X5WRCLP)
- **Normal Transfer (5 XLM, Normal Passkey):** [`9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588`](https://stellar.expert/explorer/testnet/tx/9ed51034a91e2f962f3d5e280c04aa6c335a59af69825b058188a34ee8689588)
- **Duress Activation (1-stroop XLM SAC Self-Transfer, Duress Passkey):** [`0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220`](https://stellar.expert/explorer/testnet/tx/0997a191cccf3a1012a173e8c96fce72ef4196082b366dbb555c3ed2b0d6b220)
- **Recovery Requested (`request_recovery`):** [`ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3`](https://stellar.expert/explorer/testnet/tx/ac8d6f498d306dd2c7cf03866f13f9e22208e52758fb7604b439d72b34e796a3)
- **Recovery Completed (`complete_recovery` after 6-ledger timelock):** [`8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd`](https://stellar.expert/explorer/testnet/tx/8a890bd9c3d4dbe0ea93563d3342eaa40edcdd62892ff142fbbc7db4c02c25bd)
- **Post-Recovery Normal Transfer (2 XLM, Normal Passkey):** [`b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa`](https://stellar.expert/explorer/testnet/tx/b129a2ff1441a997fec107899e3896ec54e5c0b63a0dd287cec08b5f66d370fa)

### 2. Combined Smart Account + MPP Charge Mode (HTTP 402) Duress Flow
- **Smart Account:** [`CAKSN75YYTSJCS6ZI3MVGHD7KLGXIAV63DDQLCYFO26B6L2QVUI4YHKD`](https://stellar.expert/explorer/testnet/contract/CAKSN75YYTSJCS6ZI3MVGHD7KLGXIAV63DDQLCYFO26B6L2QVUI4YHKD)
- **1) On-Chain Vault Freeze Tx (`DuressPolicy::enforce` → `locked = true`):** [`b44430644f430575d306815abcf9241dc39ce9385e4f2685e87976912f00acf7`](https://stellar.expert/explorer/testnet/tx/b44430644f430575d306815abcf9241dc39ce9385e4f2685e87976912f00acf7)
- **2) MPP 402 Emergency Dispatch Payment Tx (`0.05 XLM` via `@stellar/mpp` Charge Mode):** [`745caa35719dc417afb907b748facdc5372039c37462737bfc4f675fe26a9eb7`](https://stellar.expert/explorer/testnet/tx/745caa35719dc417afb907b748facdc5372039c37462737bfc4f675fe26a9eb7)
