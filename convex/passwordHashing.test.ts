// @vitest-environment edge-runtime
import { describe, it, expect } from "vitest";
import { convexTest } from "convex-test";
import { Scrypt } from "lucia";
import schema from "./schema";
import { api } from "./_generated/api";
import { derivePasswordHash } from "./passwordHashing";

const modules = import.meta.glob("./**/*.ts");

describe("password hash compatibility with lucia's Scrypt", () => {
  // Every account created before native hashing has a lucia-generated hash.
  it.each(["password123", "pässwörd-ﬁ-Å", "密码🔐 with spaces"])(
    "reproduces and interoperates with lucia hashes for %s",
    async (password) => {
      const stored = await new Scrypt().hash(password);
      expect(await derivePasswordHash(password, stored.split(":")[0])).toBe(stored);
      expect(await new Scrypt().verify(await derivePasswordHash(password), password)).toBe(true);
    },
  );

  it("signs in an existing account whose hash was created by lucia", async () => {
    const t = convexTest(schema, modules);
    const email = "legacy@example.com";
    await t.action(api.auth.signIn, {
      provider: "password",
      params: { email, password: "placeholder-123", flow: "signUp" },
    });
    const legacyHash = await new Scrypt().hash("legacy-password");
    await t.run(async (ctx) => {
      const account = await ctx.db.query("authAccounts").first();
      await ctx.db.patch(account!._id, { secret: legacyHash });
    });

    const result = await t.action(api.auth.signIn, {
      provider: "password",
      params: { email, password: "legacy-password", flow: "signIn" },
    });
    expect(result.tokens).toBeTruthy();

    // The stored hash itself must never work as a password.
    for (const password of ["wrong-password", legacyHash]) {
      await expect(
        t.action(api.auth.signIn, {
          provider: "password",
          params: { email, password, flow: "signIn" },
        }),
      ).rejects.toThrow(/invalid credentials/i);
    }
  });

  it("rejects sign-in for an unknown email", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.action(api.auth.signIn, {
        provider: "password",
        params: { email: "nobody@example.com", password: "password123", flow: "signIn" },
      }),
    ).rejects.toThrow(/invalid credentials/i);
  });

  it("rejects signing up again with an existing email", async () => {
    const t = convexTest(schema, modules);
    const params = { email: "dupe@example.com", password: "password123", flow: "signUp" };
    await t.action(api.auth.signIn, { provider: "password", params });
    await expect(
      t.action(api.auth.signIn, { provider: "password", params }),
    ).rejects.toThrow(/already exists/i);
  });
});
