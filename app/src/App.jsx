import React, { useCallback, useEffect, useState } from "react";
import { WelcomeScreen } from "./components/WelcomeScreen.jsx";
import { CreateWalletScreen } from "./components/CreateWalletScreen.jsx";
import { DashboardScreen } from "./components/DashboardScreen.jsx";
import { NormalTransferView } from "./components/NormalTransferView.jsx";
import { DuressActivationView } from "./components/DuressActivationView.jsx";
import { RecoveryView } from "./components/RecoveryView.jsx";
import { fetchWalletSnapshot, verifySavedWalletOnChain } from "./lib/stellar.js";
import {
  appendTxRecord,
  clearWalletSession,
  loadTxRecords,
  loadWalletSession,
  saveWalletSession,
} from "./lib/storage.js";

export function App() {
  const [savedWallet, setSavedWallet] = useState(() => loadWalletSession());
  const [wallet, setWallet] = useState(null);
  const [screen, setScreen] = useState("welcome"); // welcome | create | dashboard | transfer | duress | recovery
  const [snapshot, setSnapshot] = useState(null);
  const [txHistory, setTxHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [globalError, setGlobalError] = useState("");

  const refreshSnapshot = useCallback(async (contractId) => {
    setLoading(true);
    setGlobalError("");
    try {
      const snap = await fetchWalletSnapshot(contractId);
      setSnapshot(snap);
      return snap;
    } catch (err) {
      setGlobalError(err?.message || String(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (wallet?.contractId) {
      setTxHistory(loadTxRecords(wallet.contractId));
    }
  }, [wallet?.contractId]);

  async function handleReconnect() {
    if (!savedWallet) return;
    setLoading(true);
    setGlobalError("");
    try {
      const verifiedSnapshot = await verifySavedWalletOnChain(savedWallet);
      setWallet(savedWallet);
      setSnapshot(verifiedSnapshot);
      setScreen("dashboard");
    } catch (err) {
      setWallet(null);
      setSnapshot(null);
      setGlobalError(
        `Saved wallet failed on-chain verification: ${err?.message || String(err)}`
      );
    } finally {
      setLoading(false);
    }
  }

  function handleCreated(walletMeta, initialSnapshot, initialTxs) {
    saveWalletSession(walletMeta);
    setSavedWallet(walletMeta);
    setWallet(walletMeta);
    setSnapshot(initialSnapshot);
    for (const tx of initialTxs.reverse()) {
      appendTxRecord(walletMeta.contractId, tx);
    }
    setTxHistory(loadTxRecords(walletMeta.contractId));
    setScreen("dashboard");
  }

  function handleRecordTx(record) {
    if (!wallet?.contractId) return;
    const updated = appendTxRecord(wallet.contractId, record);
    setTxHistory(updated);
  }

  function handleDisconnect() {
    setWallet(null);
    setSnapshot(null);
    setScreen("welcome");
    setSavedWallet(loadWalletSession());
  }

  const locked = snapshot?.policyState?.locked ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M12 2L4 5v6c0 5.55 3.84 10.74 8 12 4.16-1.26 8-6.45 8-12V5l-8-3z" />
              <circle cx="12" cy="11" r="2.2" />
            </svg>
          </span>
          <span>DecoyKey</span>
        </div>

        <div className="topbar-meta">
          <span className="pill pill-testnet">
            <span className="pill-dot" />
            Stellar Testnet
          </span>
          {wallet && locked !== null && (
            <span
              className={`pill ${locked ? "pill-locked" : "pill-unlocked"}`}
            >
              <span className="pill-dot" />
              {locked ? "LOCKED" : "UNLOCKED"}
            </span>
          )}
        </div>
      </header>

      <main className="main-container">
        {globalError && (
          <div
            className="notice notice-error"
            style={{ marginBottom: 16 }}
          >
            {globalError}
          </div>
        )}

        {screen === "welcome" && (
          <WelcomeScreen
            savedWallet={savedWallet}
            reconnecting={loading}
            onCreateNew={() => {
              setGlobalError("");
              setScreen("create");
            }}
            onReconnect={handleReconnect}
          />
        )}

        {screen === "create" && (
          <CreateWalletScreen
            onBack={() => setScreen("welcome")}
            onCreated={handleCreated}
          />
        )}

        {screen === "dashboard" && wallet && (
          <DashboardScreen
            wallet={wallet}
            snapshot={snapshot}
            txHistory={txHistory}
            loading={loading}
            onRefresh={() => refreshSnapshot(wallet.contractId)}
            onOpenTransfer={() => setScreen("transfer")}
            onOpenDuress={() => setScreen("duress")}
            onOpenRecovery={() => setScreen("recovery")}
            onDisconnect={handleDisconnect}
            onRecordTx={handleRecordTx}
          />
        )}

        {screen === "transfer" && wallet && (
          <NormalTransferView
            wallet={wallet}
            snapshot={snapshot}
            onBack={() => setScreen("dashboard")}
            onCompleted={() => refreshSnapshot(wallet.contractId)}
            onRecordTx={handleRecordTx}
          />
        )}

        {screen === "duress" && wallet && (
          <DuressActivationView
            wallet={wallet}
            snapshot={snapshot}
            onBack={() => setScreen("dashboard")}
            onLocked={(newSnap) => setSnapshot(newSnap)}
            onRecordTx={handleRecordTx}
          />
        )}

        {screen === "recovery" && wallet && (
          <RecoveryView
            wallet={wallet}
            snapshot={snapshot}
            onBack={() => setScreen("dashboard")}
            onStateUpdated={(newSnap) => setSnapshot(newSnap)}
            onRecordTx={handleRecordTx}
          />
        )}
      </main>

      <footer className="footer">
        DecoyKey · Stellar Hacks: Full Orbit Demo · Testnet Only · On-chain
        DuressPolicy enforcement via OpenZeppelin stellar-accounts v0.8.0
      </footer>
    </div>
  );
}
