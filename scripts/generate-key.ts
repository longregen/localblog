import { generateKeyPair } from "../shared/signing.ts";
import { jwkToBase64 } from "../shared/base64.ts";

async function main() {
  const { privateKey, publicKey } = await generateKeyPair();
  const privateKeyJson = JSON.stringify(privateKey);
  const publicKeyB64 = jwkToBase64(publicKey);

  console.log("Private key (keep secret!):");
  console.log(privateKeyJson);
  console.log();

  console.log("Public key:");
  console.log(publicKeyB64);
}

main().catch((error) => {
  console.error("Error generating key:", error);
  Deno.exit(1);
});
