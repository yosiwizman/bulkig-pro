#!/usr/bin/env node
/**
 * prepare-electron-build.js
 * 
 * Creates a portable, fully-materialized production build using pnpm deploy.
 * This solves the missing transitive dependencies issue (e.g., depd) that occurs
 * when electron-builder packages pnpm's symlinked node_modules.
 * 
 * Usage: node scripts/prepare-electron-build.js
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEPLOY_DIR = path.join(ROOT, 'build-artifacts', 'electron-deploy');
const APP_PACKAGE = '@bulkig-pro/ig-poster';

// Critical runtime dependencies that must be present in the packaged app
const REQUIRED_DEPS = [
  'express',
  'body-parser',
  'depd',        // transitive dep that was missing
  'cors',
  'multer',
  'mime-types',
  'node-fetch',
  'zod',
  'chokidar',
  'dotenv',
];

function log(msg) {
  console.log(`[prepare-electron-build] ${msg}`);
}

function error(msg) {
  console.error(`[prepare-electron-build] ERROR: ${msg}`);
}

function run(cmd, opts = {}) {
  log(`Running: ${cmd}`);
  try {
    execSync(cmd, { 
      stdio: 'inherit', 
      cwd: ROOT,
      shell: true,
      env: {
        ...process.env,
        // Skip postinstall scripts during deploy to avoid electron-builder issues
        PNPM_IGNORE_SCRIPTS: '1',
      },
      ...opts 
    });
  } catch (e) {
    error(`Command failed: ${cmd}`);
    throw e;
  }
}

function verifyDependencies(nodeModulesPath) {
  log('Verifying critical dependencies...');
  const missing = [];
  
  for (const dep of REQUIRED_DEPS) {
    const depPath = path.join(nodeModulesPath, dep);
    const depPackageJson = path.join(depPath, 'package.json');
    
    if (!fs.existsSync(depPath) || !fs.existsSync(depPackageJson)) {
      missing.push(dep);
    }
  }
  
  if (missing.length > 0) {
    error(`Missing dependencies: ${missing.join(', ')}`);
    error('The packaged app will fail at runtime!');
    process.exit(1);
  }
  
  log(`✓ All ${REQUIRED_DEPS.length} critical dependencies verified`);
}

function main() {
  log('Starting electron build preparation...');
  log(`Deploy target: ${DEPLOY_DIR}`);
  
  // Clean previous deploy
  if (fs.existsSync(DEPLOY_DIR)) {
    log('Cleaning previous deploy directory...');
    fs.rmSync(DEPLOY_DIR, { recursive: true, force: true });
  }
  
  // Create deploy directory
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  
  // Run pnpm deploy to materialize all production dependencies
  // --legacy flag creates a flat node_modules structure compatible with non-pnpm tools
  // --ignore-scripts prevents postinstall from running electron-builder
  log(`Deploying ${APP_PACKAGE} with pnpm deploy...`);
  run(`pnpm --filter ${APP_PACKAGE} deploy --prod --legacy --ignore-scripts "${DEPLOY_DIR}"`);
  
  // Verify the deployment
  const deployedNodeModules = path.join(DEPLOY_DIR, 'node_modules');
  if (!fs.existsSync(deployedNodeModules)) {
    error('pnpm deploy did not create node_modules directory');
    process.exit(1);
  }
  
  // Verify critical dependencies
  verifyDependencies(deployedNodeModules);
  
  // Copy additional required files to deploy directory
  log('Copying additional build artifacts...');
  
  // Copy compiled dist from ig-poster
  const srcDist = path.join(ROOT, 'apps', 'ig-poster', 'dist');
  const dstDist = path.join(DEPLOY_DIR, 'dist');
  if (fs.existsSync(srcDist)) {
    fs.cpSync(srcDist, dstDist, { recursive: true });
    log(`✓ Copied dist/`);
  }
  
  // Copy public folder
  const srcPublic = path.join(ROOT, 'apps', 'ig-poster', 'public');
  const dstPublic = path.join(DEPLOY_DIR, 'public');
  if (fs.existsSync(srcPublic)) {
    fs.cpSync(srcPublic, dstPublic, { recursive: true });
    log(`✓ Copied public/`);
  }
  
  // Copy assets folder from root
  const srcAssets = path.join(ROOT, 'assets');
  const dstAssets = path.join(DEPLOY_DIR, 'assets');
  if (fs.existsSync(srcAssets)) {
    fs.cpSync(srcAssets, dstAssets, { recursive: true });
    log(`✓ Copied assets/`);
  }
  
  // Create a minimal package.json for electron-builder in the deploy dir
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const deployPkg = {
    name: rootPkg.name,
    version: rootPkg.version,
    description: rootPkg.description,
    main: 'dist/electron/main.js',
    author: rootPkg.author,
    license: rootPkg.license,
    // Include all runtime dependencies from both root and ig-poster
    dependencies: {
      ...rootPkg.dependencies,
    }
  };
  
  fs.writeFileSync(
    path.join(DEPLOY_DIR, 'package.json'),
    JSON.stringify(deployPkg, null, 2)
  );
  log(`✓ Created package.json`);
  
  // Final verification
  log('Final verification...');
  const stats = {
    nodeModulesSize: getDirectorySize(deployedNodeModules),
    distSize: fs.existsSync(dstDist) ? getDirectorySize(dstDist) : 0,
  };
  
  log(`Deploy directory ready:`);
  log(`  - node_modules: ${(stats.nodeModulesSize / 1024 / 1024).toFixed(2)} MB`);
  log(`  - dist: ${(stats.distSize / 1024 / 1024).toFixed(2)} MB`);
  
  log('✓ Build preparation complete!');
  log(`Electron-builder should package from: ${DEPLOY_DIR}`);
}

function getDirectorySize(dirPath) {
  let size = 0;
  try {
    const files = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const file of files) {
      const filePath = path.join(dirPath, file.name);
      if (file.isDirectory()) {
        size += getDirectorySize(filePath);
      } else {
        size += fs.statSync(filePath).size;
      }
    }
  } catch {
    // Ignore errors for symlinks or inaccessible files
  }
  return size;
}

main();
