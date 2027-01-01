import { betterAuth } from 'better-auth';
import type { Pool } from 'pg';

// The sign-up-enabled instance is only for the local provisioning command.
// Never expose it through a web handler.
export function createAuth(
  pool: Pool,
  options: { allowSignUp?: boolean } = {},
) {
  return betterAuth({
    database: pool,
    emailAndPassword: {
      enabled: true,
      disableSignUp: !options.allowSignUp,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: false,
    },
    session: {
      expiresIn: 60 * 60 * 24,
      updateAge: 60 * 60 * 12,
      cookieCache: { enabled: false },
    },
    rateLimit: { enabled: true, window: 60, max: 20 },
    advanced: {
      useSecureCookies: process.env.NODE_ENV === 'production',
      // Visitors can fake X-Forwarded-For, so count sign-in attempts for
      // everyone together instead of per address.
      // shortcut: someone guessing passwords can briefly block sign-in for the
      // household too; read the address from a trusted proxy once there is one.
      ipAddress: { ipAddressHeaders: [] },
    },
  });
}
export type AppAuth = ReturnType<typeof createAuth>;
