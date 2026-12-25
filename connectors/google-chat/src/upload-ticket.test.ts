import assert from "node:assert/strict";
import test from "node:test";
import { signUploadTicket, verifyUploadTicket } from "./upload-ticket.ts";

const SECRET = "test-secret-key-with-plenty-of-length-0123456789";

test("signs and verifies a valid upload ticket", async () => {
  const { ticket, payload } = await signUploadTicket(SECRET, {
    userId: "12345",
    spaceName: "spaces/AAAA123",
    filename: "demo.mp4",
    mimeType: "video/mp4",
  });

  const verified = await verifyUploadTicket(SECRET, ticket);
  assert.deepEqual(verified, payload);
});

test("rejects tampered upload ticket", async () => {
  const { ticket } = await signUploadTicket(SECRET, {
    userId: "12345",
    spaceName: "spaces/AAAA123",
    filename: "shot.png",
    mimeType: "image/png",
  });

  const [, sig] = ticket.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      nonce: "fake",
      userId: "99999",
      spaceName: "spaces/EVIL",
      filename: "shot.png",
      mimeType: "image/png",
      exp: Date.now() + 60_000,
    })
  ).toString("base64url");

  await assert.rejects(() => verifyUploadTicket(SECRET, `${tamperedPayload}.${sig}`), /signature/i);
});

test("rejects expired upload ticket", async () => {
  const { ticket } = await signUploadTicket(
    SECRET,
    {
      userId: "12345",
      spaceName: "spaces/AAAA123",
      filename: "shot.png",
      mimeType: "image/png",
    },
    10
  );

  await assert.rejects(
    () => verifyUploadTicket(SECRET, ticket, Date.now() + 20_000),
    /expired/i
  );
});

test("rejects wrong secret", async () => {
  const { ticket } = await signUploadTicket(SECRET, {
    userId: "12345",
    spaceName: "spaces/AAAA123",
    filename: "shot.png",
    mimeType: "image/png",
  });

  await assert.rejects(
    () => verifyUploadTicket("different-secret-key-with-plenty-of-length-987654", ticket),
    /signature/i
  );
});
