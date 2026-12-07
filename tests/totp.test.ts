// Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { base32Decode, base32Encode, newTotpSecret, totpAt, verifyTotp } from "../src/worker/totp.ts";

const RFC_SECRET = new TextEncoder().encode("12345678901234567890");

test("RFC 6238 test vectors (SHA-1, 8 digits)", async () => {
  for (const [seconds, expected] of [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
  ] as const) {
    assert.equal(await totpAt(RFC_SECRET, Math.floor(seconds / 30), 8), expected);
  }
});

test("base32 round trip", () => {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.equal(base32Encode(RFC_SECRET), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
});

test("verify accepts this step and its neighbours only", async () => {
  const secret = newTotpSecret();
  const now = Date.UTC(2026, 11, 7, 12, 0, 0);
  const step = Math.floor(now / 30000);
  const code = await totpAt(base32Decode(secret), step);
  assert.equal(await verifyTotp(secret, code, now), true);
  assert.equal(await verifyTotp(secret, code, now + 30_000), true);
  assert.equal(await verifyTotp(secret, code, now + 120_000), false);
  assert.equal(await verifyTotp(secret, "abc", now), false);
});
