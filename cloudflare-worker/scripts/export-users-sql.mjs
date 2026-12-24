#!/usr/bin/env node
/**
 * Generates a local Cloudflare D1 SQL migration file from data/userAccounts.json
 * so all existing users keep their exact IDs, roles, emails, and password hashes
 * without resetting any passwords.
 *
 * Usage:
 *   node cloudflare-worker/scripts/export-users-sql.mjs
 *   npx wrangler d1 execute total-qms-auth-db --remote --file=cloudflare-worker/migrations/seed-users.local.sql
 *
 * Security: Output file ends in .local.sql and is gitignored. Never commit password hashes to GitHub.
 */
import fs from 'fs';
import path from 'path';

const usersPath = path.resolve('data', 'userAccounts.json');
const outPath = path.resolve('cloudflare-worker', 'migrations', 'seed-users.local.sql');

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

if (!fs.existsSync(usersPath)) {
  console.error('data/userAccounts.json not found.');
  process.exit(1);
}

const users = JSON.parse(fs.readFileSync(usersPath, 'utf-8'));
const lines = [
  '-- Generated locally from data/userAccounts.json (DO NOT COMMIT)',
  `-- Users exported: ${users.length}`,
  '',
];

for (const u of users) {
  const algo = u.hashAlgorithm || 'pbkdf2';
  if (algo === 'scrypt') {
    lines.push(
      `-- NOTE: User "${u.username}" uses Node scrypt hash. Reset password via Firebase Forgot Password after Cloudflare migration if needed.`
    );
  }
  lines.push(
    `INSERT OR IGNORE INTO users (` +
      `id, registration_id, username, email, full_name, role, requested_role, department, designation, ` +
      `requested_factory_name, assigned_factory_ids_json, password_hash, salt, hash_algorithm, status, ` +
      `email_verified, email_verified_at, approval_status, approved_by, approved_at, is_primary_super_admin, created_at` +
      `) VALUES (` +
      [
        sqlStr(u.id),
        sqlStr(u.registrationId || u.id),
        sqlStr(String(u.username || '').toLowerCase()),
        sqlStr(String(u.email || '').toLowerCase()),
        sqlStr(u.fullName || u.username),
        sqlStr(u.role || 'Executive / Officer'),
        sqlStr(u.requestedRole || u.role || 'Executive / Officer'),
        sqlStr(u.department || 'Quality Operations'),
        sqlStr(u.designation || ''),
        sqlStr(u.requestedFactoryName || ''),
        sqlStr(JSON.stringify(Array.isArray(u.assignedFactoryIds) ? u.assignedFactoryIds : [])),
        sqlStr(u.passwordHash || ''),
        sqlStr(u.salt || ''),
        sqlStr(algo),
        sqlStr(u.status || 'Active'),
        u.emailVerified ? 1 : 0,
        sqlStr(u.emailVerifiedAt || null),
        sqlStr(u.approvalStatus || 'Approved'),
        sqlStr(u.approvedBy || null),
        sqlStr(u.approvedAt || null),
        u.isPrimarySuperAdmin ? 1 : 0,
        sqlStr(u.createdAt || new Date().toISOString()),
      ].join(', ') +
      `);`
  );
}

fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf-8');
console.log(`Exported ${users.length} user record(s) to ${outPath}`);
