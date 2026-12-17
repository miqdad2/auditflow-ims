/**
 * Read-only estimate of the reminders the automatic expiry monitor would send now (Unit 81).
 *
 *   cd <release>\apps\api
 *   node dist/scripts/expiry-dry-run.js
 *
 * Runs the real monitor rules (milestones, per-file reminder settings, recipients, workspace
 * access, de-duplication) through ExpiryMonitorService.dryRun(). Safety:
 *   - the database connection is opened with default_transaction_read_only=on, so PostgreSQL
 *     itself rejects any INSERT/UPDATE/DELETE from this process;
 *   - no Nest application, HTTP server, socket or scheduler is started;
 *   - only counts are printed — no names, e-mail addresses or connection details.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Pool } from 'pg';
import { PrismaClient } from '@auditflow/db';
import { PrismaPg } from '@prisma/adapter-pg';
import { ExpiryMonitorService } from '../modules/expiry-monitor/expiry-monitor.service';
import { WorkspacesService } from '../modules/workspaces/workspaces.service';
import type { PrismaService } from '../common/prisma.service';
import type { NotificationsService } from '../modules/notifications/notifications.service';

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.resolve(__dirname, '..', '..', '.env');
  const m = /^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m.exec(
    fs.readFileSync(envFile, 'utf8'),
  );
  if (!m) throw new Error('DATABASE_URL not found in apps/api/.env');
  return m[1];
}

async function main() {
  const pool = new Pool({
    connectionString: databaseUrl(),
    options: '-c default_transaction_read_only=on',
  });

  const prisma = new PrismaClient({
    adapter: new PrismaPg(pool),
  }) as unknown as PrismaService;
  try {
    const ro = await prisma.$queryRawUnsafe<
      Array<{ default_transaction_read_only: string }>
    >('SHOW default_transaction_read_only');
    if (ro?.[0]?.default_transaction_read_only !== 'on')
      throw new Error('Refusing to run: connection is not read-only.');

    // Only the access check of WorkspacesService is used (Prisma reads); no audit log or realtime.
    const workspaces = new WorkspacesService(
      prisma,
      null as never,
      null as never,
    );
    const neverWrite = {
      createAndReport: () =>
        Promise.reject(new Error('dry run must not write')),
    } as unknown as NotificationsService;
    const monitor = new ExpiryMonitorService(prisma, neverWrite, workspaces);

    const r = await monitor.dryRun();
    const e = r.estimate!;
    console.log(
      '=== AuditFlow expiry monitor - dry run (read-only, nothing written) ===',
    );
    console.log(`Time: ${new Date().toISOString()}`);
    console.log(
      `Scanned: ${r.scannedFiles} task files, ${r.scannedDocuments} documents (${r.expired} expired, ${r.expiringSoon} in a reminder milestone)`,
    );
    console.log(`Already sent (would be skipped): ${r.duplicatesSkipped}`);
    console.log(
      `WOULD SEND NOW: ${e.wouldSend} reminder(s) to ${e.distinctRecipients} user(s); most for one user: ${e.maxForOneRecipient}`,
    );
    console.log('By milestone:', JSON.stringify(e.byMilestone));
    console.log('By record type:', JSON.stringify(e.byRecordType));
    console.log('By recipient role(s):', JSON.stringify(e.byRecipientRole));
    console.log(e.note);
    console.log(
      'A second scan right after the first would send 0 (each reminder is recorded per user, record, milestone and expiry date).',
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(
    `Dry run failed: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
});
