import { createVerify } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createTokenSource, parseKey } from "../../src/main/google-key";
import { madeUpKey } from "../made-up-key";

test("only a service account key is accepted", () => {
  const { file, key } = madeUpKey();
  expect(parseKey(file)).toEqual(key);
  for (const wrong of ["", "[]", '{"type":"service_account"}', file.replace("BEGIN PRIVATE", "BEGIN"), file.replace("demo-shop", "../demo")]) {
    expect(parseKey(wrong)).toBeNull();
  }
});

test("the key is exchanged for a token with a signed request, once an hour", async () => {
  vi.useFakeTimers();
  const { key, publicKey } = madeUpKey();
  const request = vi.fn(async (_address: unknown, _init?: RequestInit) => Response.json({ access_token: "made-up", expires_in: 3600 }));
  const token = createTokenSource(key, request as unknown as typeof fetch);
  expect([await token(), await token()]).toEqual(["made-up", "made-up"]);
  expect(request).toHaveBeenCalledTimes(1);

  const [address, init] = request.mock.calls[0] ?? [];
  expect(address).toBe("https://oauth2.googleapis.com/token");
  const [head = "", claims = "", signature = ""] = ((init?.body as URLSearchParams).get("assertion") ?? "").split(".");
  expect(createVerify("RSA-SHA256").update(`${head}.${claims}`).verify(publicKey, signature, "base64url")).toBe(true);
  const now = Math.floor(Date.now() / 1000);
  expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toEqual({
    iss: key.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: address, iat: now, exp: now + 3600,
  });
  // The private key itself is never sent
  expect(String(init?.body)).not.toContain("PRIVATE");

  vi.advanceTimersByTime(3600 * 1000);
  await token();
  expect(request).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

test("a refused key says why", async () => {
  const refuse = async () => Response.json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, { status: 400 });
  await expect(createTokenSource(madeUpKey().key, refuse as unknown as typeof fetch)()).rejects.toThrow("Invalid JWT Signature.");
});
