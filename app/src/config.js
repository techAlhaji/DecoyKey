import { Networks } from "@stellar/stellar-sdk";

export const CONFIG = {
  rpcUrl:
    import.meta.env.VITE_RPC_URL || "https://soroban-testnet.stellar.org",
  friendbotUrl:
    import.meta.env.VITE_FRIENDBOT_URL || "https://friendbot.stellar.org",
  networkPassphrase:
    import.meta.env.VITE_NETWORK_PASSPHRASE || Networks.TESTNET,
  accountWasmHash:
    import.meta.env.VITE_ACCOUNT_WASM_HASH ||
    "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress:
    import.meta.env.VITE_WEBAUTHN_VERIFIER_ADDRESS ||
    "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  nativeTokenContract:
    import.meta.env.VITE_NATIVE_TOKEN_CONTRACT ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  duressPolicyAddress:
    import.meta.env.VITE_DURESS_POLICY_ADDRESS ||
    "CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE",
  explorerBase:
    import.meta.env.VITE_EXPLORER_BASE ||
    "https://stellar.expert/explorer/testnet",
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
