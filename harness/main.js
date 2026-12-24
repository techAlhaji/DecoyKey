import { Buffer } from "buffer";
globalThis.Buffer = Buffer;

import { startRegistration, startAuthentication } from "@simplewebauthn/browser";
import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Server, Api, assembleTransaction } from "@stellar/stellar-sdk/rpc";
import {
  LocalStorageAdapter,
  createWebAuthnSigner,
  signerToScVal,
  signAuthEntryWithSigners,
  computeEntryAuthDigest,
  generateChallenge,
} from "smart-account-kit";

// Verified Stellar Testnet constants (OZ stellar-accounts v0.8.0 + hardened Stage 1B DuressPolicy)
const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
const NETWORK_PASSPHRASE = Networks.TESTNET;
const ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const WEBAUTHN_VERIFIER_ADDRESS =
  "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const NATIVE_XLM_SAC =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const HARDENED_DURESS_POLICY_ID =
  "CBNQROQRGBU5KYWFVHDCDQ3D4GB5IAXQGFAALIJDSJZXZBJJV3CXGMXE";

const CRED_STORE_KEY = "decoykey_stage1b_credentials";
const rpc = new Server(RPC_URL);

const logEl = document.getElementById("log");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");

const state = {
  normalCred: null,
  duressCred: null,
  sponsorKp: null,
  recoveryKp: null,
  recipientKp: null,
  smartAccountId: null,
  kit: null,
  storage: null,
  results: {
    policyId: HARDENED_DURESS_POLICY_ID,
    webauthnVerifier: WEBAUTHN_VERIFIER_ADDRESS,
    accountWasmHash: ACCOUNT_WASM_HASH,
    steps: {},
  },
};

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  logEl.textContent += line;
  console.log(msg);
  resultsEl.textContent = JSON.stringify(state.results, null, 2);
}

function setStatus(text, ok = true) {
  statusEl.textContent = text;
  statusEl.className = ok ? "pass" : "fail";
}

function base64UrlToBytes(b64u) {
  const pad = "=".repeat((4 - (b64u.length % 4)) % 4);
  const b64 = (b64u + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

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
      if (i < attempts - 1) await sleep(2000 * (i + 1));
    }
  }
  throw lastErr;
}

function saveCredentials() {
  localStorage.setItem(
    CRED_STORE_KEY,
    JSON.stringify({
      normal: state.normalCred,
      duress: state.duressCred,
    })
  );
}

function loadCredentials() {
  const raw = localStorage.getItem(CRED_STORE_KEY);
  return raw ? JSON.parse(raw) : null;
}

/**
 * Extract 65-byte uncompressed secp256r1 public key (0x04 || X || Y) from
 * WebAuthn RegistrationResponseJSON.response.publicKey (SPKI DER base64url).
 */
function extractUncompressedP256PublicKey(regResp) {
  const spkiB64u = regResp.response.publicKey;
  if (!spkiB64u) {
    throw new Error("Browser WebAuthn response did not include SPKI publicKey");
  }
  const spki = base64UrlToBytes(spkiB64u);
  const pub65 = spki.slice(spki.length - 65);
  if (pub65.length !== 65 || pub65[0] !== 0x04) {
    throw new Error(`Invalid secp256r1 public key prefix/length: len=${pub65.length}, p0=${pub65[0]}`);
  }
  return pub65;
}

async function registerPasskey(label, excludeCredentialIds = []) {
  const challenge = generateChallenge();
  const userIdBytes = crypto.getRandomValues(new Uint8Array(16));
  const userIdB64u = btoa(String.fromCharCode(...userIdBytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const regResp = await startRegistration({
    optionsJSON: {
      challenge,
      rp: { name: "DecoyKey Stage 1B Harness", id: window.location.hostname },
      user: {
        id: userIdB64u,
        name: `${label}@decoykey.local`,
        displayName: `DecoyKey ${label}`,
      },
      pubKeyCredParams: [{ alg: -7, type: "public-key" }], // ES256 (secp256r1)
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      excludeCredentials: excludeCredentialIds.map((id) => ({
        id,
        type: "public-key",
      })),
      timeout: 60000,
    },
  });

  const pub65 = extractUncompressedP256PublicKey(regResp);
  return {
    credentialId: regResp.id,
    publicKeyHex: bytesToHex(pub65),
  };
}

async function fundFriendbot(publicKey) {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot failed: ${res.status}`);
}

async function submitAndWait(tx) {
  const sendRes = await withRetry(() => rpc.sendTransaction(tx));
  if (sendRes.status === "ERROR") {
    throw new Error(`sendTransaction ERROR: ${JSON.stringify(sendRes)}`);
  }
  const hash = sendRes.hash;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    const txRes = await withRetry(() => rpc.getTransaction(hash));
    if (txRes.status === Api.GetTransactionStatus.SUCCESS) {
      return { hash, txRes };
    }
    if (txRes.status === Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction ${hash} FAILED on-chain`);
    }
  }
  throw new Error(`Timed out waiting for tx ${hash}`);
}

async function runSponsorOp(kp, operation) {
  const acct = await withRetry(() => rpc.getAccount(kp.publicKey()));
  const tx = new TransactionBuilder(acct, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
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
  decoyCap,
  recoveryDelayLedgers,
}) {
  const entries = [
    ["decoy_cap", nativeToScVal(BigInt(decoyCap), { type: "i128" })],
    ["duress_signer", duressSignerScVal],
    ["normal_signer", normalSignerScVal],
    ["recovery_address", new Address(recoveryAddress).toScVal()],
    ["recovery_delay_ledgers", nativeToScVal(recoveryDelayLedgers, { type: "u32" })],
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

function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// P-256 curve order N and N/2 for low-S normalization required by Soroban secp256r1_verify
const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_HALF_N = P256_N >> 1n;

function derToCompactLowS(der) {
  let offset = 2; // skip 0x30 <len>
  if (der[offset++] !== 0x02) throw new Error("Invalid DER r tag");
  const rLen = der[offset++];
  const rBytes = der.slice(offset, offset + rLen);
  offset += rLen;
  if (der[offset++] !== 0x02) throw new Error("Invalid DER s tag");
  const sLen = der[offset++];
  const sBytes = der.slice(offset, offset + sLen);

  let r = 0n;
  for (const b of rBytes) r = (r << 8n) | BigInt(b);
  let s = 0n;
  for (const b of sBytes) s = (s << 8n) | BigInt(b);
  if (s > P256_HALF_N) s = P256_N - s;

  const out = new Uint8Array(64);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(r & 0xffn);
    r >>= 8n;
  }
  for (let i = 63; i >= 32; i--) {
    out[i] = Number(s & 0xffn);
    s >>= 8n;
  }
  return out;
}

/**
 * Real browser WebAuthn AuthDigestSigner compatible with smart-account-kit@0.11.1
 * `signAuthEntryWithSigners` (preimage-v1) and OZ WebAuthnVerifier.
 * Explicitly selects `cred.credentialId` via `allowCredentials`.
 */
function makeWebAuthnAuthDigestSigner(cred) {
  const pubBytes = hexToBytes(cred.publicKeyHex);
  const contractSigner = createWebAuthnSigner(
    WEBAUTHN_VERIFIER_ADDRESS,
    pubBytes,
    cred.credentialId
  );
  return {
    signer: contractSigner,
    async signAuthDigest(authDigest) {
      const challenge = bytesToBase64Url(new Uint8Array(authDigest));
      const authResp = await startAuthentication({
        optionsJSON: {
          challenge,
          rpId: window.location.hostname,
          allowCredentials: [{ id: cred.credentialId, type: "public-key" }],
          userVerification: "required",
          timeout: 60000,
        },
      });
      if (authResp.id !== cred.credentialId) {
        throw new Error(
          `Authenticator returned unexpected credentialId: ${authResp.id} !== ${cred.credentialId}`
        );
      }
      const authenticatorData = base64UrlToBytes(authResp.response.authenticatorData);
      const clientData = base64UrlToBytes(authResp.response.clientDataJSON);
      const derSig = base64UrlToBytes(authResp.response.signature);
      const compactSig = derToCompactLowS(derSig);

      const sigMap = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("authenticator_data"),
          val: xdr.ScVal.scvBytes(Buffer.from(authenticatorData)),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("client_data"),
          val: xdr.ScVal.scvBytes(Buffer.from(clientData)),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("signature"),
          val: xdr.ScVal.scvBytes(Buffer.from(compactSig)),
        }),
      ]);
      return Buffer.from(sigMap.toXDR());
    },
  };
}

async function executeWebAuthnOp({ operation, cred, expectFailure = false, isAdminOp = false }) {
  const sponsorAcct1 = await withRetry(() => rpc.getAccount(state.sponsorKp.publicKey()));
  const baseTx = new TransactionBuilder(sponsorAcct1, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();

  const sim1 = await withRetry(() => rpc.simulateTransaction(baseTx));
  if (Api.isSimulationError(sim1)) {
    throw new Error(`Initial simulation failed: ${sim1.error}`);
  }
  const rawAuth = sim1.result?.auth || [];
  if (rawAuth.length === 0) {
    throw new Error("Expected SorobanAuthorizationEntry from simulation");
  }

  const latestLedger = (await withRetry(() => rpc.getLatestLedger())).sequence;
  const expiration = latestLedger + 120;

  // Real browser WebAuthn signing via smart-account-kit@0.11.1.
  // For normal/duress ops, use `signAuthEntryWithSigners`.
  // For adversarial `isAdminOp`, simulate an attacker bypassing the SDK's client-side guard
  // using `computeEntryAuthDigest` directly so the signed `remove_policy` reaches Stellar Testnet
  // and proves ON-CHAIN rejection by hardened `DuressPolicy`.
  const webauthnSigner = makeWebAuthnAuthDigestSigner(cred);
  let signedEntry;
  if (!isAdminOp) {
    signedEntry = await signAuthEntryWithSigners(rawAuth[0], [webauthnSigner], {
      networkPassphrase: NETWORK_PASSPHRASE,
      authDigestScheme: "preimage-v1",
      contextRuleIds: [0],
      expiration,
    });
  } else {
    const entryCopy = xdr.SorobanAuthorizationEntry.fromXDR(rawAuth[0].toXDR());
    const addrCreds = entryCopy.credentials.value;
    addrCreds.signatureExpirationLedger = expiration;
    const { authDigest } = computeEntryAuthDigest(
      NETWORK_PASSPHRASE,
      entryCopy,
      expiration,
      [0],
      "preimage-v1"
    );
    const sigBytes = await webauthnSigner.signAuthDigest(authDigest);
    addrCreds.signature = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("context_rule_ids"),
        val: xdr.ScVal.scvVec([nativeToScVal(0, { type: "u32" })]),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("signers"),
        val: xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: signerToScVal(webauthnSigner.signer),
            val: xdr.ScVal.scvBytes(sigBytes),
          }),
        ]),
      }),
    ]);
    signedEntry = entryCopy;
  }

  const signedOp = Operation.invokeHostFunction({
    func: operation.body.value.hostFunction,
    auth: [signedEntry],
  });

  const sponsorAcct2 = await withRetry(() => rpc.getAccount(state.sponsorKp.publicKey()));
  const txWithAuth = new TransactionBuilder(sponsorAcct2, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(signedOp)
    .setTimeout(60)
    .build();

  const sim2 = await withRetry(() => rpc.simulateTransaction(txWithAuth));
  if (Api.isSimulationError(sim2)) {
    if (expectFailure) {
      return { rejected: true, error: sim2.error };
    }
    throw new Error(`Signed simulation failed unexpectedly: ${sim2.error}`);
  }
  if (expectFailure) {
    throw new Error("Expected on-chain rejection, but simulation succeeded!");
  }

  const assembled = assembleTransaction(txWithAuth, sim2).build();
  assembled.sign(state.sponsorKp);
  const { hash } = await submitAndWait(assembled);
  return { rejected: false, hash };
}

async function readDuressState() {
  const acct = await withRetry(() => rpc.getAccount(state.sponsorKp.publicKey()));
  const policyContract = new Contract(HARDENED_DURESS_POLICY_ID);
  const tx = new TransactionBuilder(acct, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      policyContract.call("get_state", new Address(state.smartAccountId).toScVal())
    )
    .setTimeout(30)
    .build();
  const sim = await withRetry(() => rpc.simulateTransaction(tx));
  if (Api.isSimulationError(sim)) {
    throw new Error(`get_state failed: ${sim.error}`);
  }
  return scValToNative(sim.result.retval);
}

// --- Step Handlers ---

async function step1RegisterNormal() {
  log("STEP 1: Registering Normal Passkey via browser WebAuthn...");
  state.normalCred = await registerPasskey("normal");
  saveCredentials();
  state.results.steps.registerNormal = {
    credentialId: state.normalCred.credentialId,
    publicKeyPrefix: state.normalCred.publicKeyHex.slice(0, 16) + "...",
  };
  log(`  PASS - Normal credentialId: ${state.normalCred.credentialId}`);
}

async function step2RegisterDuress() {
  if (!state.normalCred) throw new Error("Run Step 1 first");
  log("STEP 2: Registering distinct Duress Passkey via browser WebAuthn...");
  // Distinct user.id with empty excludeCredentials registers a second independent passkey on the same authenticator.
  state.duressCred = await registerPasskey("duress", []);
  if (state.duressCred.credentialId === state.normalCred.credentialId) {
    throw new Error("Duress credentialId matched Normal credentialId!");
  }
  saveCredentials();
  const persisted = loadCredentials();
  if (
    persisted?.normal?.credentialId !== state.normalCred.credentialId ||
    persisted?.duress?.credentialId !== state.duressCred.credentialId
  ) {
    throw new Error("Failed to verify persisted distinct credentials in localStorage");
  }
  state.results.steps.registerDuress = {
    credentialId: state.duressCred.credentialId,
    publicKeyPrefix: state.duressCred.publicKeyHex.slice(0, 16) + "...",
    distinctFromNormal: true,
    persistedInLocalStorage: true,
  };
  log(`  PASS - Duress credentialId: ${state.duressCred.credentialId} (distinct & persisted)`);
}

async function step3DeployAccount() {
  if (!state.normalCred || !state.duressCred) throw new Error("Run Steps 1 & 2 first");
  log("STEP 3: Funding ephemeral Testnet sponsor/recovery/recipient & deploying OZ v0.8.0 Smart Account...");
  state.sponsorKp = Keypair.random();
  state.recoveryKp = Keypair.random();
  state.recipientKp = Keypair.random();

  await Promise.all([
    fundFriendbot(state.sponsorKp.publicKey()),
    fundFriendbot(state.recoveryKp.publicKey()),
    fundFriendbot(state.recipientKp.publicKey()),
  ]);

  const normalPub = hexToBytes(state.normalCred.publicKeyHex);
  const duressPub = hexToBytes(state.duressCred.publicKeyHex);

  const normalSignerObj = createWebAuthnSigner(
    WEBAUTHN_VERIFIER_ADDRESS,
    normalPub,
    state.normalCred.credentialId
  );
  const duressSignerObj = createWebAuthnSigner(
    WEBAUTHN_VERIFIER_ADDRESS,
    duressPub,
    state.duressCred.credentialId
  );

  const normalSignerScVal = signerToScVal(normalSignerObj);
  const duressSignerScVal = signerToScVal(duressSignerObj);

  const installParamsScVal = makeDuressInstallParamsScVal({
    normalSignerScVal,
    duressSignerScVal,
    recoveryAddress: state.recoveryKp.publicKey(),
    decoyCap: 10_000_000, // 1 XLM
    recoveryDelayLedgers: 6,
  });

  const signersVec = xdr.ScVal.scvVec([normalSignerScVal, duressSignerScVal]);
  const policiesMap = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: new Address(HARDENED_DURESS_POLICY_ID).toScVal(),
      val: installParamsScVal,
    }),
  ]);

  // SmartAccountKit v0.11.1 birth provenance checks salt = sha256(normalCredentialIdBytes) + deployer = deployerKeypair
  const normalCredBytes = base64UrlToBytes(state.normalCred.credentialId);
  const salt = new Uint8Array(await crypto.subtle.digest("SHA-256", normalCredBytes));
  const deployRes = await runSponsorOp(
    state.sponsorKp,
    Operation.createCustomContract({
      address: new Address(state.sponsorKp.publicKey()),
      wasmHash: Buffer.from(ACCOUNT_WASM_HASH, "hex"),
      salt: Buffer.from(salt),
      constructorArgs: [signersVec, policiesMap],
    })
  );
  state.smartAccountId = scValToNative(deployRes.txRes.returnValue);
  log(`  Deployed Smart Account: ${state.smartAccountId} (tx: ${deployRes.hash})`);

  // Fund Smart Account with 50 XLM
  const xlmContract = new Contract(NATIVE_XLM_SAC);
  const fundRes = await runSponsorOp(
    state.sponsorKp,
    xlmContract.call(
      "transfer",
      new Address(state.sponsorKp.publicKey()).toScVal(),
      new Address(state.smartAccountId).toScVal(),
      nativeToScVal(500_000_000n, { type: "i128" })
    )
  );
  log(`  Funded 50 XLM (tx: ${fundRes.hash})`);

  // Initialize SmartAccountKit@0.11.1 and persist both credentials with immutable birth provenance
  state.storage = new LocalStorageAdapter("decoykey_sak_");
  await state.storage.clear();
  const birthLedger = Number(deployRes.txRes.ledger);
  await state.storage.save({
    credentialId: state.normalCred.credentialId,
    publicKey: normalPub,
    contractId: state.smartAccountId,
    createdAt: Date.now(),
    nickname: "Normal Passkey",
    contextRuleId: 0,
    isPrimary: true,
    deploymentStatus: "deployed",
    birthWasmHash: ACCOUNT_WASM_HASH,
    creationTransactionHash: deployRes.hash,
    creationLedger: birthLedger,
  });
  await state.storage.save({
    credentialId: state.duressCred.credentialId,
    publicKey: duressPub,
    contractId: state.smartAccountId,
    createdAt: Date.now(),
    nickname: "Duress Passkey",
    contextRuleId: 0,
    isPrimary: false,
    deploymentStatus: "deployed",
    birthWasmHash: ACCOUNT_WASM_HASH,
    creationTransactionHash: deployRes.hash,
    creationLedger: birthLedger,
  });

  // Verify both credentials are stored and retrievable from smart-account-kit LocalStorageAdapter
  const storedCreds = await state.storage.getByContract(state.smartAccountId);
  if (storedCreds.length !== 2) {
    throw new Error(`Expected 2 stored credentials for contract, got ${storedCreds.length}`);
  }

  state.results.smartAccountId = state.smartAccountId;
  state.results.steps.deployAccount = {
    deployTx: deployRes.hash,
    fundTx: fundRes.hash,
    storedCredentialsForContract: storedCreds.map((c) => c.credentialId),
  };
  log("  PASS - Deployed OZ v0.8.0 smart account with 2 WebAuthn signers + hardened DuressPolicy at birth");
}

async function step4NormalTransfer() {
  log("STEP 4: Executing Normal Transfer (5 XLM) with explicit Normal Passkey...");
  const xlmContract = new Contract(NATIVE_XLM_SAC);
  const op = xlmContract.call(
    "transfer",
    new Address(state.smartAccountId).toScVal(),
    new Address(state.recipientKp.publicKey()).toScVal(),
    nativeToScVal(50_000_000n, { type: "i128" })
  );
  const res = await executeWebAuthnOp({
    operation: op,
    cred: state.normalCred,
  });
  state.results.steps.normalTransfer = { tx: res.hash };
  log(`  PASS - Normal Transfer Tx: ${res.hash}`);
}

async function step5UnlockedAdminBypassBlocked() {
  log("STEP 5: Verifying unlocked admin bypass (remove_policy) is REJECTED on-chain...");
  const acctContract = new Contract(state.smartAccountId);
  const op = acctContract.call(
    "remove_policy",
    nativeToScVal(0, { type: "u32" }),
    nativeToScVal(0, { type: "u32" })
  );
  const res = await executeWebAuthnOp({
    operation: op,
    cred: state.normalCred,
    expectFailure: true,
    isAdminOp: true,
  });
  state.results.steps.unlockedAdminBypass = { rejected: res.rejected, error: res.error };
  log(`  PASS - Unlocked remove_policy rejected on-chain: ${res.error}`);
}

async function step6DuressActivation() {
  log("STEP 6: Activating Duress Mode (1 XLM decoy transfer) with explicit Duress Passkey...");
  const xlmContract = new Contract(NATIVE_XLM_SAC);
  const op = xlmContract.call(
    "transfer",
    new Address(state.smartAccountId).toScVal(),
    new Address(state.recipientKp.publicKey()).toScVal(),
    nativeToScVal(10_000_000n, { type: "i128" })
  );
  const res = await executeWebAuthnOp({
    operation: op,
    cred: state.duressCred,
  });
  state.results.steps.duressActivation = { tx: res.hash };
  log(`  PASS - Duress Activation Tx: ${res.hash}`);
}

async function step7CheckLockedState() {
  log("STEP 7: Querying DuressPolicy::get_state via RPC...");
  const s = await readDuressState();
  if (!s.locked) throw new Error(`Expected locked=true, got ${JSON.stringify(s)}`);
  state.results.steps.lockedState = {
    locked: s.locked,
    locked_at_ledger: Number(s.locked_at_ledger),
  };
  log(`  PASS - On-chain state: locked=${s.locked}, locked_at_ledger=${s.locked_at_ledger}`);
}

async function step8NormalTransferLockedRejected() {
  log("STEP 8: Attempting Normal Transfer (5 XLM) while LOCKED...");
  const xlmContract = new Contract(NATIVE_XLM_SAC);
  const op = xlmContract.call(
    "transfer",
    new Address(state.smartAccountId).toScVal(),
    new Address(state.recipientKp.publicKey()).toScVal(),
    nativeToScVal(50_000_000n, { type: "i128" })
  );
  const res = await executeWebAuthnOp({
    operation: op,
    cred: state.normalCred,
    expectFailure: true,
    isAdminOp: true,
  });
  state.results.steps.lockedTransferRejected = { rejected: res.rejected, error: res.error };
  log(`  PASS - Locked Normal Transfer rejected on-chain: ${res.error}`);
}

async function step9TimelockedRecoveryAndPostTransfer() {
  log("STEP 9: Executing Timelocked Recovery + Post-Recovery Normal Transfer...");
  const policyContract = new Contract(HARDENED_DURESS_POLICY_ID);

  const reqRes = await runSponsorOp(
    state.recoveryKp,
    policyContract.call("request_recovery", new Address(state.smartAccountId).toScVal())
  );
  log(`  Recovery Requested Tx: ${reqRes.hash}`);

  // Verify early complete_recovery fails before timelock expires (#13)
  const recAcct = await withRetry(() => rpc.getAccount(state.recoveryKp.publicKey()));
  const earlyTx = new TransactionBuilder(recAcct, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      policyContract.call("complete_recovery", new Address(state.smartAccountId).toScVal())
    )
    .setTimeout(30)
    .build();
  const earlySim = await withRetry(() => rpc.simulateTransaction(earlyTx));
  if (!Api.isSimulationError(earlySim)) {
    throw new Error("Expected early complete_recovery to fail before timelock!");
  }
  log(`  PASS - Early complete_recovery rejected: ${earlySim.error}`);

  const s = await readDuressState();
  const targetLedger = Number(s.recovery_requested_at) + 6;
  log(`  Waiting for Testnet ledger >= ${targetLedger}...`);
  while (true) {
    const cur = (await withRetry(() => rpc.getLatestLedger())).sequence;
    if (cur >= targetLedger) {
      log(`  Reached ledger ${cur}. Completing recovery...`);
      break;
    }
    await sleep(5000);
  }

  const compRes = await runSponsorOp(
    state.recoveryKp,
    policyContract.call("complete_recovery", new Address(state.smartAccountId).toScVal())
  );
  log(`  Recovery Completed Tx: ${compRes.hash}`);

  // Post-recovery normal transfer (2 XLM) using Normal Passkey
  const xlmContract = new Contract(NATIVE_XLM_SAC);
  const postOp = xlmContract.call(
    "transfer",
    new Address(state.smartAccountId).toScVal(),
    new Address(state.recipientKp.publicKey()).toScVal(),
    nativeToScVal(20_000_000n, { type: "i128" })
  );
  const postRes = await executeWebAuthnOp({
    operation: postOp,
    cred: state.normalCred,
  });

  state.results.steps.recovery = {
    requestRecoveryTx: reqRes.hash,
    earlyCompleteRejected: earlySim.error,
    completeRecoveryTx: compRes.hash,
    postRecoveryNormalTransferTx: postRes.hash,
  };
  log(`  PASS - Post-Recovery Normal Transfer Tx: ${postRes.hash}`);
}

async function runWrapped(fn) {
  try {
    setStatus("RUNNING...");
    await fn();
    setStatus("PASS", true);
  } catch (err) {
    setStatus("FAIL", false);
    log(`ERROR: ${err?.message || err}`);
    console.error(err);
    throw err;
  }
}

document.getElementById("btn-reg-normal").onclick = () => runWrapped(step1RegisterNormal);
document.getElementById("btn-reg-duress").onclick = () => runWrapped(step2RegisterDuress);
document.getElementById("btn-deploy").onclick = () => runWrapped(step3DeployAccount);
document.getElementById("btn-normal-tx").onclick = () => runWrapped(step4NormalTransfer);
document.getElementById("btn-admin-bypass").onclick = () => runWrapped(step5UnlockedAdminBypassBlocked);
document.getElementById("btn-duress-tx").onclick = () => runWrapped(step6DuressActivation);
document.getElementById("btn-check-state").onclick = () => runWrapped(step7CheckLockedState);
document.getElementById("btn-locked-tx").onclick = () => runWrapped(step8NormalTransferLockedRejected);
document.getElementById("btn-recover").onclick = () => runWrapped(step9TimelockedRecoveryAndPostTransfer);

document.getElementById("btn-run-all").onclick = () =>
  runWrapped(async () => {
    await step1RegisterNormal();
    await step2RegisterDuress();
    await step3DeployAccount();
    await step4NormalTransfer();
    await step5UnlockedAdminBypassBlocked();
    await step6DuressActivation();
    await step7CheckLockedState();
    await step8NormalTransferLockedRejected();
    await step9TimelockedRecoveryAndPostTransfer();
    log("=== ALL REAL BROWSER WEBAUTHN E2E CHECKS PASSED ON STELLAR TESTNET ===");
  });

window.__harnessReady = true;
