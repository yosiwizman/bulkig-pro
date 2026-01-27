#!/usr/bin/env node
/**
 * CI smoke test: Verify server can handle port conflicts gracefully
 * 
 * This test validates that:
 * 1. The server can detect when the preferred port is in use
 * 2. The server automatically falls back to an available port
 * 3. The port file is written correctly
 */

import net from 'net';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';

const PREFERRED_PORT = 4011;
const TEST_TIMEOUT_MS = 30000;

console.log('\n=== Port Fallback Test ===\n');

// Create a test data directory
const testDataDir = path.join(os.tmpdir(), `bulkig-test-${Date.now()}`);
fs.mkdirSync(testDataDir, { recursive: true });
console.log(`Test data dir: ${testDataDir}`);

// Block the preferred port with a dummy server
let blockingServer;
try {
  blockingServer = net.createServer();
  await new Promise((resolve, reject) => {
    blockingServer.once('error', reject);
    blockingServer.listen(PREFERRED_PORT, '127.0.0.1', () => {
      console.log(`✅ Blocking server listening on port ${PREFERRED_PORT}`);
      resolve();
    });
  });
} catch (err) {
  console.error(`❌ Failed to start blocking server: ${err.message}`);
  process.exit(1);
}

// Start the actual server (should fall back to next available port)
console.log('\nStarting BulkIG server (should use fallback port)...');
const serverEntry = path.join(process.cwd(), 'apps', 'ig-poster', 'dist', 'index.js');

if (!fs.existsSync(serverEntry)) {
  console.error(`❌ Server entry not found: ${serverEntry}`);
  console.error('Run `pnpm build` first');
  blockingServer.close();
  process.exit(1);
}

const serverProcess = spawn(process.execPath, [serverEntry], {
  env: {
    ...process.env,
    IG_POSTER_PORT: String(PREFERRED_PORT),
    BULKIG_PRO_DATA_DIR: testDataDir,
    INBOX_PATH: path.join(testDataDir, 'inbox'),
    IG_MOCK: 'true', // Run in mock mode for testing
    NODE_ENV: 'test',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverOutput = '';
let serverErrors = '';

serverProcess.stdout.on('data', (data) => {
  const msg = data.toString();
  serverOutput += msg;
  console.log(`[SERVER] ${msg.trim()}`);
});

serverProcess.stderr.on('data', (data) => {
  const msg = data.toString();
  serverErrors += msg;
  console.error(`[SERVER ERROR] ${msg.trim()}`);
});

// Wait for server to start and write port file
await new Promise((resolve) => setTimeout(resolve, 5000));

// Check if port file was created
const portFilePath = path.join(testDataDir, '.server-port');
if (!fs.existsSync(portFilePath)) {
  console.error(`❌ Port file not created: ${portFilePath}`);
  console.error('\nServer output:', serverOutput);
  console.error('\nServer errors:', serverErrors);
  serverProcess.kill();
  blockingServer.close();
  process.exit(1);
}

// Read the port file
const actualPort = parseInt(fs.readFileSync(portFilePath, 'utf8').trim(), 10);
console.log(`\n✅ Port file created: ${portFilePath}`);
console.log(`✅ Server using port: ${actualPort}`);

// Verify it's NOT the blocked port
if (actualPort === PREFERRED_PORT) {
  console.error(`❌ Server used blocked port ${PREFERRED_PORT} instead of falling back!`);
  serverProcess.kill();
  blockingServer.close();
  process.exit(1);
}

// Verify the port is valid
if (isNaN(actualPort) || actualPort < 1024 || actualPort > 65535) {
  console.error(`❌ Invalid fallback port: ${actualPort}`);
  serverProcess.kill();
  blockingServer.close();
  process.exit(1);
}

console.log(`✅ Fallback port is valid and different from preferred: ${actualPort} (preferred was ${PREFERRED_PORT})`);

// Try to connect to the actual port
try {
  const healthUrl = `http://localhost:${actualPort}/health`;
  console.log(`\nTesting connection to ${healthUrl}...`);
  
  const response = await fetch(healthUrl, { signal: AbortSignal.timeout(5000) });
  if (response.ok) {
    console.log(`✅ Server responding on fallback port ${actualPort}`);
  } else {
    console.warn(`⚠️  Server responded but not OK: ${response.status}`);
  }
} catch (err) {
  console.error(`❌ Failed to connect to server: ${err.message}`);
  serverProcess.kill();
  blockingServer.close();
  process.exit(1);
}

// Cleanup
console.log('\n=== Cleanup ===');
serverProcess.kill();
blockingServer.close();

// Remove test data dir
try {
  fs.rmSync(testDataDir, { recursive: true, force: true });
  console.log(`✅ Removed test data dir: ${testDataDir}`);
} catch (err) {
  console.warn(`⚠️  Failed to remove test data dir: ${err.message}`);
}

console.log('\n✅ Port fallback test PASSED\n');
process.exit(0);
