import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  parseP256SpkiPublicKey,
  derToCompactLowS,
} from "../app/src/lib/webauthn.js";

const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_HALF_N = P256_N >> 1n;

function encodeDerInt(val) {
  let hex = val.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const bytes = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.slice(i, i + 2), 16));
  }
  if (bytes[0] & 0x80) bytes.unshift(0x00);
  return new Uint8Array([0x02, bytes.length, ...bytes]);
}

function encodeDerSig(r, s) {
  const rb = encodeDerInt(r);
  const sb = encodeDerInt(s);
  return new Uint8Array([0x30, rb.length + sb.length, ...rb, ...sb]);
}

async function runTests() {
  let passed = 0;
  function test(name, fn) {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  }

  console.log("=== DK-05 WebAuthn SPKI & DER Validation Tests ===");

  // Generate a real WebCrypto ECDSA P-256 keypair (matches real Chrome SPKI output).
  const keyPair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const validSpki = new Uint8Array(
    await webcrypto.subtle.exportKey("spki", keyPair.publicKey)
  );

  test("Accepts genuine WebCrypto P-256 SPKI (91 bytes)", () => {
    const pub65 = parseP256SpkiPublicKey(validSpki);
    assert.equal(pub65.length, 65);
    assert.equal(pub65[0], 0x04);
  });

  test("Rejects truncated SPKI buffer", () => {
    assert.throws(() => parseP256SpkiPublicKey(validSpki.slice(0, 90)), /Invalid SPKI public key length/);
  });

  test("Rejects wrong curve OID in SPKI header", () => {
    const bad = new Uint8Array(validSpki);
    bad[21] ^= 0xff; // corrupt prime256v1 OID
    assert.throws(() => parseP256SpkiPublicKey(bad), /Unsupported SPKI key algorithm or curve/);
  });

  test("Rejects non-0x04 compressed point prefix", () => {
    const bad = new Uint8Array(validSpki);
    bad[26] = 0x02;
    assert.throws(() => parseP256SpkiPublicKey(bad), /Invalid secp256r1 point encoding/);
  });

  test("Rejects all-zero point coordinates", () => {
    const bad = new Uint8Array(validSpki);
    bad.fill(0, 27);
    assert.throws(() => parseP256SpkiPublicKey(bad), /all zero/);
  });

  test("Accepts valid DER signature and normalizes high-S to low-S", () => {
    const r = 123456789012345678901234567890n;
    const highS = P256_N - 42n;
    assert.ok(highS > P256_HALF_N);
    const der = encodeDerSig(r, highS);
    const compact = derToCompactLowS(der);
    assert.equal(compact.length, 64);
    let outS = 0n;
    for (let i = 32; i < 64; i++) outS = (outS << 8n) | BigInt(compact[i]);
    assert.equal(outS, 42n);
  });

  test("Accepts 33-byte r/s with valid leading 0x00 sign pad", () => {
    const highR = (1n << 255n) + 7n;
    const lowS = 99n;
    const der = encodeDerSig(highR, lowS);
    const compact = derToCompactLowS(der);
    assert.equal(compact.length, 64);
    assert.equal(compact[0], 0x80);
  });

  test("Rejects truncated DER input", () => {
    assert.throws(() => derToCompactLowS(new Uint8Array([0x30, 0x04, 0x02, 0x01, 0x01])), /too short/);
  });

  test("Rejects wrong outer SEQUENCE tag", () => {
    const der = encodeDerSig(1n, 2n);
    der[0] = 0x31;
    assert.throws(() => derToCompactLowS(der), /missing SEQUENCE tag/);
  });

  test("Rejects trailing garbage bytes after DER SEQUENCE", () => {
    const der = encodeDerSig(1n, 2n);
    const withGarbage = new Uint8Array([...der, 0x00]);
    assert.throws(() => derToCompactLowS(withGarbage), /SEQUENCE length mismatch/);
  });

  test("Rejects zero r or s scalar", () => {
    assert.throws(() => derToCompactLowS(encodeDerSig(0n, 2n)), /out of valid P-256 scalar range/);
    assert.throws(() => derToCompactLowS(encodeDerSig(1n, 0n)), /out of valid P-256 scalar range/);
  });

  test("Rejects r or s >= P256_N", () => {
    assert.throws(() => derToCompactLowS(encodeDerSig(P256_N, 2n)), /out of valid P-256 scalar range/);
    assert.throws(() => derToCompactLowS(encodeDerSig(1n, P256_N)), /out of valid P-256 scalar range/);
  });

  test("Rejects non-minimal leading zero in DER INTEGER", () => {
    // 0x02 0x02 0x00 0x01 is non-minimal (0x01 does not have high bit set)
    const bad = new Uint8Array([0x30, 0x07, 0x02, 0x02, 0x00, 0x01, 0x02, 0x01, 0x02]);
    assert.throws(() => derToCompactLowS(bad), /non-minimal leading zero/);
  });

  console.log(`\nALL ${passed} WEBAUTHN VALIDATION TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error("WEBAUTHN VALIDATION TEST FAILED:", err);
  process.exit(1);
});
