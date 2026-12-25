import React, { useCallback, useEffect, useState } from "react";
import { WelcomeScreen } from "./components/WelcomeScreen.jsx";
import { CreateWalletScreen } from "./components/CreateWalletScreen.jsx";
import { DashboardScreen } from "./components/DashboardScreen.jsx";
import { NormalTransferView } from "./components/NormalTransferView.jsx";
import { DuressActivationView } from "./components/DuressActivationView.jsx";
import { RecoveryView } from "./components/RecoveryView.jsx";
import { JudgeDemoBar } from "./components/JudgeDemoBar.jsx";
import {
  PrivacyPolicyView,
  TermsOfServiceView,
} from "./components/LegalPages.jsx";
import { VaultMark } from "./components/Icons.jsx";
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
  const [screen, setScreen] = useState("welcome"); // welcome | create | dashboard | transfer | duress | recovery | terms | privacy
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

  function handleReturnFromLegal() {
    setScreen(wallet ? "dashboard" : "welcome");
  }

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

  async function handleJudgeTriggerDuress() {
    if (!wallet) return;
    if (!wallet.isJudgeDemo) {
      setScreen("duress");
      return;
    }
    setDemoBusy(true);
    setGlobalError("");
    try {
      setDemoStatus("Settling on-chain Duress freeze (1-stroop XLM SAC)...");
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

      setDemoStatus("Paying HTTP 402 MPP Charge (0.05 XLM) dispatch...");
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
      return { ok: false, msg: "UNEXPECTED: Transfer succeeded while locked." };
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
      <header className="topbar">
        <div className="topbar-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={() => setScreen(wallet ? "dashboard" : "welcome")}
          >
            <span className="brand-mark" aria-hidden="true">
              <VaultMark size={16} />
            </span>
            <span>DecoyKey</span>
          </button>

          <nav className="topbar-nav" aria-label="Network and connection status">
            <span className="meta-readout">
              <span className="meta-readout-key">Network</span>
              <span className="meta-readout-val is-testnet">
                Stellar Testnet
              </span>
            </span>
            {wallet && (
              <>
                <span className="meta-sep" aria-hidden="true" />
                <span className="meta-readout">
                  <span className="meta-readout-key">Session</span>
                  <span className="meta-readout-val is-connected">Active</span>
                </span>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="main-container">
        {globalError && (
          <div
            className="notice notice-error"
            role="alert"
            style={{ marginBottom: 20 }}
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

        {screen === "terms" && (
          <TermsOfServiceView onBack={handleReturnFromLegal} />
        )}

        {screen === "privacy" && (
          <PrivacyPolicyView onBack={handleReturnFromLegal} />
        )}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>
            DecoyKey | Stellar Testnet demonstration. Do not use with real funds.
          </span>
          <div className="footer-links">
            <button
              id="btn-footer-terms"
              type="button"
              className="footer-link-btn"
              onClick={() => setScreen("terms")}
            >
              Terms of Service
            </button>
            <button
              id="btn-footer-privacy"
              type="button"
              className="footer-link-btn"
              onClick={() => setScreen("privacy")}
            >
              Privacy Policy
            </button>
          </div>
        </div>
      </footer>

      <JudgeDemoBar
        wallet={wallet}
        snapshot={snapshot}
        txHistory={txHistory}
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
