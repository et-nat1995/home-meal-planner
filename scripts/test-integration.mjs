import EmbeddedPostgres from 'embedded-postgres';
import { once } from 'node:events';
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import pgClient from 'pg';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const loopback = '127.0.0.1';

async function freePort() {
  const socket = createServer().listen(0, loopback);
  try {
    await once(socket, 'listening');
    return socket.address().port;
  } finally {
    socket.close();
    await once(socket, 'close');
  }
}

async function run(args, env) {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error(`${args.join(' ')} exited with code ${code}`);
}

async function waitForApp(server, origin) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null || server.signalCode !== null)
      throw new Error(
        'Next.js exited before its authentication route was ready.',
      );
    let response;
    try {
      response = await fetch(`${origin}/api/auth/get-session`, {
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      await sleep(250);
      continue;
    }
    if (response.ok) return;
    throw new Error(
      `Next.js authentication readiness returned ${response.status}.`,
    );
  }
  throw new Error('Next.js did not become ready within 60 seconds.');
}

async function stopApp(server) {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
  try {
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

async function prepareNextFixture(fixture) {
  // Next dev rewrites next-env.d.ts and holds an output lock. Keep those files
  // isolated so the integration suite never modifies or blocks the workspace.
  const root = process.cwd();
  await mkdir(fixture);
  const configs = (await readdir(root)).filter((name) =>
    /^next\.config\.[mc]?[jt]s$/.test(name),
  );
  for (const path of [
    'src',
    'public',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    ...configs,
  ]) {
    await cp(join(root, path), join(fixture, path), { recursive: true });
  }
  await symlink(
    resolve(root, 'node_modules'),
    join(fixture, 'node_modules'),
    'junction',
  );
}

const dir = await mkdtemp(join(tmpdir(), 'meal-planner-test-'));
const port = await freePort();
const password = randomBytes(24).toString('hex');
const postgresLog = [];
const pg = new EmbeddedPostgres({
  databaseDir: join(dir, 'db'),
  user: 'tester',
  password,
  port,
  persistent: true,
  postgresFlags: ['-h', loopback, '-c', 'unix_socket_directories='],
  onLog: (line) => postgresLog.push(line),
  onError: (error) => console.error(error),
});
let started = false;
let app;
try {
  await pg.initialise();
  await pg.start();
  started = true;
  const databaseUrl = `postgresql://tester:${password}@${loopback}:${port}/postgres`;
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    TEST_DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: 'integration-test-secret-not-for-real-use-123456789',
    BETTER_AUTH_URL: 'http://localhost:3000',
  };
  await run(['--import', 'tsx', 'scripts/migrate.ts'], env);
  const database = new pgClient.Pool({ connectionString: databaseUrl });
  try {
    await database.query(await readFile('db/tests/001_core.sql', 'utf8'));
  } finally {
    await database.end();
  }
  // The existing provisioning fixture assumes just one household.
  await run(
    ['--import', 'tsx', '--test', 'tests/integration/access.test.ts'],
    env,
  );

  const directTests = (await readdir('tests/integration'))
    .filter(
      (name) =>
        name.endsWith('.test.ts') &&
        !['access.test.ts', 'planner-http.test.ts'].includes(name),
    )
    .map((name) => join('tests/integration', name))
    .sort();
  if (directTests.length)
    await run(['--import', 'tsx', '--test', ...directTests], env);

  const fixture = join(dir, 'app');
  await prepareNextFixture(fixture);
  const appPort = await freePort();
  const origin = `http://${loopback}:${appPort}`;
  const appEnv = {
    ...env,
    BETTER_AUTH_URL: origin,
    TEST_APP_ORIGIN: origin,
    NEXT_TELEMETRY_DISABLED: '1',
  };
  app = spawn(
    process.execPath,
    [
      'node_modules/next/dist/bin/next',
      'dev',
      '--webpack',
      '--hostname',
      loopback,
      '--port',
      String(appPort),
    ],
    { cwd: fixture, stdio: 'inherit', env: appEnv },
  );
  await waitForApp(app, origin);
  await run(
    ['--import', 'tsx', '--test', 'tests/integration/planner-http.test.ts'],
    appEnv,
  );
} catch (error) {
  if (!started) console.error(postgresLog.slice(-12).join(''));
  console.error(
    'Integration test failed:',
    error ?? 'PostgreSQL failed to start',
  );
  process.exitCode = 1;
} finally {
  try {
    if (app) await stopApp(app);
  } finally {
    try {
      if (started) await pg.stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
