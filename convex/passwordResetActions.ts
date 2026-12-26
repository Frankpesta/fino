"use node";

// Password hashing needs Node's native scrypt -- see convex/passwordHashing.ts.
import { v } from "convex/values";
import { modifyAccountCredentials, invalidateSessions } from "@convex-dev/auth/server";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { derivePasswordHash } from "./passwordHashing";

export const confirmReset = action({
  args: { email: v.string(), code: v.string(), newPassword: v.string() },
  handler: async (ctx, args) => {
    if (args.newPassword.length < 8) {
      throw new Error("New password must be at least 8 characters");
    }

    // Before consuming the code, so a hashing failure doesn't burn it.
    const secret = await derivePasswordHash(args.newPassword);

    const { userId, email } = await ctx.runMutation(
      internal.passwordReset.validateAndConsumeResetCodeInternal,
      { email: args.email, code: args.code },
    );

    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: email, secret },
    });

    // Unlike an authenticated password change, there's no "current session"
    // to keep alive here -- the user wasn't signed in (that's the whole
    // point of forgot-password). Sign out everywhere; they log back in
    // fresh with the new password.
    await invalidateSessions(ctx, { userId, except: [] });

    await ctx.scheduler.runAfter(0, internal.emails.sendSecurityNotice, {
      userId,
      message:
        "Your password was just reset via the forgot-password flow. If this wasn't you, contact support immediately.",
    });
  },
});
