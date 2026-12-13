/**
 * Operator command: checks the data against the rules in
 * prisma/data-quality/*.sql and prints what breaks them. Read-only.
 *
 *   docker compose exec backend npm run db:check
 *
 * Exit code 0: every rule holds. 1: at least one rule is broken (the rows are
 * listed). 2: the checks could not run.
 */
import { PrismaService } from '../prisma/prisma.service';
import { runChecks } from '../data-quality/data-quality';

async function main(): Promise<number> {
  const prisma = new PrismaService();
  try {
    const results = await runChecks(prisma);
    let broken = 0;
    for (const result of results) {
      const ok = result.violations === 0;
      if (!ok) broken += 1;
      console.log(
        `${ok ? 'OK  ' : 'FAIL'} ${result.name}: ${result.rule}` +
          (ok ? '' : ` (${result.violations} rows)`),
      );
      for (const row of result.sample) {
        console.log(`       ${JSON.stringify(row)}`);
      }
    }
    console.log(
      broken === 0
        ? `\nAll ${results.length} data-quality checks passed.`
        : `\n${broken} of ${results.length} checks found problems. Include this output in a support request.`,
    );
    return broken === 0 ? 0 : 1;
  } catch (error) {
    console.error('The data-quality checks could not run:', error);
    return 2;
  } finally {
    await prisma.onModuleDestroy();
  }
}

void main().then((code) => process.exit(code));
