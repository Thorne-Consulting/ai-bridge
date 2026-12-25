const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const HKDF_SALT = textEncoder.encode("gchat-mcp-server:upload-ticket");
const HKDF_INFO = textEncoder.encode("hmac-sha256:upload-ticket:v1");
export const UPLOAD_NONCE_KV_PREFIX = "upload_nonce:";
export const UPLOAD_TICKET_TTL_SECONDS = 300; // 5 minutes

export interface UploadTicketPayload {
  nonce: string;
  userId: string;
  spaceName: string;
  filename: string;
  mimeType: string;
  exp: number; // Unix epoch ms
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): Uint8Array {
  const padded = input
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

function timingSafeEqual(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  if (bytesA.byteLength !== bytesB.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.byteLength; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0;
}

async function deriveSigningKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.trim().length < 16) {
    throw new Error("COOKIE_ENCRYPTION_KEY is missing or too short.");
  }
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    "HKDF",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: HKDF_SALT,
      info: HKDF_INFO,
    },
    keyMaterial,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"]
  );
}

async function computeSignature(secret: string, bodyB64: string): Promise<string> {
  const key = await deriveSigningKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(bodyB64));
  return base64UrlEncode(new Uint8Array(sig));
}

export async function signUploadTicket(
  secret: string,
  params: Omit<UploadTicketPayload, "nonce" | "exp">,
  ttlSeconds = UPLOAD_TICKET_TTL_SECONDS
): Promise<{ ticket: string; payload: UploadTicketPayload }> {
  const payload: UploadTicketPayload = {
    nonce: randomNonce(),
    userId: params.userId,
    spaceName: params.spaceName,
    filename: params.filename,
    mimeType: params.mimeType,
    exp: Date.now() + ttlSeconds * 1000,
  };
  const bodyB64 = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const sigB64 = await computeSignature(secret, bodyB64);
  return { ticket: `${bodyB64}.${sigB64}`, payload };
}

export async function verifyUploadTicket(
  secret: string,
  ticket: string,
  nowMs = Date.now()
): Promise<UploadTicketPayload> {
  const parts = ticket.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Malformed upload ticket.");
  }

  const expectedSig = await computeSignature(secret, parts[0]);
  if (!timingSafeEqual(parts[1], expectedSig)) {
    throw new Error("Invalid upload ticket signature.");
  }

  let payload: UploadTicketPayload;
  try {
    payload = JSON.parse(textDecoder.decode(base64UrlDecode(parts[0]))) as UploadTicketPayload;
  } catch {
    throw new Error("Invalid upload ticket payload.");
  }

  if (
    !payload.nonce ||
    !payload.userId ||
    !payload.spaceName ||
    !payload.filename ||
    !payload.mimeType ||
    typeof payload.exp !== "number"
  ) {
    throw new Error("Incomplete upload ticket payload.");
  }

  if (payload.exp <= nowMs) {
    throw new Error("Upload ticket has expired. Call create_upload_urls to generate a fresh link.");
  }

  return payload;
}
