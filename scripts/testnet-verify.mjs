import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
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
import { Ed25519Signer, signAuthEntryWithSigners } from "smart-account-kit";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WASM_PATH = resolve(
  __dirname,
  "..",
  "target",
  "wasm32v1-none",
  "release",
  "duress_policy.wasm"
);

// Official Stellar Testnet deployment addresses (stellar/smart-account-kit v0.11.1 / OZ stellar-accounts v0.8.0)
const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
const NETWORK_PASSPHRASE = Networks.TESTNET;
const ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const ED25519_VERIFIER_ADDRESS =
  "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4";
const NATIVE_XLM_SAC =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

const rpc = new Server(RPC_URL);

function explorerTx(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

function explorerContract(id) {
  return `https://stellar.expert/explorer/testnet/contract/${id}`;
}

async function sleep(ms) {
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

async function fundFriendbot(publicKey) {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    throw new Error(`Friendbot failed for ${publicKey}: ${res.status} ${await res.text()}`);
  }
}

async function submitAndWait(tx) {
  const sendRes = await rpc.sendTransaction(tx);
  if (sendRes.status === "ERROR") {
    throw new Error(
      `sendTransaction ERROR: ${JSON.stringify(sendRes.errorResult?.toXDR("base64") || sendRes)}`
    );
  }
  const hash = sendRes.hash;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    const txRes = await rpc.getTransaction(hash);
    if (txRes.status === Api.GetTransactionStatus.SUCCESS) {
      return { hash, txRes };
    }
    if (txRes.status === Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction ${hash} FAILED on-chain`);
    }
  }
  throw new Error(`Timed out waiting for tx ${hash}`);
}

async function buildPrepareSignSubmit(sourceKp, operation, extraSigners = []) {
  const account = await rpc.getAccount(sourceKp.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();

  const prepared = await rpc.prepareTransaction(tx);
  prepared.sign(sourceKp, ...extraSigners);
  return submitAndWait(prepared);
}

function makeExternalSignerScVal(verifierAddress, pubKeyBytes) {
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    new Address(verifierAddress).toScVal(),
    xdr.ScVal.scvBytes(Buffer.from(pubKeyBytes)),
  ]);
}

function makeDuressInstallParamsScVal({
  normalSignerScVal,
  duressSignerScVal,
  recoveryAddress,
  decoyCap,
  recoveryDelayLedgers,
}) {
  // Soroban struct fields are sorted alphabetically by field name in ScMap!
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

/**
 * Build a Soroban invoke operation where `smartAccountId` requires auth,
 * sign its SorobanAuthorizationEntry using smart-account-kit's `signAuthEntryWithSigners`
 * (preimage-v1, contextRuleIds: [0]), re-simulate, and return `{ tx, signedEntry }` or simulation error.
 */
async function prepareSmartAccountTx({
  sponsorKp,
  smartAccountId,
  operation,
  signerObj,
  expectFailure = false,
  overrideSignedEntry = null,
}) {
  const sponsorAccount = await rpc.getAccount(sponsorKp.publicKey());
  const baseTx = new TransactionBuilder(sponsorAccount, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();

  let signedEntry = overrideSignedEntry;

  if (!signedEntry) {
    // Initial simulation to obtain the unsigned SorobanAuthorizationEntry for smartAccountId.
    const sim1 = await withRetry(() => rpc.simulateTransaction(baseTx));
    if (Api.isSimulationError(sim1)) {
      throw new Error(`Initial simulation failed: ${sim1.error}`);
    }
    const rawAuth = sim1.result?.auth || [];
    if (rawAuth.length === 0) {
      throw new Error("Expected at least one SorobanAuthorizationEntry from simulation");
    }

    const latestLedger = (await rpc.getLatestLedger()).sequence;
    const expiration = latestLedger + 120;

    signedEntry = await signAuthEntryWithSigners(rawAuth[0], [signerObj], {
      networkPassphrase: NETWORK_PASSPHRASE,
      authDigestScheme: "preimage-v1",
      contextRuleIds: [0],
      expiration,
    });
  }

  // Rebuild operation with the signed auth entry attached.
  const signedOp = Operation.invokeHostFunction({
    func: operation.body.value.hostFunction,
    auth: [signedEntry],
  });

  const sponsorAccount2 = await withRetry(() => rpc.getAccount(sponsorKp.publicKey()));
  const txWithAuth = new TransactionBuilder(sponsorAccount2, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(signedOp)
    .setTimeout(60)
    .build();

  const sim2 = await withRetry(() => rpc.simulateTransaction(txWithAuth));
  if (Api.isSimulationError(sim2)) {
    if (expectFailure) {
      return { rejected: true, error: sim2.error, signedEntry };
    }
    throw new Error(`Signed simulation failed unexpectedly: ${sim2.error}`);
  }

  if (expectFailure) {
    throw new Error("Expected transaction to fail on-chain, but simulation succeeded!");
  }

  const assembled = assembleTransaction(txWithAuth, sim2).build();
  assembled.sign(sponsorKp);
  const { hash, txRes } = await submitAndWait(assembled);
  return { rejected: false, hash, txRes, signedEntry };
}

async function readDuressState(sponsorKp, policyId, smartAccountId) {
  const sponsorAccount = await rpc.getAccount(sponsorKp.publicKey());
  const policyContract = new Contract(policyId);
  const tx = new TransactionBuilder(sponsorAccount, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      policyContract.call("get_state", new Address(smartAccountId).toScVal())
    )
    .setTimeout(30)
    .build();

  const sim = await rpc.simulateTransaction(tx);
  if (Api.isSimulationError(sim)) {
    throw new Error(`get_state simulation failed: ${sim.error}`);
  }
  return scValToNative(sim.result.retval);
}

async function main() {
  console.log("=== DecoyKey Stage 1A: Stellar Testnet End-to-End Verification ===\n");

  const sponsorKp = Keypair.random();
  const normalKp = Keypair.random();
  const duressKp = Keypair.random();
  const recoveryKp = Keypair.random();
  const recipientKp = Keypair.random();

  console.log("Funding ephemeral Testnet accounts via Friendbot...");
  await Promise.all([
    fundFriendbot(sponsorKp.publicKey()),
    fundFriendbot(recoveryKp.publicKey()),
    fundFriendbot(recipientKp.publicKey()),
  ]);
  console.log(`  Sponsor:   ${sponsorKp.publicKey()}`);
  console.log(`  Recovery:  ${recoveryKp.publicKey()}`);
  console.log(`  Recipient: ${recipientKp.publicKey()}\n`);

  // 1. Upload & Deploy DuressPolicy WASM
  console.log("1. Uploading DuressPolicy WASM to Stellar Testnet...");
  const wasmBytes = readFileSync(WASM_PATH);
  const uploadRes = await buildPrepareSignSubmit(
    sponsorKp,
    Operation.uploadContractWasm({ wasm: wasmBytes })
  );
  const policyWasmHash = scValToNative(uploadRes.txRes.returnValue);
  console.log(`   Upload Tx: ${uploadRes.hash}`);
  console.log(`   Explorer:  ${explorerTx(uploadRes.hash)}`);
  console.log(`   WASM Hash: ${Buffer.from(policyWasmHash).toString("hex")}`);

  console.log("   Deploying DuressPolicy contract instance...");
  const deployPolicyRes = await buildPrepareSignSubmit(
    sponsorKp,
    Operation.createCustomContract({
      address: new Address(sponsorKp.publicKey()),
      wasmHash: Buffer.from(policyWasmHash),
      salt: randomBytes(32),
    })
  );
  const policyId = scValToNative(deployPolicyRes.txRes.returnValue);
  console.log(`   Policy ID: ${policyId}`);
  console.log(`   Deploy Tx: ${deployPolicyRes.hash}`);
  console.log(`   Explorer:  ${explorerContract(policyId)}\n`);

  // 2. Deploy Unmodified OpenZeppelin v0.8.0 Smart Account with DuressPolicy constructor-installed
  console.log("2. Deploying unmodified OpenZeppelin v0.8.0 Smart Account with DuressPolicy...");
  const normalSigner = new Ed25519Signer(normalKp, ED25519_VERIFIER_ADDRESS);
  const duressSigner = new Ed25519Signer(duressKp, ED25519_VERIFIER_ADDRESS);

  const normalSignerScVal = makeExternalSignerScVal(
    ED25519_VERIFIER_ADDRESS,
    normalKp.rawPublicKey()
  );
  const duressSignerScVal = makeExternalSignerScVal(
    ED25519_VERIFIER_ADDRESS,
    duressKp.rawPublicKey()
  );

  const installParamsScVal = makeDuressInstallParamsScVal({
    normalSignerScVal,
    duressSignerScVal,
    recoveryAddress: recoveryKp.publicKey(),
    decoyCap: 10_000_000, // 1 XLM
    recoveryDelayLedgers: 6, // ~30 seconds on Testnet
  });

  const signersVec = xdr.ScVal.scvVec([normalSignerScVal, duressSignerScVal]);
  const policiesMap = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: new Address(policyId).toScVal(),
      val: installParamsScVal,
    }),
  ]);

  const deployAcctRes = await buildPrepareSignSubmit(
    sponsorKp,
    Operation.createCustomContract({
      address: new Address(sponsorKp.publicKey()),
      wasmHash: Buffer.from(ACCOUNT_WASM_HASH, "hex"),
      salt: randomBytes(32),
      constructorArgs: [signersVec, policiesMap],
    })
  );
  const smartAccountId = scValToNative(deployAcctRes.txRes.returnValue);
  console.log(`   Smart Account ID: ${smartAccountId}`);
  console.log(`   Deploy Tx:        ${deployAcctRes.hash}`);
  console.log(`   Explorer:         ${explorerContract(smartAccountId)}\n`);

  // 3. Fund Smart Account with 50 XLM via Native XLM SAC
  console.log("3. Funding Smart Account with 50 XLM via Native XLM SAC...");
  const xlmContract = new Contract(NATIVE_XLM_SAC);
  const fundRes = await buildPrepareSignSubmit(
    sponsorKp,
    xlmContract.call(
      "transfer",
      new Address(sponsorKp.publicKey()).toScVal(),
      new Address(smartAccountId).toScVal(),
      nativeToScVal(500_000_000n, { type: "i128" })
    )
  );
  console.log(`   Fund Tx:  ${fundRes.hash}`);
  console.log(`   Explorer: ${explorerTx(fundRes.hash)}\n`);

  // 4. Normal transfer (5 XLM) with NormalSigner -> SUCCEEDS
  console.log("4. [TEST 1] Executing Normal Transfer (5 XLM) with NormalSigner...");
  const normalTransferOp = xlmContract.call(
    "transfer",
    new Address(smartAccountId).toScVal(),
    new Address(recipientKp.publicKey()).toScVal(),
    nativeToScVal(50_000_000n, { type: "i128" })
  );
  const normalTx = await prepareSmartAccountTx({
    sponsorKp,
    smartAccountId,
    operation: normalTransferOp,
    signerObj: normalSigner,
  });
  console.log(`   PASS - Normal Transfer Tx: ${normalTx.hash}`);
  console.log(`   Explorer: ${explorerTx(normalTx.hash)}\n`);

  // 5. [TEST 16] Replay attempt with exact same signed auth entry -> FAILS
  console.log("5. [TEST 16] Replaying exact same signed SorobanAuthorizationEntry...");
  const replayRes = await prepareSmartAccountTx({
    sponsorKp,
    smartAccountId,
    operation: normalTransferOp,
    signerObj: normalSigner,
    expectFailure: true,
    overrideSignedEntry: normalTx.signedEntry,
  });
  console.log(`   PASS - Replay rejected by Testnet RPC: ${replayRes.error}\n`);

  // 6. [TEST 8] Approve rejected before duress -> FAILS with Error(Contract, #6)
  console.log("6. [TEST 8] Testing SEP-41 approve rejection before duress...");
  const latestLedgerForApprove = (await rpc.getLatestLedger()).sequence;
  const approveOp = xlmContract.call(
    "approve",
    new Address(smartAccountId).toScVal(),
    new Address(recipientKp.publicKey()).toScVal(),
    nativeToScVal(10_000_000n, { type: "i128" }),
    nativeToScVal(latestLedgerForApprove + 500, { type: "u32" })
  );
  const approveRes = await prepareSmartAccountTx({
    sponsorKp,
    smartAccountId,
    operation: approveOp,
    signerObj: normalSigner,
    expectFailure: true,
  });
  console.log(`   PASS - Approve rejected on-chain: ${approveRes.error}\n`);

  // 7. [TEST 2] Duress activation (1 XLM decoy transfer <= decoy_cap) -> SUCCEEDS
  console.log("7. [TEST 2] Activating Duress Mode via bounded decoy transfer (1 XLM)...");
  const duressTransferOp = xlmContract.call(
    "transfer",
    new Address(smartAccountId).toScVal(),
    new Address(recipientKp.publicKey()).toScVal(),
    nativeToScVal(10_000_000n, { type: "i128" })
  );
  const duressTx = await prepareSmartAccountTx({
    sponsorKp,
    smartAccountId,
    operation: duressTransferOp,
    signerObj: duressSigner,
  });
  console.log(`   PASS - Duress Activation Tx: ${duressTx.hash}`);
  console.log(`   Explorer: ${explorerTx(duressTx.hash)}\n`);

  // 8. [TEST 3] Verify persistent restrictive state via RPC
  console.log("8. [TEST 3] Reading persistent DuressPolicy state via RPC...");
  const lockedState = await readDuressState(sponsorKp, policyId, smartAccountId);
  if (!lockedState.locked) {
    throw new Error(`Expected locked=true, got ${JSON.stringify(lockedState)}`);
  }
  console.log(
    `   PASS - On-chain state: locked=${lockedState.locked}, locked_at_ledger=${lockedState.locked_at_ledger}\n`
  );

  // 9. [TEST 4] Subsequent normal transfer fails on-chain -> Error(Contract, #5)
  console.log("9. [TEST 4] Attempting Normal Transfer (5 XLM) while LOCKED...");
  const blockedNormalRes = await prepareSmartAccountTx({
    sponsorKp,
    smartAccountId,
    operation: normalTransferOp,
    signerObj: normalSigner,
    expectFailure: true,
  });
  console.log(`   PASS - Normal transfer rejected on-chain: ${blockedNormalRes.error}\n`);

  // 10. [TEST 13 & 14] Protected Timelocked Recovery
  console.log("10. [TEST 13 & 14] Executing Protected Timelocked Recovery...");
  const policyContract = new Contract(policyId);
  const reqRecRes = await buildPrepareSignSubmit(
    recoveryKp,
    policyContract.call("request_recovery", new Address(smartAccountId).toScVal())
  );
  console.log(`    Recovery Requested Tx: ${reqRecRes.hash}`);
  console.log(`    Explorer: ${explorerTx(reqRecRes.hash)}`);

  // Verify early complete_recovery fails before timelock expires!
  const recAccount = await rpc.getAccount(recoveryKp.publicKey());
  const earlyTx = new TransactionBuilder(recAccount, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      policyContract.call("complete_recovery", new Address(smartAccountId).toScVal())
    )
    .setTimeout(30)
    .build();
  const earlySim = await rpc.simulateTransaction(earlyTx);
  if (!Api.isSimulationError(earlySim)) {
    throw new Error("Expected early complete_recovery to fail before timelock!");
  }
  console.log(`    PASS - Early complete_recovery rejected: ${earlySim.error}`);

  // Wait for 6 ledgers (~35s)
  const stateAfterReq = await readDuressState(sponsorKp, policyId, smartAccountId);
  const targetLedger = Number(stateAfterReq.recovery_requested_at) + 6;
  console.log(`    Waiting for Testnet ledger >= ${targetLedger}...`);
  while (true) {
    const cur = (await rpc.getLatestLedger()).sequence;
    if (cur >= targetLedger) {
      console.log(`    Reached ledger ${cur}. Completing recovery...`);
      break;
    }
    await sleep(5000);
  }

  const compRecRes = await buildPrepareSignSubmit(
    recoveryKp,
    policyContract.call("complete_recovery", new Address(smartAccountId).toScVal())
  );
  console.log(`    PASS - Recovery Completed Tx: ${compRecRes.hash}`);
  console.log(`    Explorer: ${explorerTx(compRecRes.hash)}\n`);

  // 11. [TEST 15] Normal transfer resumes after recovery
  console.log("11. [TEST 15] Executing Normal Transfer (2 XLM) after recovery...");
  const postRecoveryOp = xlmContract.call(
    "transfer",
    new Address(smartAccountId).toScVal(),
    new Address(recipientKp.publicKey()).toScVal(),
    nativeToScVal(20_000_000n, { type: "i128" })
  );
  const postRecoveryTx = await prepareSmartAccountTx({
    sponsorKp,
    smartAccountId,
    operation: postRecoveryOp,
    signerObj: normalSigner,
  });
  console.log(`    PASS - Post-Recovery Normal Transfer Tx: ${postRecoveryTx.hash}`);
  console.log(`    Explorer: ${explorerTx(postRecoveryTx.hash)}\n`);

  console.log("=== ALL STELLAR TESTNET E2E VERIFICATIONS PASSED ===");
}

main().catch((err) => {
  console.error("TESTNET VERIFICATION FAILED:", err);
  process.exit(1);
});
