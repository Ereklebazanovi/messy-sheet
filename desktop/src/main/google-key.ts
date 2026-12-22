import { createPrivateKey, createSign } from "node:crypto";

/** The parts of a service account key file that are used. */
export interface GoogleKey {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** Fixed here and not taken from the key file, so a prepared file cannot send the signed request elsewhere. */
const TOKEN_ADDRESS = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/datastore";

/** Null if the text is not a service account key. */
export function parseKey(text: string): GoogleKey | null {
  try {
    const { type, project_id, client_email, private_key } = JSON.parse(text) as Record<string, unknown>;
    if (type !== "service_account" || typeof project_id !== "string" || typeof client_email !== "string") return null;
    if (typeof private_key !== "string" || !/^[a-z][a-z0-9.:-]+$/.test(project_id)) return null;
    createPrivateKey(private_key);
    return { project_id, client_email, private_key };
  } catch {
    return null;
  }
}

const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");

/** Exchanges the key for access tokens. One token works for an hour, so it is kept until it is almost over. */
export function createTokenSource(key: GoogleKey, request: typeof fetch): () => Promise<string> {
  let token = "";
  let validUntil = 0;
  return async () => {
    if (Date.now() < validUntil) return token;
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: key.client_email, scope: SCOPE, aud: TOKEN_ADDRESS, iat: now, exp: now + 3600 };
    const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}`;
    const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
    const response = await request(TOKEN_ADDRESS, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }),
    });
    const answer = (await response.json()) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!response.ok || !answer.access_token) {
      throw new Error(`Google did not accept the key. ${answer.error_description ?? ""}`.trim());
    }
    token = answer.access_token;
    validUntil = Date.now() + ((answer.expires_in ?? 3600) - 120) * 1000;
    return token;
  };
}
