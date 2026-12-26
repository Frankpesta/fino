"use node";

// Native scrypt for password hashing. Convex Auth runs a provider's
// `crypto` callbacks inside its `auth:store` *mutation*, and mutations are
// capped at 1s of execution -- lucia's pure-JS Scrypt could exceed that and
// fail with "Function execution timed out (maximum duration: 1s)". A
// "use node" directive on the calling action doesn't help, since the
// mutation still runs in the default runtime. So the expensive derivation
// happens here, in a Node action, and the mutation only compares/stores the
// result (see `crypto` in convex/auth.ts).
//
// The parameters and "<salt>:<key>" format are exactly lucia's `Scrypt`.
// Changing any of them locks every existing user out of their account.
import { randomBytes, scrypt } from "node:crypto";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";

const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = {
  N: 16384,
  r: 16,
  p: 1,
  // These parameters need just over Node's default 32MB limit.
  maxmem: 64 * 1024 * 1024,
};

// Omit `salt` to hash a new password; pass a stored hash's salt to
// reproduce that hash for verification.
export async function derivePasswordHash(password: string, salt?: string): Promise<string> {
  // The salt is used as its hex *text*, not decoded bytes, matching lucia.
  const saltText = salt ?? randomBytes(16).toString("hex");
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), saltText, KEY_LENGTH, SCRYPT_OPTIONS, (err, derived) =>
      err ? reject(err) : resolve(derived),
    );
  });
  return `${saltText}:${key.toString("hex")}`;
}

// For callers in the default runtime (convex/auth.ts). Node actions should
// call derivePasswordHash directly.
export const derivePasswordHashInternal = internalAction({
  args: { password: v.string(), salt: v.optional(v.string()) },
  returns: v.string(),
  handler: async (_ctx, args) => {
    return await derivePasswordHash(args.password, args.salt);
  },
});
