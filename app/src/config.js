import { Networks } from "@stellar/stellar-sdk";

const env = import.meta.env || {};

export const CONFIG = {
  rpcUrl: env.VITE_RPC_URL || "https://soroban-testnet.stellar.org",
  friendbotUrl: env.VITE_FRIENDBOT_URL || "https://friendbot.stellar.org",
  networkPassphrase: env.VITE_NETWORK_PASSPHRASE || Networks.TESTNET,
  accountWasmHash:
    env.VITE_ACCOUNT_WASM_HASH ||
    "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress:
    env.VITE_WEBAUTHN_VERIFIER_ADDRESS ||
    "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  ed25519VerifierAddress:
    env.VITE_ED25519_VERIFIER_ADDRESS ||
    "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4",
  nativeTokenContract:
    env.VITE_NATIVE_TOKEN_CONTRACT ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  duressPolicyAddress:
    env.VITE_DURESS_POLICY_ADDRESS ||
    "CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE",
  mppServerUrl: env.VITE_MPP_SERVER_URL || "http://127.0.0.1:3001",
  explorerBase:
    env.VITE_EXPLORER_BASE || "https://stellar.expert/explorer/testnet",
  defaultDecoyCapXlm: 1,
  defaultRecoveryDelayLedgers: 6, // ~30s for Testnet demo
};

export function explorerTxUrl(hash) {
  return `${CONFIG.explorerBase}/tx/${hash}`;
}

export function explorerContractUrl(contractId) {
  return `${CONFIG.explorerBase}/contract/${contractId}`;
}

export function truncateMiddle(str, start = 6, end = 6) {
  if (!str || str.length <= start + end + 3) return str || "";
  return `${str.slice(0, start)}…${str.slice(-end)}`;
}
