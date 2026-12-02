import EmbeddedPostgres from 'embedded-postgres';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';

const dir = await mkdtemp(join(tmpdir(), 'meal-planner-test-'));
const port = 30000 + Math.floor(Math.random() * 20000);
const password = randomBytes(24).toString('hex');
const pg = new EmbeddedPostgres({
  databaseDir: join(dir, 'db'),
  user: 'tester',
  password,
  port,
  persistent: true,
  onLog: () => {},
  onError: (error) => console.error(error),
});
let started = false;
try {
  await pg.initialise();
  await pg.start();
  started = true;
  const databaseUrl = `postgresql://tester:${password}@127.0.0.1:${port}/postgres`;
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    TEST_DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: 'integration-test-secret-not-for-real-use-123456789',
    BETTER_AUTH_URL: 'http://localhost:3000',
  };
  async function run(args) {
    const child = spawn(process.execPath, args, { stdio: 'inherit', env });
    return new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
  }
  const migrationStatus = await run(['--import', 'tsx', 'scripts/migrate.ts']);
  process.exitCode =
    migrationStatus === 0
      ? await run([
          '--import',
          'tsx',
          '--test',
          'tests/integration/access.test.ts',
        ])
      : migrationStatus;
} finally {
  if (started) await pg.stop();
  await rm(dir, { recursive: true, force: true });
}
