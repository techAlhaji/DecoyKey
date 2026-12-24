import { Buffer } from "buffer";
import { startRegistration, startAuthentication } from "@simplewebauthn/browser";
import { xdr } from "@stellar/stellar-sdk";
import { createWebAuthnSigner, generateChallenge } from "smart-account-kit";
import { CONFIG } from "../config.js";

const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_HALF_N = P256_N >> 1n;

// RFC 5480 SubjectPublicKeyInfo (SPKI) DER prefix for uncompressed EC prime256v1 (secp256r1)
const P256_SPKI_PREFIX = new Uint8Array([
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
  0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
]);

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

/**
 * Validate and extract a 65-byte uncompressed secp256r1 public key from
 * a standard 91-byte RFC 5480 SubjectPublicKeyInfo (SPKI) DER buffer.
 */
export function parseP256SpkiPublicKey(spki) {
  if (!(spki instanceof Uint8Array) || spki.length !== 91) {
    throw new Error(
      `Invalid SPKI public key length: expected 91 bytes for uncompressed P-256, got ${spki?.length ?? 0}.`
    );
  }
  for (let i = 0; i < P256_SPKI_PREFIX.length; i++) {
    if (spki[i] !== P256_SPKI_PREFIX[i]) {
      throw new Error(
        "Unsupported SPKI key algorithm or curve: expected EC prime256v1 (secp256r1) SubjectPublicKeyInfo."
      );
    }
  }
  const pub65 = spki.slice(26);
  if (pub65.length !== 65 || pub65[0] !== 0x04) {
    throw new Error(
      "Invalid secp256r1 point encoding: expected 65-byte uncompressed point (0x04 prefix)."
    );
  }
  let allZero = true;
  for (let i = 1; i < 65; i++) {
    if (pub65[i] !== 0) {
      allZero = false;
      break;
    }
  }
  if (allZero) {
    throw new Error("Invalid secp256r1 public key: point coordinates are all zero.");
  }
  return pub65;
}

function extractUncompressedP256PublicKey(regResp) {
  const spkiB64u = regResp?.response?.publicKey;
  if (!spkiB64u) {
    throw new Error(
      "This browser/authenticator did not return a secp256r1 SPKI public key. Use a modern Chromium, Safari, or Firefox browser with WebAuthn Level 2 support."
    );
  }
  const spki = base64UrlToBytes(spkiB64u);
  return parseP256SpkiPublicKey(spki);
}

/**
 * Strictly parse an ASN.1 DER ECDSA signature (SEQUENCE { INTEGER r, INTEGER s }),
 * validate non-zero scalar bounds (< P256_N), and return low-S normalized 64-byte compact format.
 */
export function derToCompactLowS(der) {
  if (!(der instanceof Uint8Array) || der.length < 8) {
    throw new Error("Malformed DER ECDSA signature: input too short.");
  }
  if (der[0] !== 0x30) {
    throw new Error("Malformed DER ECDSA signature: missing SEQUENCE tag (0x30).");
  }
  const seqLen = der[1];
  if (seqLen >= 0x80) {
    throw new Error("Malformed DER ECDSA signature: long-form length is unsupported.");
  }
  if (seqLen !== der.length - 2) {
    throw new Error("Malformed DER ECDSA signature: SEQUENCE length mismatch.");
  }

  let offset = 2;
  if (offset + 2 > der.length || der[offset++] !== 0x02) {
    throw new Error("Malformed DER ECDSA signature: missing INTEGER tag for r.");
  }
  const rLen = der[offset++];
  if (rLen < 1 || rLen > 33 || offset + rLen + 2 > der.length) {
    throw new Error("Malformed DER ECDSA signature: invalid r INTEGER length.");
  }
  const rBytes = der.slice(offset, offset + rLen);
  if ((rBytes[0] & 0x80) !== 0) {
    throw new Error("Malformed DER ECDSA signature: negative r INTEGER.");
  }
  if (rLen > 1 && rBytes[0] === 0x00 && (rBytes[1] & 0x80) === 0) {
    throw new Error("Malformed DER ECDSA signature: non-minimal leading zero in r.");
  }
  offset += rLen;

  if (der[offset++] !== 0x02) {
    throw new Error("Malformed DER ECDSA signature: missing INTEGER tag for s.");
  }
  const sLen = der[offset++];
  if (sLen < 1 || sLen > 33 || offset + sLen !== der.length) {
    throw new Error("Malformed DER ECDSA signature: invalid s INTEGER length.");
  }
  const sBytes = der.slice(offset, offset + sLen);
  if ((sBytes[0] & 0x80) !== 0) {
    throw new Error("Malformed DER ECDSA signature: negative s INTEGER.");
  }
  if (sLen > 1 && sBytes[0] === 0x00 && (sBytes[1] & 0x80) === 0) {
    throw new Error("Malformed DER ECDSA signature: non-minimal leading zero in s.");
  }

  let r = 0n;
  for (const b of rBytes) r = (r << 8n) | BigInt(b);
  let s = 0n;
  for (const b of sBytes) s = (s << 8n) | BigInt(b);

  if (r === 0n || r >= P256_N || s === 0n || s >= P256_N) {
    throw new Error("Malformed DER ECDSA signature: r or s out of valid P-256 scalar range.");
  }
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
