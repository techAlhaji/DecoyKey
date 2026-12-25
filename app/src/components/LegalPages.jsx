import React from "react";
import { CONFIG } from "../config.js";

export function TermsOfServiceView({ onBack }) {
  return (
    <div className="narrow-container stack-md legal-doc">
      <div className="row-between">
        <div>
          <span className="eyebrow">Legal Notice</span>
          <h1 className="section-title" style={{ marginTop: 4 }}>
            Terms of Service
          </h1>
        </div>
        <button className="btn btn-ghost" onClick={onBack}>
          Back
        </button>
      </div>

      <div className="notice notice-warn">
        <strong>Prototype and legal review notice:</strong> DecoyKey is a
        Stellar Testnet demonstration built for Stellar Hacks: Full Orbit. It is
        not a production financial service and has not undergone independent
        legal review or third-party smart-contract security auditing.
      </div>

      <div className="panel stack-sm">
        <p className="muted" style={{ marginTop: 0 }}>
          Effective date: December 24, 2026 | Network scope: Stellar Testnet only
        </p>

        <h3>1. Testnet-Only Scope and No Real Asset Support</h3>
        <p>
          DecoyKey operates exclusively on the Stellar Testnet (
          <span className="mono">{CONFIG.networkPassphrase}</span>). Testnet XLM
          has no monetary value. You must not send real mainnet funds, import
          production secret keys, or rely on this interface to custody assets of
          value.
        </p>

        <h3>2. Non-Custodial Architecture and User Responsibility</h3>
        <p>
          DecoyKey does not custody your passkeys, private keys, or recovery
          secrets. Normal and duress credentials are created and retained by
          your browser or platform authenticator via WebAuthn. If you lose
          access to your configured recovery address while a smart account is
          locked on-chain, the smart contract cannot be unlocked by the DecoyKey
          maintainers.
        </p>

        <h3>3. Security Model Limitations</h3>
        <p>
          DecoyKey enforces duress lockdown through the deployed Soroban{" "}
          <span className="mono">DuressPolicy</span> contract on Stellar
          Testnet. You acknowledge the documented limitations of this model:
        </p>
        <ul>
          <li>
            WebAuthn distinguishes independently registered credentials, not
            individual biometric fingers.
          </li>
          <li>
            DecoyKey cannot prevent asset loss if an attacker compels
            authentication using your normal credential.
          </li>
          <li>
            Pre-existing SEP-41 token allowances granted outside the wallet are
            not intercepted by the smart-account policy.
          </li>
          <li>
            Duress activation transactions consume standard Stellar network fees
            even when the transferred principal is returned to the same account.
          </li>
        </ul>

        <h3>4. Third-Party Infrastructure</h3>
        <p>
          Using the application causes your browser to communicate with external
          network infrastructure, including Stellar Testnet Soroban RPC, Stellar
          Friendbot, Stellar Expert links, and an optional HTTP 402 MPP Charge
          dispatch server. Availability of those services is outside our
          control.
        </p>

        <h3>5. Disclaimer of Warranties and Limitation of Liability</h3>
        <p>
          This software is provided as-is for technical demonstration and
          evaluation, without warranties of any kind, express or implied. Before
          any mainnet or commercial deployment, independent smart-contract
          auditing and formal legal review of these terms are required.
        </p>
      </div>
    </div>
  );
}

export function PrivacyPolicyView({ onBack }) {
  return (
    <div className="narrow-container stack-md legal-doc">
      <div className="row-between">
        <div>
          <span className="eyebrow">Legal Notice</span>
          <h1 className="section-title" style={{ marginTop: 4 }}>
            Privacy Policy
          </h1>
        </div>
        <button className="btn btn-ghost" onClick={onBack}>
          Back
        </button>
      </div>

      <div className="notice notice-warn">
        <strong>Prototype and legal review notice:</strong> This policy
        describes the actual data handling of the DecoyKey Stellar Testnet
        demonstration. It does not claim regulatory certification and requires
        formal legal review before any production launch.
      </div>

      <div className="panel stack-sm">
        <p className="muted" style={{ marginTop: 0 }}>
          Effective date: December 24, 2026 | Network scope: Stellar Testnet only
        </p>

        <h3>1. Data We Do Not Collect or Persist</h3>
        <p>
          DecoyKey does not run third-party analytics, advertising trackers, or
          user-account databases. Private passkey material never leaves your
          authenticator. Recovery secret keys entered on the Recovery screen are
          held strictly in transient React component memory for local signing
          and are cleared upon completion, cancellation, authentication
          mismatch, or navigation away from the screen.
        </p>

        <h3>2. Browser Local Storage</h3>
        <p>
          To allow wallet reconnection across page reloads, the application
          stores only public metadata in browser{" "}
          <span className="mono">localStorage</span>:
        </p>
        <ul>
          <li>Smart-account contract ID (public C-address).</li>
          <li>
            Public WebAuthn credential identifiers and uncompressed P-256 public
            keys for the Normal and Duress signers.
          </li>
          <li>Public recovery G-address.</li>
          <li>
            Session transaction history entries (type, status, and public
            Testnet transaction hashes).
          </li>
        </ul>
        <p>
          You can clear this stored metadata at any time using Reset Demo in the
          bottom bar or by clearing your browser site data.
        </p>

        <h3>3. Public Blockchain Data</h3>
        <p>
          Transactions submitted through DecoyKey are broadcast to the public
          Stellar Testnet ledger. Contract addresses, public keys, balances,
          lock states, recovery requests, and transaction hashes are permanently
          public and visible on Stellar Expert.
        </p>

        <h3>4. Network Requests to External Services</h3>
        <p>
          When you interact with DecoyKey, your browser makes direct HTTPS
          requests to:
        </p>
        <ul>
          <li>
            Stellar Testnet RPC (<span className="mono">{CONFIG.rpcUrl}</span>)
            for state reads, simulation, and transaction submission.
          </li>
          <li>
            Stellar Friendbot for Testnet account funding during wallet
            creation.
          </li>
          <li>
            The configured MPP Charge server (if running) to log duress dispatch
            events and settle HTTP 402 Testnet charges.
          </li>
          <li>
            Google Fonts to load the Playfair Display, Montserrat, and JetBrains
            Mono typefaces.
          </li>
        </ul>
        <p>
          Those endpoints receive standard HTTP request metadata such as IP
          address and user-agent headers according to their respective policies.
        </p>
      </div>
    </div>
  );
}
