const WALLET_KEY = "decoykey_demo_wallet_v1";
const TX_HISTORY_KEY = "decoykey_demo_txs_v1";

/**
 * Persist ONLY public wallet metadata (never private keys or recovery secrets).
 * Shape: { contractId, normalCred: { credentialId, publicKeyHex }, duressCred: { credentialId, publicKeyHex }, recoveryAddress, createdAt }
 */
export function saveWalletSession(wallet) {
  localStorage.setItem(WALLET_KEY, JSON.stringify(wallet));
}

export function loadWalletSession() {
  try {
    const raw = localStorage.getItem(WALLET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed?.contractId ||
      !parsed?.normalCred?.credentialId ||
      !parsed?.duressCred?.credentialId
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearWalletSession() {
  localStorage.removeItem(WALLET_KEY);
}

/**
 * Append a real on-chain transaction record (confirmed settled or confirmed rejected by RPC).
 */
export function appendTxRecord(contractId, record) {
  const all = loadAllTxRecords();
  const list = all[contractId] || [];
  all[contractId] = [
    { ...record, timestamp: record.timestamp || new Date().toISOString() },
    ...list,
  ].slice(0, 50);
  localStorage.setItem(TX_HISTORY_KEY, JSON.stringify(all));
  return all[contractId];
}

export function loadTxRecords(contractId) {
  const all = loadAllTxRecords();
  return all[contractId] || [];
}

function loadAllTxRecords() {
  try {
    const raw = localStorage.getItem(TX_HISTORY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
