import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';

/**
 * SQL data-quality checks (prisma/data-quality/*.sql).
 *
 * Each file is one SELECT that returns the rows breaking one rule, with a
 * "workspaceId" column; no rows means the rule holds. The first comment line
 * of the file is the rule in one sentence. Checks run in a READ ONLY
 * transaction, so a check can never change data.
 */
export interface DataQualityCheck {
  name: string;
  rule: string;
  sql: string;
}

export interface DataQualityResult {
  name: string;
  rule: string;
  violations: number;
  /** Up to `sampleSize` offending rows, to start the investigation. */
  sample: Record<string, unknown>[];
}

/**
 * Prisma's defaults (2 s to start, 5 s to finish) are too short for a busy
 * small server or a large database, where the checks are needed most.
 */
const TRANSACTION_LIMITS = { maxWait: 60_000, timeout: 600_000 };

export const DATA_QUALITY_DIR = resolve(process.cwd(), 'prisma/data-quality');

export function loadChecks(dir = DATA_QUALITY_DIR): DataQualityCheck[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => {
      const text = readFileSync(join(dir, file), 'utf8');
      const rule = /^--\s*(.+)$/m.exec(text)?.[1].trim() ?? file;
      // Wrapped in a subquery below, so a trailing semicolon must go.
      const sql = text.trim().replace(/;\s*$/, '');
      return { name: file.replace(/\.sql$/, ''), rule, sql };
    });
}

export async function runChecks(
  prisma: Pick<PrismaClient, '$transaction'>,
  options: { workspaceIds?: string[]; sampleSize?: number; dir?: string } = {},
): Promise<DataQualityResult[]> {
  const checks = loadChecks(options.dir);
  const scope = options.workspaceIds ?? null;
  const sampleSize = options.sampleSize ?? 5;

  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const results: DataQualityResult[] = [];
    for (const check of checks) {
      // The check text comes from files shipped with the app, never from users;
      // the optional workspace scope is passed as a bound parameter.
      const scoped = `SELECT * FROM (${check.sql}) AS violation
        WHERE $1::text[] IS NULL OR violation."workspaceId" = ANY($1::text[])`;
      const [{ count }] = await tx.$queryRawUnsafe<{ count: number }[]>(
        `SELECT count(*)::int AS count FROM (${scoped}) AS scoped`,
        scope,
      );
      const sample =
        count > 0
          ? await tx.$queryRawUnsafe<Record<string, unknown>[]>(
              `${scoped} LIMIT ${sampleSize}`,
              scope,
            )
          : [];
      results.push({
        name: check.name,
        rule: check.rule,
        violations: count,
        sample,
      });
    }
    return results;
  }, TRANSACTION_LIMITS);
}
