#!/usr/bin/env node
/**
 * prepare-electron-build.js
 * 
 * Prepares the electron build by copying hoisted node_modules and app files
 * to the deploy directory. Requires shamefully-hoist=true in .npmrc to ensure
 * all transitive dependencies (depd, merge-descriptors, etc.) are directly
 * accessible in node_modules/.
 * 
 * Usage: node scripts/prepare-electron-build.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEPLOY_DIR = path.join(ROOT, 'build-artifacts', 'electron-deploy');

// Critical runtime dependencies that MUST be present for Express server to start
const REQUIRED_DEPS = [
  'express',
  'body-parser',
  'depd',              // transitive dep of body-parser
  'merge-descriptors', // transitive dep of express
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

function verifyDependencies(nodeModulesPath) {
  log('Verifying critical dependencies in hoisted node_modules...');
  const missing = [];
  const found = [];
  
  for (const dep of REQUIRED_DEPS) {
    const depPath = path.join(nodeModulesPath, dep);
    const depPackageJson = path.join(depPath, 'package.json');
    
    if (!fs.existsSync(depPath) || !fs.existsSync(depPackageJson)) {
      missing.push(dep);
    } else {
      found.push(dep);
    }
  }
  
  if (missing.length > 0) {
    error(`Missing dependencies: ${missing.join(', ')}`);
    error('Ensure .npmrc has shamefully-hoist=true and run pnpm install');
    error('The packaged app will fail at runtime!');
    process.exit(1);
  }
  
  log(`✓ All ${REQUIRED_DEPS.length} critical dependencies verified`);
  return found;
}

function copyDir(src, dst, options = {}) {
  const { exclude = [] } = options;
  
  if (!fs.existsSync(src)) {
    return false;
  }
  
  fs.mkdirSync(dst, { recursive: true });
  
  const entries = fs.readdirSync(src, { withFileTypes: true });
  
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    
    // Skip excluded patterns
    if (exclude.some(pattern => entry.name.includes(pattern))) {
      continue;
    }
    
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath, options);
    } else if (entry.isSymbolicLink()) {
      // Resolve symlinks and copy the actual files (critical for pnpm)
      try {
        const realPath = fs.realpathSync(srcPath);
        if (fs.existsSync(realPath)) {
          if (fs.statSync(realPath).isDirectory()) {
            copyDir(realPath, dstPath, options);
          } else {
            fs.copyFileSync(realPath, dstPath);
          }
        }
      } catch {
        // Skip broken symlinks
      }
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
  
  return true;
}

function getDirectorySize(dirPath) {
  let size = 0;
  try {
    const files = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const file of files) {
      const filePath = path.join(dirPath, file.name);
      if (file.isDirectory()) {
        size += getDirectorySize(filePath);
      } else if (!file.isSymbolicLink()) {
        size += fs.statSync(filePath).size;
      }
    }
  } catch {
    // Ignore errors
  }
  return size;
}

function main() {
  log('Starting electron build preparation (hoisted mode)...');
  log(`Deploy target: ${DEPLOY_DIR}`);
  
  // Verify hoisted dependencies exist in root node_modules FIRST
  const rootNodeModules = path.join(ROOT, 'node_modules');
  if (!fs.existsSync(rootNodeModules)) {
    error('node_modules not found. Run pnpm install first.');
    process.exit(1);
  }
  
  // Verify critical deps are hoisted to root
  verifyDependencies(rootNodeModules);
  
  // Clean previous deploy
  if (fs.existsSync(DEPLOY_DIR)) {
    log('Cleaning previous deploy directory...');
    fs.rmSync(DEPLOY_DIR, { recursive: true, force: true });
  }
  
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  
  // Copy hoisted node_modules (resolving symlinks)
  log('Copying hoisted node_modules (resolving symlinks)...');
  const srcNodeModules = rootNodeModules;
  const dstNodeModules = path.join(DEPLOY_DIR, 'node_modules');
  
  copyDir(srcNodeModules, dstNodeModules, {
    exclude: ['.cache', '.bin-links', '.modules.yaml', '.pnpm', '@types', 'typescript', 'eslint', 'prettier', 'jest', 'ts-jest', 'turbo', 'husky', 'lint-staged']
  });
  log('✓ Copied node_modules');
  
  // Copy compiled dist from ig-poster
  log('Copying build artifacts...');
  const srcDist = path.join(ROOT, 'apps', 'ig-poster', 'dist');
  const dstDist = path.join(DEPLOY_DIR, 'dist');
  if (copyDir(srcDist, dstDist)) {
    log('✓ Copied dist/');
  } else {
    error('dist/ not found - run pnpm build first');
    process.exit(1);
  }
  
  // Copy public folder
  const srcPublic = path.join(ROOT, 'apps', 'ig-poster', 'public');
  const dstPublic = path.join(DEPLOY_DIR, 'public');
  if (copyDir(srcPublic, dstPublic)) {
    log('✓ Copied public/');
  }
  
  // Copy assets folder from root
  const srcAssets = path.join(ROOT, 'assets');
  const dstAssets = path.join(DEPLOY_DIR, 'assets');
  if (copyDir(srcAssets, dstAssets)) {
    log('✓ Copied assets/');
  }
  
  // Create package.json for electron-builder
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const deployPkg = {
    name: rootPkg.name,
    version: rootPkg.version,
    description: rootPkg.description,
    main: 'dist/electron/main.js',
    author: rootPkg.author,
    license: rootPkg.license,
    dependencies: rootPkg.dependencies,
  };
  
  fs.writeFileSync(
    path.join(DEPLOY_DIR, 'package.json'),
    JSON.stringify(deployPkg, null, 2)
  );
  log('✓ Created package.json');
  
  // Final verification of deployed deps
  log('Final verification of deployed node_modules...');
  verifyDependencies(dstNodeModules);
  
  // Stats
  const stats = {
    nodeModulesSize: getDirectorySize(dstNodeModules),
    distSize: getDirectorySize(dstDist),
  };
  
  log('Deploy directory ready:');
  log(`  - node_modules: ${(stats.nodeModulesSize / 1024 / 1024).toFixed(2)} MB`);
  log(`  - dist: ${(stats.distSize / 1024 / 1024).toFixed(2)} MB`);
  log('✓ Build preparation complete!');
}

main();
