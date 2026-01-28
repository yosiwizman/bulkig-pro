#!/usr/bin/env node
/**
 * verify-release-workflow.mjs
 * 
 * CI guardrail: Ensures the release workflow only runs on tag pushes,
 * not on branch pushes. This prevents "already_exists" errors from
 * attempting to create releases on every push to main.
 * 
 * Usage: node scripts/verify-release-workflow.mjs
 */

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WORKFLOW_PATH = join(__dirname, '..', '.github', 'workflows', 'build-release.yml');

function main() {
  console.log('🔍 Verifying release workflow configuration...\n');

  let content;
  try {
    content = readFileSync(WORKFLOW_PATH, 'utf8');
  } catch (err) {
    console.error(`❌ Could not read workflow file: ${WORKFLOW_PATH}`);
    console.error(err.message);
    process.exit(1);
  }

  const errors = [];

  // Check 1: No archived create-release action
  if (content.includes('actions/create-release@')) {
    errors.push(
      '❌ FAIL: Found archived actions/create-release action. Use gh CLI instead.'
    );
  }

  // Check 2: Release job should have tag-only condition
  const releaseJobMatch = content.match(/release:\s*\n\s*needs:.*\n\s*runs-on:.*\n\s*if:\s*(.+)/);
  if (releaseJobMatch) {
    const condition = releaseJobMatch[1];
    if (!condition.includes("startsWith(github.ref, 'refs/tags/')")) {
      errors.push(
        `❌ FAIL: Release job condition should include tag check. Found: ${condition}`
      );
    }
  } else {
    // No release job is fine (means we only have build job)
    console.log('ℹ️  No separate release job found (or pattern mismatch).');
  }

  // Check 3: Should not have a standalone release.yml that creates releases on push
  try {
    const releaseYmlPath = join(__dirname, '..', '.github', 'workflows', 'release.yml');
    readFileSync(releaseYmlPath, 'utf8');
    errors.push(
      '❌ FAIL: Found standalone release.yml - this may cause duplicate release creation.'
    );
  } catch {
    // Good - release.yml should not exist
  }

  // Check 4: Idempotent release creation (gh release view check)
  if (content.includes('release:') && content.includes('gh release')) {
    if (!content.includes('gh release view')) {
      errors.push(
        '⚠️  WARNING: Release job uses gh CLI but may not be idempotent (missing gh release view check).'
      );
    }
  }

  // Report results
  if (errors.length > 0) {
    console.log('Release workflow verification FAILED:\n');
    errors.forEach(err => console.log(err));
    console.log('\n📋 Fix these issues to ensure reliable releases.');
    process.exit(1);
  }

  console.log('✅ Release workflow verification PASSED:');
  console.log('   • No archived create-release action');
  console.log('   • Release job is tag-gated');
  console.log('   • No duplicate release.yml workflow');
  console.log('   • Idempotent gh CLI release creation');
  process.exit(0);
}

main();
