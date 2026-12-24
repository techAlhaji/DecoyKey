import React, { useCallback, useEffect, useState } from "react";
import { WelcomeScreen } from "./components/WelcomeScreen.jsx";
import { CreateWalletScreen } from "./components/CreateWalletScreen.jsx";
import { DashboardScreen } from "./components/DashboardScreen.jsx";
import { NormalTransferView } from "./components/NormalTransferView.jsx";
import { DuressActivationView } from "./components/DuressActivationView.jsx";
import { RecoveryView } from "./components/RecoveryView.jsx";
import { JudgeDemoBar } from "./components/JudgeDemoBar.jsx";
import {
  deployJudgeDemoWallet,
  executeJudgeDemoDuressActivation,
  executeJudgeDemoNormalTransfer,
  executeNormalTransfer,
  fetchWalletSnapshot,
  verifySavedWalletOnChain,
} from "./lib/stellar.js";
import {
  fetchSilentSecurityLog,
  resetSilentSecurityLog,
  triggerMppDuressDispatch,
} from "./lib/mpp.js";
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
  const [securityLog, setSecurityLog] = useState([]);
  const [loading, setLoading] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoStatus, setDemoStatus] = useState("");
  const [globalError, setGlobalError] = useState("");

  useEffect(() => {
    fetchSilentSecurityLog().then((res) => {
      if (res.ok && res.entries.length > 0) {
        setSecurityLog(res.entries);
      }
    });
  }, []);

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

  // Judge Demo Bar: 1-click real Testnet Ed25519 OZ v0.8.0 smart account + DuressPolicy
  async function handleJudgeUnlockReal() {
    setDemoBusy(true);
    setGlobalError("");
    try {
      if (wallet?.isJudgeDemo && snapshot) {
        setScreen("dashboard");
        await refreshSnapshot(wallet.contractId);
        return;
      }
      const deployed = await deployJudgeDemoWallet(setDemoStatus);
      const demoWallet = {
        contractId: deployed.contractId,
        isJudgeDemo: true,
        demoKeys: deployed.demoKeys,
        recoveryAddress: deployed.demoKeys.recoveryAddress,
      };
      setWallet(demoWallet);
      setSnapshot(deployed.snapshot);
      appendTxRecord(deployed.contractId, {
        type: "Deploy Smart Account",
        status: "SETTLED",
        hash: deployed.deployTx,
        detail: "OZ v0.8.0 + DuressPolicy (Judge Demo)",
      });
      appendTxRecord(deployed.contractId, {
        type: "Friendbot Funding",
        status: "SETTLED",
        hash: deployed.fundTx,
        detail: "50 XLM (Testnet)",
      });
      setTxHistory(loadTxRecords(deployed.contractId));
      setScreen("dashboard");
    } catch (err) {
      setGlobalError(`Judge Demo setup failed: ${err?.message || err}`);
    } finally {
      setDemoBusy(false);
      setDemoStatus("");
    }
  }

  // Judge Demo Bar: 1-click real Testnet Duress Freeze + MPP 402 Emergency Dispatch
  async function handleJudgeTriggerDuress() {
    if (!wallet) return;
    if (!wallet.isJudgeDemo) {
      setScreen("duress");
      return;
    }
    setDemoBusy(true);
    setGlobalError("");
    try {
      setDemoStatus("Settling on-chain Duress freeze (1-stroop XLM SAC)…");
      const { hash, snapshot: lockedSnap } =
        await executeJudgeDemoDuressActivation({
          contractId: wallet.contractId,
          duressKp: wallet.demoKeys.duressKp,
        });
      setSnapshot(lockedSnap);
      handleRecordTx({
        type: "Account Sync",
        status: "SETTLED",
        hash,
        detail: "Settled on Stellar Testnet",
      });

      setDemoStatus("Paying HTTP 402 MPP Charge (0.05 XLM) dispatch…");
      const mppRes = await triggerMppDuressDispatch({
        smartAccountId: wallet.contractId,
        vaultFreezeTx: hash,
        lockedAtLedger: lockedSnap.policyState.lockedAtLedger,
        mode: "judge-demo-duress",
      });

      const logEntry = mppRes.ok
        ? mppRes.entry
        : {
            id: `DK-LOCAL-${Date.now()}`,
            timestamp: new Date().toISOString(),
            smartAccountId: wallet.contractId,
            vaultFreezeTx: hash,
            lockedAtLedger: lockedSnap.policyState.lockedAtLedger,
            mppPaymentTx: null,
            mppError: mppRes.error,
          };

      setSecurityLog((prev) => [logEntry, ...prev]);
      // Stay cleanly on Dashboard (Zero-Giveaway!)
      setScreen("dashboard");
    } catch (err) {
      setGlobalError(`Duress trigger failed: ${err?.message || err}`);
    } finally {
      setDemoBusy(false);
      setDemoStatus("");
    }
  }

  async function handleTestLockedTransfer() {
    if (!wallet || !snapshot) {
      return { ok: false, msg: "No active wallet." };
    }
    try {
      if (wallet.isJudgeDemo) {
        await executeJudgeDemoNormalTransfer({
          contractId: wallet.contractId,
          normalKp: wallet.demoKeys.normalKp,
          recipient: snapshot.policyState.recoveryAddress,
          amountXlm: "1",
        });
      } else {
        await executeNormalTransfer({
          contractId: wallet.contractId,
          normalCred: wallet.normalCred,
          recipient: snapshot.policyState.recoveryAddress,
          amountXlm: "1",
        });
      }
      return { ok: false, msg: "UNEXPECTED: Transfer succeeded while locked!" };
    } catch (err) {
      const msg = err?.message || String(err);
      handleRecordTx({
        type: "Transfer Attempt",
        status: "REJECTED ON-CHAIN",
        detail: msg,
      });
      return { ok: true, msg };
    }
  }

  async function handleResetDemo() {
    clearWalletSession();
    await resetSilentSecurityLog();
    setSavedWallet(null);
    setWallet(null);
    setSnapshot(null);
    setTxHistory([]);
    setSecurityLog([]);
    setGlobalError("");
    setScreen("welcome");
  }

  return (
    <div className="app-shell">
      {/* Zero-Giveaway Topbar: never displays a red LOCKED / Duress alert */}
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
          {wallet && (
            <span className="pill pill-unlocked">
              <span className="pill-dot" />
              Connected
            </span>
          )}
        </div>
      </header>

      <main className="main-container" style={{ paddingBottom: 96 }}>
        {globalError && (
          <div className="notice notice-error" style={{ marginBottom: 16 }}>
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
            onLocked={(newSnap, logEntry) => {
              setSnapshot(newSnap);
              if (logEntry) {
                setSecurityLog((prev) => [logEntry, ...prev]);
              }
            }}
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

      <JudgeDemoBar
        wallet={wallet}
        snapshot={snapshot}
        securityLog={securityLog}
        demoBusy={demoBusy}
        demoStatus={demoStatus}
        onUnlockReal={handleJudgeUnlockReal}
        onTriggerDuress={handleJudgeTriggerDuress}
        onTestLockedTransfer={handleTestLockedTransfer}
        onOpenRecovery={() => setScreen("recovery")}
        onResetDemo={handleResetDemo}
      />
    </div>
  );
}
