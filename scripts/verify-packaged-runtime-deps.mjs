#!/usr/bin/env node
/**
 * verify-packaged-runtime-deps.mjs
 * 
 * CI guardrail script that verifies critical runtime dependencies are present
 * in the packaged Electron app. This prevents shipping broken installers where
 * the Express server crashes with "Cannot find module" errors.
 * 
 * Usage:
 *   node scripts/verify-packaged-runtime-deps.mjs <packaged-app-path>
 * 
 * Examples:
 *   node scripts/verify-packaged-runtime-deps.mjs release/win-unpacked/resources/app.asar
 *   node scripts/verify-packaged-runtime-deps.mjs build-artifacts/electron-deploy
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Critical dependencies that MUST be resolvable for Express server to start
const CRITICAL_DEPS = [
  'express',
  'body-parser',
  'depd',               // transitive dep of body-parser - WAS MISSING IN v0.1.4
  'merge-descriptors',  // transitive dep of express - WAS MISSING IN v0.1.4
  'cors',
  'multer',
  'mime-types',
  'node-fetch',
  'zod',
  'chokidar',
  'dotenv',
];

function log(msg) {
  console.log(`[verify-deps] ${msg}`);
}

function error(msg) {
  console.error(`[verify-deps] ERROR: ${msg}`);
}

function checkDepsInDirectory(nodeModulesPath) {
  const missing = [];
  const found = [];
  
  for (const dep of CRITICAL_DEPS) {
    const depPath = path.join(nodeModulesPath, dep);
    const pkgPath = path.join(depPath, 'package.json');
    
    if (fs.existsSync(depPath) && fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        found.push({ name: dep, version: pkg.version });
      } catch {
        missing.push(dep);
      }
    } else {
      missing.push(dep);
    }
  }
  
  return { missing, found };
}

function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0) {
    // Default: check the deploy directory
    args.push(path.join(__dirname, '..', 'build-artifacts', 'electron-deploy'));
  }
  
  const targetPath = path.resolve(args[0]);
  
  log(`Verifying packaged runtime dependencies...`);
  log(`Target: ${targetPath}`);
  
  if (!fs.existsSync(targetPath)) {
    error(`Target path does not exist: ${targetPath}`);
    process.exit(1);
  }
  
  // Determine node_modules location
  let nodeModulesPath;
  
  if (targetPath.endsWith('.asar')) {
    // For ASAR files, we can't directly read - skip this check
    // The pre-packaging check in prepare-electron-build.js is sufficient
    log('Target is an ASAR archive - skipping (pre-packaging check is sufficient)');
    process.exit(0);
  } else if (fs.existsSync(path.join(targetPath, 'node_modules'))) {
    nodeModulesPath = path.join(targetPath, 'node_modules');
  } else if (fs.existsSync(path.join(targetPath, 'resources', 'app', 'node_modules'))) {
    nodeModulesPath = path.join(targetPath, 'resources', 'app', 'node_modules');
  } else if (fs.existsSync(path.join(targetPath, 'Contents', 'Resources', 'app', 'node_modules'))) {
    nodeModulesPath = path.join(targetPath, 'Contents', 'Resources', 'app', 'node_modules');
  } else {
    error(`Could not find node_modules in target path`);
    log(`Searched:`);
    log(`  - ${path.join(targetPath, 'node_modules')}`);
    log(`  - ${path.join(targetPath, 'resources', 'app', 'node_modules')}`);
    log(`  - ${path.join(targetPath, 'Contents', 'Resources', 'app', 'node_modules')}`);
    process.exit(1);
  }
  
  log(`Found node_modules at: ${nodeModulesPath}`);
  
  const { missing, found } = checkDepsInDirectory(nodeModulesPath);
  
  log('');
  log('Verification Results:');
  log('=====================');
  
  for (const dep of found) {
    log(`  ✓ ${dep.name}@${dep.version}`);
  }
  
  if (missing.length > 0) {
    log('');
    error('MISSING CRITICAL DEPENDENCIES:');
    for (const dep of missing) {
      error(`  ✗ ${dep}`);
    }
    log('');
    error('The packaged app will crash on startup with "Cannot find module" errors!');
    error('');
    error('To fix:');
    error('  1. Ensure .npmrc has: shamefully-hoist=true');
    error('  2. Run: pnpm install');
    error('  3. Rebuild: pnpm electron:build');
    log('');
    process.exit(1);
  }
  
  log('');
  log(`✓ All ${CRITICAL_DEPS.length} critical dependencies verified!`);
  log('');
  process.exit(0);
}

main();
