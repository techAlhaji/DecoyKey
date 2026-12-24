import { randomBytes, randomUUID } from "node:crypto";
import express from "express";
import cors from "cors";
import { Keypair } from "@stellar/stellar-sdk";
import { Mppx as MppxServer, Store } from "mppx/server";
import { Mppx as MppxClient } from "mppx/client";
import { stellar as stellarServer } from "@stellar/mpp/charge/server";
import { stellar as stellarClient } from "@stellar/mpp/charge/client";
import { XLM_SAC_TESTNET } from "@stellar/mpp";

const PORT = Number(process.env.PORT || 3001);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
const EXPLORER_TX = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

const silentSecurityLog = [];

async function fundFriendbot(publicKey) {
  const res = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`
  );
  if (!res.ok) {
    throw new Error(`Friendbot failed for ${publicKey}: ${res.status}`);
  }
}

function decodePaymentReceipt(headerVal) {
  if (!headerVal) return null;
  try {
    const padded =
      headerVal + "=".repeat((4 - (headerVal.length % 4)) % 4);
    const json = Buffer.from(
      padded.replace(/-/g, "+").replace(/_/g, "/"),
      "base64"
    ).toString("utf8");
    return JSON.parse(json);
  } catch {
    try {
      return JSON.parse(headerVal);
    } catch {
      return { raw: headerVal };
    }
  }
}

async function initServer() {
  let recipientAddress = process.env.STELLAR_RECIPIENT?.trim();
  let payerKp = process.env.STELLAR_PAYER_SECRET?.trim()
    ? Keypair.fromSecret(process.env.STELLAR_PAYER_SECRET.trim())
    : null;

  if (!recipientAddress) {
    const recipientKp = Keypair.random();
    await fundFriendbot(recipientKp.publicKey());
    recipientAddress = recipientKp.publicKey();
    console.log(`[mpp] Auto-funded Testnet recipient: ${recipientAddress}`);
  }
  if (!payerKp) {
    payerKp = Keypair.random();
    await fundFriendbot(payerKp.publicKey());
    console.log(`[mpp] Auto-funded Testnet dispatch payer: ${payerKp.publicKey()}`);
  }

  const secretKey =
    process.env.MPP_SECRET_KEY?.trim() || randomBytes(32).toString("hex");

  // MPP Charge Mode Server — gates /api/duress/dispatch behind 0.05 XLM on Stellar Testnet
  const mppxServer = MppxServer.create({
    secretKey,
    methods: [
      stellarServer.charge({
        recipient: recipientAddress,
        currency: XLM_SAC_TESTNET,
        network: "stellar:testnet",
        store: Store.memory(),
      }),
    ],
  });

  // MPP Charge Mode Client — automatically handles HTTP 402 challenges for /api/duress/trigger
  const mppxClient = MppxClient.create({
    polyfill: false,
    methods: [
      stellarClient.charge({
        keypair: payerKp,
        mode: "pull",
      }),
    ],
  });

  const app = express();
  app.use(cors({ origin: CORS_ORIGIN }));
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      network: "stellar:testnet",
      currency: XLM_SAC_TESTNET,
      chargeAmountXlm: "0.05",
      recipient: recipientAddress,
      payer: payerKp.publicKey(),
      logCount: silentSecurityLog.length,
    });
  });

  // 1. Payment-gated emergency alert dispatch endpoint (HTTP 402 -> 0.05 XLM SAC settlement)
  app.post("/api/duress/dispatch", async (req, res) => {
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value == null) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, String(value));
        }
      }

      const webReq = new Request(`http://127.0.0.1:${PORT}${req.originalUrl}`, {
        method: "POST",
        headers,
        body: JSON.stringify(req.body || {}),
      });

      const result = await mppxServer.charge({
        amount: "0.05",
        description: "DecoyKey Emergency Duress Alert Dispatch",
      })(webReq);

      if (result.status === 402) {
        const challenge = result.challenge;
        challenge.headers.forEach((value, key) => res.setHeader(key, value));
        return res.status(402).send(await challenge.text());
      }

      const alertId = `DK-ALERT-${randomUUID().slice(0, 8).toUpperCase()}`;
      const payload = {
        dispatched: true,
        alertId,
        amountXlm: "0.05",
        currency: XLM_SAC_TESTNET,
        recipient: recipientAddress,
        smartAccountId: req.body?.smartAccountId || null,
        vaultFreezeTx: req.body?.vaultFreezeTx || null,
        timestamp: new Date().toISOString(),
      };

      const response = result.withReceipt(Response.json(payload));
      response.headers.forEach((value, key) => res.setHeader(key, value));
      return res.status(response.status).send(await response.text());
    } catch (err) {
      console.error("[/api/duress/dispatch error]", err);
      return res.status(500).json({ error: err?.message || String(err) });
    }
  });

  // 2. Background duress handler — automatically pays the 402 challenge via @stellar/mpp/charge/client
  app.post("/api/duress/trigger", async (req, res) => {
    try {
      const { smartAccountId, vaultFreezeTx, lockedAtLedger, mode } =
        req.body || {};

      const dispatchRes = await mppxClient.fetch(
        `http://127.0.0.1:${PORT}/api/duress/dispatch`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            smartAccountId: smartAccountId || null,
            vaultFreezeTx: vaultFreezeTx || null,
            lockedAtLedger: lockedAtLedger ?? null,
          }),
        }
      );

      if (!dispatchRes.ok) {
        const errText = await dispatchRes.text();
        return res.status(502).json({
          error: `MPP dispatch failed (${dispatchRes.status}): ${errText}`,
        });
      }

      const receiptHeader = dispatchRes.headers.get("payment-receipt");
      const receiptDecoded = decodePaymentReceipt(receiptHeader);
      const dispatchBody = await dispatchRes.json();
      const mppTxHash =
        receiptDecoded?.reference ||
        receiptDecoded?.txHash ||
        receiptDecoded?.transactionHash ||
        null;

      const entry = {
        id: dispatchBody.alertId,
        timestamp: dispatchBody.timestamp,
        smartAccountId: smartAccountId || null,
        mode: mode || "duress",
        vaultFreezeTx: vaultFreezeTx || null,
        vaultFreezeExplorerUrl: vaultFreezeTx ? EXPLORER_TX(vaultFreezeTx) : null,
        lockedAtLedger: lockedAtLedger ?? null,
        mppAmountXlm: "0.05",
        mppCurrency: XLM_SAC_TESTNET,
        mppPaymentTx: mppTxHash,
        mppPaymentExplorerUrl: mppTxHash ? EXPLORER_TX(mppTxHash) : null,
        paymentReceiptHeader: receiptHeader,
        paymentReceipt: receiptDecoded,
      };

      silentSecurityLog.unshift(entry);
      return res.json({ ok: true, entry });
    } catch (err) {
      console.error("[/api/duress/trigger error]", err);
      return res.status(500).json({ error: err?.message || String(err) });
    }
  });

  app.get("/api/security-log", (_req, res) => {
    res.json({ ok: true, entries: silentSecurityLog });
  });

  app.post("/api/security-log/reset", (_req, res) => {
    silentSecurityLog.length = 0;
    res.json({ ok: true });
  });

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`[decoykey-mpp-server] Listening on http://127.0.0.1:${PORT}`);
  });
}

initServer().catch((err) => {
  console.error("[decoykey-mpp-server] Startup failed:", err);
  process.exit(1);
});
