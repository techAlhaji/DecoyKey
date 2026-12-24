import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  Address,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  scValToNative,
} from "@stellar/stellar-sdk";
import { Server, Api } from "@stellar/stellar-sdk/rpc";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WASM_PATH = resolve(
  __dirname,
  "..",
  "target",
  "wasm32v1-none",
  "release",
  "duress_policy.wasm"
);

const rpc = new Server("https://soroban-testnet.stellar.org");

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function submitAndWait(tx) {
  const sendRes = await rpc.sendTransaction(tx);
  if (sendRes.status === "ERROR") {
    throw new Error(`sendTransaction ERROR: ${JSON.stringify(sendRes)}`);
  }
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    const txRes = await rpc.getTransaction(sendRes.hash);
    if (txRes.status === Api.GetTransactionStatus.SUCCESS) {
      return { hash: sendRes.hash, txRes };
    }
    if (txRes.status === Api.GetTransactionStatus.FAILED) {
      throw new Error(`Tx ${sendRes.hash} FAILED`);
    }
  }
  throw new Error(`Timed out waiting for ${sendRes.hash}`);
}

async function runOp(kp, op) {
  const acct = await rpc.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(acct, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const prepared = await rpc.prepareTransaction(tx);
  prepared.sign(kp);
  return submitAndWait(prepared);
}

const kp = Keypair.random();
const fb = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`);
if (!fb.ok) throw new Error(`Friendbot failed: ${fb.status}`);

const wasm = readFileSync(WASM_PATH);
const up = await runOp(kp, Operation.uploadContractWasm({ wasm }));
const wasmHashBuf = Buffer.from(scValToNative(up.txRes.returnValue));

const dep = await runOp(
  kp,
  Operation.createCustomContract({
    address: new Address(kp.publicKey()),
    wasmHash: wasmHashBuf,
    salt: randomBytes(32),
  })
);
const policyId = scValToNative(dep.txRes.returnValue);

console.log(
  JSON.stringify(
    {
      wasmHash: wasmHashBuf.toString("hex"),
      uploadTx: up.hash,
      policyId,
      deployTx: dep.hash,
    },
    null,
    2
  )
);
