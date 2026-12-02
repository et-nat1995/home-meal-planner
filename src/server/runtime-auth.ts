import { createAuth, type AppAuth } from './auth';
import { getPool } from './db';

let auth: AppAuth | undefined;

export function getAuth() {
  if (
    !process.env.BETTER_AUTH_SECRET ||
    process.env.BETTER_AUTH_SECRET.length < 32
  ) {
    throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters');
  }
  if (!process.env.BETTER_AUTH_URL)
    throw new Error('BETTER_AUTH_URL is required');
  auth ??= createAuth(getPool());
  return auth;
}
