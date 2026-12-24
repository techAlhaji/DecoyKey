import { Buffer } from "buffer";
import { startRegistration, startAuthentication } from "@simplewebauthn/browser";
import { xdr } from "@stellar/stellar-sdk";
import { createWebAuthnSigner, generateChallenge } from "smart-account-kit";
import { CONFIG } from "../config.js";

const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_HALF_N = P256_N >> 1n;

export function base64UrlToBytes(b64u) {
  const pad = "=".repeat((4 - (b64u.length % 4)) % 4);
  const b64 = (b64u + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function extractUncompressedP256PublicKey(regResp) {
  const spkiB64u = regResp.response.publicKey;
  if (!spkiB64u) {
    throw new Error(
      "This browser/authenticator did not return a secp256r1 SPKI public key. Use a modern Chromium, Safari, or Firefox browser with WebAuthn Level 2 support."
    );
  }
  const spki = base64UrlToBytes(spkiB64u);
  const pub65 = spki.slice(spki.length - 65);
  if (pub65.length !== 65 || pub65[0] !== 0x04) {
    throw new Error(
      `Unsupported key format returned by authenticator (expected 65-byte uncompressed P-256 key, got ${pub65.length} bytes).`
    );
  }
  return pub65;
}

function derToCompactLowS(der) {
  let offset = 2; // 0x30 <len>
  if (der[offset++] !== 0x02) throw new Error("Malformed DER signature (r tag)");
  const rLen = der[offset++];
  const rBytes = der.slice(offset, offset + rLen);
  offset += rLen;
  if (der[offset++] !== 0x02) throw new Error("Malformed DER signature (s tag)");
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
 * Register an independent WebAuthn P-256 passkey credential.
 * Uses a distinct random `user.id` and empty `excludeCredentials` so two separate
 * credentials (Normal and Duress) can be registered on the same authenticator.
 */
export async function registerPasskeyCredential(roleLabel) {
  if (!window.PublicKeyCredential) {
    throw new Error(
      "WebAuthn is not supported in this browser. Open DecoyKey in a modern HTTPS or localhost browser."
    );
  }
  const challenge = generateChallenge();
  const userIdBytes = crypto.getRandomValues(new Uint8Array(16));
  const userIdB64u = bytesToBase64Url(userIdBytes);
  const tag = roleLabel === "duress" ? "Duress Credential" : "Normal Credential";

  const regResp = await startRegistration({
    optionsJSON: {
      challenge,
      rp: { name: "DecoyKey", id: window.location.hostname },
      user: {
        id: userIdB64u,
        name: `decoykey-${roleLabel}-${userIdB64u.slice(0, 6)}`,
        displayName: `DecoyKey — ${tag}`,
      },
      pubKeyCredParams: [{ alg: -7, type: "public-key" }], // ES256 / secp256r1
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      excludeCredentials: [],
      timeout: 60000,
    },
  });

  const pub65 = extractUncompressedP256PublicKey(regResp);
  return {
    credentialId: regResp.id,
    publicKeyHex: bytesToHex(pub65),
  };
}

/**
 * Build a smart-account-kit@0.11.1 AuthDigestSigner that explicitly requests
 * `cred.credentialId` via WebAuthn `allowCredentials`.
 */
export function makeWebAuthnAuthDigestSigner(cred) {
  const pubBytes = hexToBytes(cred.publicKeyHex);
  const contractSigner = createWebAuthnSigner(
    CONFIG.webauthnVerifierAddress,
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
          `Authenticator returned unexpected credential (${authResp.id}). Expected ${cred.credentialId}.`
        );
      }
      const authenticatorData = base64UrlToBytes(
        authResp.response.authenticatorData
      );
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
