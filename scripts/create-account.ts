import { loadEnvConfig } from '@next/env';
import { createInterface } from 'node:readline/promises';
import { createAuth } from '../src/server/auth';
import { getPool } from '../src/server/db';
import { provisionMember } from '../src/server/provision-member';

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error('Account creation requires an interactive terminal.');
  process.stdout.write('Password (12–128 characters, input hidden): ');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let password = '';
  try {
    for await (const chunk of process.stdin) {
      for (const char of String(chunk)) {
        if (char === '\u0003') throw new Error('Cancelled.');
        if (char === '\r' || char === '\n') return password;
        if (char === '\u007f' || char === '\b')
          password = password.slice(0, -1);
        else if (char >= ' ' && password.length < 128) password += char;
      }
    }
    throw new Error('Input ended before the password was entered.');
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write('\n');
  }
}

async function main() {
  loadEnvConfig(process.cwd());
  if (!process.stdin.isTTY)
    throw new Error('Account creation requires an interactive terminal.');
  const prompts = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const displayName = await prompts.question('Display name: ');
  const email = await prompts.question('Email: ');
  const householdName = await prompts.question(
    'Household name (used for first account): ',
  );
  const timeZone = await prompts.question(
    'IANA time zone (for example America/Phoenix): ',
  );
  prompts.close();
  const password = await readPassword();
  const pool = getPool();
  try {
    await provisionMember(pool, createAuth(pool, { allowSignUp: true }), {
      displayName,
      email,
      password,
      householdName,
      timeZone,
    });
    console.log('Account provisioned.');
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    'Account creation failed:',
    error instanceof Error ? error.message : 'unknown error',
  );
  process.exitCode = 1;
});
