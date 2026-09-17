const { spawn, execSync } = require('child_process');
const net = require('net');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 3000;

let nextProcess = null;
let electronProcess = null;

function log(msg) {
  console.log(`[opero:dev] ${msg}`);
}

function waitForPort(port, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    function tryConnect() {
      const socket = net.createConnection({ port }, () => {
        socket.destroy();
        resolve();
      });
      socket.on('error', () => {
        if (Date.now() - start > timeout) {
          reject(new Error(`Port ${port} not available after ${timeout}ms`));
        } else {
          setTimeout(tryConnect, 500);
        }
      });
    }
    tryConnect();
  });
}

function killProcess(proc) {
  if (proc && !proc.killed) {
    try { proc.kill(); } catch {}
  }
}

async function main() {
  log('Step 1: Compiling preload.ts...');
  execSync('npx tsc -p electron/tsconfig.json', { cwd: ROOT, stdio: 'inherit' });
  log('Preload compiled to electron/dist/preload.js');

  log('Step 2: Bundling main.ts with esbuild...');
  execSync(
    'npx esbuild electron/main.ts --bundle --platform=node --format=cjs --outfile=electron/dist/main.js --external:electron --external:@prisma/client --external:playwright-core --external:chromium-bidi --tsconfig=tsconfig.json',
    { cwd: ROOT, stdio: 'inherit' }
  );
  log('Main bundled to electron/dist/main.js');

  log('Step 3: Starting Next.js dev server...');
  nextProcess = spawn('npx', ['next', 'dev', '-p', String(PORT)], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: true,
  });

  log(`Waiting for port ${PORT}...`);
  await waitForPort(PORT);
  log(`Port ${PORT} is ready`);

  log('Step 4: Starting Electron...');
  const electronBin = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  const mainScript = path.join(__dirname, 'dist', 'main.js');

  electronProcess = spawn(electronBin, [mainScript, '--no-sandbox'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_DEV_URL: `http://localhost:${PORT}`,
      NODE_ENV: 'development',
    },
  });

  electronProcess.on('close', (code) => {
    log(`Electron exited with code ${code}`);
    cleanup();
    process.exit(code || 0);
  });

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

function cleanup() {
  log('Cleaning up...');
  killProcess(electronProcess);
  killProcess(nextProcess);
  process.exit(0);
}

main().catch((err) => {
  console.error('[opero:dev] Fatal error:', err);
  cleanup();
  process.exit(1);
});
