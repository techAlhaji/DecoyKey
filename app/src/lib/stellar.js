import { Buffer } from "buffer";
import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Server, Api, assembleTransaction } from "@stellar/stellar-sdk/rpc";
import {
  createWebAuthnSigner,
  signerToScVal,
  signAuthEntryWithSigners,
} from "smart-account-kit";
import { CONFIG } from "../config.js";
import {
  base64UrlToBytes,
  hexToBytes,
  makeWebAuthnAuthDigestSigner,
} from "./webauthn.js";

const rpc = new Server(CONFIG.rpcUrl);
const STROOPS_PER_XLM = 10_000_000n;

// In-memory-only Testnet fee sponsor (contract accounts cannot pay XLM gas directly).
// Never persisted to localStorage or exposed to the UI.
let sessionSponsorKp = null;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await sleep(1500 * (i + 1));
    }
  }
  throw lastErr;
}

export function xlmToStroops(xlmStr) {
  const cleaned = String(xlmStr).trim();
  if (!/^\d+(\.\d{1,7})?$/.test(cleaned)) {
    throw new Error("Enter a valid positive XLM amount (up to 7 decimal places).");
  }
  const [whole, frac = ""] = cleaned.split(".");
  const paddedFrac = frac.padEnd(7, "0");
  const stroops = BigInt(whole) * STROOPS_PER_XLM + BigInt(paddedFrac);
  if (stroops <= 0n) {
    throw new Error("Amount must be greater than 0 XLM.");
  }
  return stroops;
}

export function stroopsToXlmString(stroops) {
  const n = BigInt(stroops);
  const whole = n / STROOPS_PER_XLM;
  const frac = (n % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function isValidStellarAddress(addr) {
  if (!addr || typeof addr !== "string") return false;
  return (
    StrKey.isValidEd25519PublicKey(addr.trim()) ||
    StrKey.isValidContract(addr.trim())
  );
}

export function isValidGAddress(addr) {
  return typeof addr === "string" && StrKey.isValidEd25519PublicKey(addr.trim());
}

export async function fundTestnetFriendbot(publicKey) {
  const res = await fetch(
    `${CONFIG.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Testnet Friendbot failed (${res.status}): ${text}`);
  }
}

/**
 * Generates an ephemeral Testnet-only Recovery keypair and funds it via Friendbot
 * so it can pay fees when submitting request_recovery / complete_recovery.
 */
export async function generateFundedTestnetRecoveryKeypair() {
  const kp = Keypair.random();
  await fundTestnetFriendbot(kp.publicKey());
  return {
    publicKey: kp.publicKey(),
    secret: kp.secret(),
  };
}

async function getSessionSponsor() {
  if (!sessionSponsorKp) {
    const kp = Keypair.random();
    await fundTestnetFriendbot(kp.publicKey());
    sessionSponsorKp = kp;
  }
  return sessionSponsorKp;
}

async function submitAndWait(tx) {
  const sendRes = await withRetry(() => rpc.sendTransaction(tx));
  if (sendRes.status === "ERROR") {
    throw new Error(
      `Network rejected transaction: ${sendRes.errorResult?.toXDR?.("base64") || JSON.stringify(sendRes)}`
    );
  }
  const hash = sendRes.hash;
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    const txRes = await withRetry(() => rpc.getTransaction(hash));
    if (txRes.status === Api.GetTransactionStatus.SUCCESS) {
      return { hash, txRes };
    }
    if (txRes.status === Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction ${hash} failed on-chain.`);
    }
  }
  throw new Error(`Timed out waiting for transaction ${hash} confirmation.`);
}

async function runKeypairOp(kp, operation) {
  const acct = await withRetry(() => rpc.getAccount(kp.publicKey()));
  const tx = new TransactionBuilder(acct, {
    fee: BASE_FEE,
    networkPassphrase: CONFIG.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const prepared = await withRetry(() => rpc.prepareTransaction(tx));
  prepared.sign(kp);
  return submitAndWait(prepared);
}

function makeDuressInstallParamsScVal({
  normalSignerScVal,
  duressSignerScVal,
  recoveryAddress,
  decoyCapStroops,
  recoveryDelayLedgers,
}) {
  const entries = [
    ["decoy_cap", nativeToScVal(BigInt(decoyCapStroops), { type: "i128" })],
    ["duress_signer", duressSignerScVal],
    ["normal_signer", normalSignerScVal],
    ["recovery_address", new Address(recoveryAddress).toScVal()],
    [
      "recovery_delay_ledgers",
      nativeToScVal(Number(recoveryDelayLedgers), { type: "u32" }),
    ],
  ].sort(([a], [b]) => a.localeCompare(b));

  return xdr.ScVal.scvMap(
    entries.map(
      ([k, v]) =>
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol(k),
          val: v,
        })
    )
  );
}

/**
 * Atomically deploy an unmodified OpenZeppelin v0.8.0 Smart Account with:
 *   Rule 0 (Default): [NormalWebAuthnSigner, DuressWebAuthnSigner] + [DuressPolicy]
 * Then fund it with 50 Testnet XLM and verify on-chain DuressPolicy state via RPC.
 */
export async function deployProtectedWallet({
  normalCred,
  duressCred,
  recoveryAddress,
  decoyCapXlm = CONFIG.defaultDecoyCapXlm,
  recoveryDelayLedgers = CONFIG.defaultRecoveryDelayLedgers,
  onProgress,
}) {
  if (!normalCred?.credentialId || !duressCred?.credentialId) {
    throw new Error("Both Normal and Duress passkeys must be registered first.");
  }
  if (normalCred.credentialId === duressCred.credentialId) {
    throw new Error(
      "Normal and Duress credentials must be distinct passkeys."
    );
  }
  if (!isValidGAddress(recoveryAddress)) {
    throw new Error("Recovery address must be a valid Stellar G-address.");
  }

  onProgress?.("Initializing Testnet fee sponsor…");
  const sponsor = await getSessionSponsor();

  const normalSignerObj = createWebAuthnSigner(
    CONFIG.webauthnVerifierAddress,
    hexToBytes(normalCred.publicKeyHex),
    normalCred.credentialId
  );
  const duressSignerObj = createWebAuthnSigner(
    CONFIG.webauthnVerifierAddress,
    hexToBytes(duressCred.publicKeyHex),
    duressCred.credentialId
  );

  const normalSignerScVal = signerToScVal(normalSignerObj);
  const duressSignerScVal = signerToScVal(duressSignerObj);

  const installParamsScVal = makeDuressInstallParamsScVal({
    normalSignerScVal,
    duressSignerScVal,
    recoveryAddress: recoveryAddress.trim(),
    decoyCapStroops: xlmToStroops(String(decoyCapXlm)),
    recoveryDelayLedgers,
  });

  const signersVec = xdr.ScVal.scvVec([normalSignerScVal, duressSignerScVal]);
  const policiesMap = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: new Address(CONFIG.duressPolicyAddress).toScVal(),
      val: installParamsScVal,
    }),
  ]);

  const salt = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      base64UrlToBytes(normalCred.credentialId)
    )
  );

  onProgress?.("Deploying OpenZeppelin v0.8.0 smart account with DuressPolicy…");
  const deployRes = await runKeypairOp(
    sponsor,
    Operation.createCustomContract({
      address: new Address(sponsor.publicKey()),
      wasmHash: Buffer.from(CONFIG.accountWasmHash, "hex"),
      salt: Buffer.from(salt),
      constructorArgs: [signersVec, policiesMap],
    })
  );
  const contractId = scValToNative(deployRes.txRes.returnValue);

  onProgress?.("Funding smart account with 50 Testnet XLM…");
  const xlmContract = new Contract(CONFIG.nativeTokenContract);
  const fundRes = await runKeypairOp(
    sponsor,
    xlmContract.call(
      "transfer",
      new Address(sponsor.publicKey()).toScVal(),
      new Address(contractId).toScVal(),
      nativeToScVal(50n * STROOPS_PER_XLM, { type: "i128" })
    )
  );

  onProgress?.("Verifying on-chain policy installation via RPC…");
  const snapshot = await fetchWalletSnapshot(contractId);
  if (snapshot.policyState.locked !== false) {
    throw new Error("Unexpected initial policy state on-chain.");
  }

  return {
    contractId,
    deployTx: deployRes.hash,
    fundTx: fundRes.hash,
    snapshot,
  };
}

/**
 * Query live on-chain balance, DuressPolicy::get_state, and latest ledger from Stellar Testnet RPC.
 */
export async function fetchWalletSnapshot(contractId) {
  const sponsor = await getSessionSponsor();
  const acct = await withRetry(() => rpc.getAccount(sponsor.publicKey()));
  const latestLedger = (await withRetry(() => rpc.getLatestLedger())).sequence;

  const xlmContract = new Contract(CONFIG.nativeTokenContract);
  const balTx = new TransactionBuilder(acct, {
    fee: BASE_FEE,
    networkPassphrase: CONFIG.networkPassphrase,
  })
    .addOperation(
      xlmContract.call("balance", new Address(contractId).toScVal())
    )
    .setTimeout(30)
    .build();

  const policyContract = new Contract(CONFIG.duressPolicyAddress);
  const acct2 = await withRetry(() => rpc.getAccount(sponsor.publicKey()));
  const stateTx = new TransactionBuilder(acct2, {
    fee: BASE_FEE,
    networkPassphrase: CONFIG.networkPassphrase,
  })
    .addOperation(
      policyContract.call("get_state", new Address(contractId).toScVal())
    )
    .setTimeout(30)
    .build();

  const [balSim, stateSim] = await Promise.all([
    withRetry(() => rpc.simulateTransaction(balTx)),
    withRetry(() => rpc.simulateTransaction(stateTx)),
  ]);

  if (Api.isSimulationError(balSim)) {
    throw new Error(`Failed to read XLM balance: ${balSim.error}`);
  }
  if (Api.isSimulationError(stateSim)) {
    throw new Error(
      `Failed to read DuressPolicy state (is this a DecoyKey wallet?): ${stateSim.error}`
    );
  }

  const balanceStroops = BigInt(scValToNative(balSim.result.retval));
  const rawState = scValToNative(stateSim.result.retval);

  return {
    contractId,
    balanceStroops,
    balanceXlm: stroopsToXlmString(balanceStroops),
    latestLedger,
    policyState: {
      contextRuleId: Number(rawState.context_rule_id),
      recoveryAddress: String(rawState.recovery_address),
      decoyCapStroops: BigInt(rawState.decoy_cap),
      decoyCapXlm: stroopsToXlmString(rawState.decoy_cap),
      recoveryDelayLedgers: Number(rawState.recovery_delay_ledgers),
      locked: Boolean(rawState.locked),
      lockedAtLedger: Number(rawState.locked_at_ledger),
      recoveryRequestedAt:
        rawState.recovery_requested_at != null
          ? Number(rawState.recovery_requested_at)
          : null,
    },
  };
}

/**
 * Core WebAuthn smart-account execution helper using smart-account-kit@0.11.1
 * `signAuthEntryWithSigners` (preimage-v1, contextRuleIds: [0]) with explicit credential selection.
 */
async function executeSmartAccountWebAuthnOp({ operation, cred }) {
  const sponsor = await getSessionSponsor();
  const acct1 = await withRetry(() => rpc.getAccount(sponsor.publicKey()));
  const baseTx = new TransactionBuilder(acct1, {
    fee: BASE_FEE,
    networkPassphrase: CONFIG.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();

  const sim1 = await withRetry(() => rpc.simulateTransaction(baseTx));
  if (Api.isSimulationError(sim1)) {
    throw new Error(`Pre-sign simulation failed: ${sim1.error}`);
  }
  const rawAuth = sim1.result?.auth || [];
  if (rawAuth.length === 0) {
    throw new Error("Expected smart-account authorization entry from RPC.");
  }

  const latestLedger = (await withRetry(() => rpc.getLatestLedger())).sequence;
  const expiration = latestLedger + 120;

  const webauthnSigner = makeWebAuthnAuthDigestSigner(cred);
  const signedEntry = await signAuthEntryWithSigners(
    rawAuth[0],
    [webauthnSigner],
    {
      networkPassphrase: CONFIG.networkPassphrase,
      authDigestScheme: "preimage-v1",
      contextRuleIds: [0],
      expiration,
    }
  );

  const signedOp = Operation.invokeHostFunction({
    func: operation.body.value.hostFunction,
    auth: [signedEntry],
  });

  const acct2 = await withRetry(() => rpc.getAccount(sponsor.publicKey()));
  const txWithAuth = new TransactionBuilder(acct2, {
    fee: BASE_FEE,
    networkPassphrase: CONFIG.networkPassphrase,
  })
    .addOperation(signedOp)
    .setTimeout(60)
    .build();

  const sim2 = await withRetry(() => rpc.simulateTransaction(txWithAuth));
  if (Api.isSimulationError(sim2)) {
    const err = new Error(sim2.error);
    err.onChainRejected = true;
    throw err;
  }

  const assembled = assembleTransaction(txWithAuth, sim2).build();
  assembled.sign(sponsor);
  const { hash } = await submitAndWait(assembled);
  return { hash };
}

export async function executeNormalTransfer({
  contractId,
  normalCred,
  recipient,
  amountXlm,
}) {
  if (!isValidStellarAddress(recipient)) {
    throw new Error("Recipient must be a valid Stellar G-address or C-address.");
  }
  const stroops = xlmToStroops(amountXlm);
  const xlmContract = new Contract(CONFIG.nativeTokenContract);
  const op = xlmContract.call(
    "transfer",
    new Address(contractId).toScVal(),
    new Address(recipient.trim()).toScVal(),
    nativeToScVal(stroops, { type: "i128" })
  );
  return executeSmartAccountWebAuthnOp({ operation: op, cred: normalCred });
}

/**
 * Activate duress mode using the separately registered Duress passkey.
 * Uses SEP-41 native XLM SAC `transfer` (never re-enters DuressPolicy):
 * - "zero_loss": 1-stroop self-transfer (smart_account -> smart_account, 0 net XLM loss)
 * - "decoy_transfer": bounded decoy transfer (<= decoy_cap) to a specified recipient
 */
export async function executeDuressActivation({
  contractId,
  duressCred,
  mode = "zero_loss",
  recipient = "",
  decoyAmountXlm = "1",
}) {
  const xlmContract = new Contract(CONFIG.nativeTokenContract);
  let op;
  if (mode === "decoy_transfer") {
    if (!isValidStellarAddress(recipient)) {
      throw new Error("Enter a valid Stellar recipient for the decoy transfer.");
    }
    const stroops = xlmToStroops(decoyAmountXlm);
    op = xlmContract.call(
      "transfer",
      new Address(contractId).toScVal(),
      new Address(recipient.trim()).toScVal(),
      nativeToScVal(stroops, { type: "i128" })
    );
  } else {
    // Zero-loss 1-stroop self-transfer avoids Soroban contract re-entrancy into DuressPolicy.
    op = xlmContract.call(
      "transfer",
      new Address(contractId).toScVal(),
      new Address(contractId).toScVal(),
      nativeToScVal(1n, { type: "i128" })
    );
  }

  const { hash } = await executeSmartAccountWebAuthnOp({
    operation: op,
    cred: duressCred,
  });

  // Always verify locked=true from live RPC after settlement.
  const snapshot = await fetchWalletSnapshot(contractId);
  if (!snapshot.policyState.locked) {
    throw new Error(
      "Transaction settled, but on-chain DuressPolicy::get_state did not report locked=true."
    );
  }
  return { hash, snapshot };
}

function parseRecoveryKeypair(recoverySecret, expectedPublicKey) {
  let kp;
  try {
    kp = Keypair.fromSecret(recoverySecret.trim());
  } catch {
    throw new Error("Invalid Stellar secret key format (expected S…).");
  }
  if (expectedPublicKey && kp.publicKey() !== expectedPublicKey) {
    throw new Error(
      `Recovery secret does not match the on-chain recovery address (${expectedPublicKey}).`
    );
  }
  return kp;
}

export async function requestOnChainRecovery({
  contractId,
  recoverySecret,
  expectedRecoveryAddress,
}) {
  const kp = parseRecoveryKeypair(recoverySecret, expectedRecoveryAddress);
  const policyContract = new Contract(CONFIG.duressPolicyAddress);
  const { hash } = await runKeypairOp(
    kp,
    policyContract.call("request_recovery", new Address(contractId).toScVal())
  );
  const snapshot = await fetchWalletSnapshot(contractId);
  return { hash, snapshot };
}

export async function completeOnChainRecovery({
  contractId,
  recoverySecret,
  expectedRecoveryAddress,
}) {
  const kp = parseRecoveryKeypair(recoverySecret, expectedRecoveryAddress);
  const policyContract = new Contract(CONFIG.duressPolicyAddress);
  const { hash } = await runKeypairOp(
    kp,
    policyContract.call("complete_recovery", new Address(contractId).toScVal())
  );
  const snapshot = await fetchWalletSnapshot(contractId);
  return { hash, snapshot };
}

export async function getLatestTestnetLedger() {
  return (await withRetry(() => rpc.getLatestLedger())).sequence;
}
