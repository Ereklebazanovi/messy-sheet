import { generateKeyPairSync } from "node:crypto";

/** A key file with the right form that opens nothing. Google has never seen it. */
export function madeUpKey(project = "demo-shop") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const key = { project_id: project, client_email: `robot@${project}.iam.gserviceaccount.com`, private_key: privateKey };
  return { key, publicKey, file: JSON.stringify({ type: "service_account", ...key }) };
}
