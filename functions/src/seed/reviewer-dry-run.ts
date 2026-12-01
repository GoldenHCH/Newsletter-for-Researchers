import { createHash } from 'node:crypto';

import { collections } from '../constants';
import { reviewerMessages, reviewerUser } from './reviewer.constants';
import { MemorySeedWriter } from './services/memory-seed-writer.service';
import { ReviewerSeedService } from './services/reviewer-seed.service';

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function snapshot(writer: MemorySeedWriter): string[] {
  return Object.values(collections)
    .flatMap((collection) => writer.documents(collection).map(([documentId]) => `${collection}/${documentId}`))
    .sort();
}

async function main(): Promise<void> {
  const writer = new MemorySeedWriter();
  const service = new ReviewerSeedService(writer, reviewerUser.DRY_RUN_EMAIL);
  const fingerprints: string[] = [];

  print(reviewerMessages.DRY_RUN_HEADER);

  for (const run of [1, 2]) {
    const counts = await service.run();
    const ids = snapshot(writer);
    const fingerprint = createHash('sha1').update(ids.join('\n')).digest('hex');
    fingerprints.push(fingerprint);
    print(`run ${run}: ${JSON.stringify(counts)} · ${ids.length} documents, sorted-id sha1 ${fingerprint}`);
  }

  for (const [, note] of writer.documents(collections.NOTES)) {
    print(`  note     ${String(note['kind']).padEnd(10)} ${String(note['summary'])}`);
  }

  for (const [, libraryItem] of writer.documents(collections.LIBRARY)) {
    print(`  library  ${String(libraryItem['title'])}`);
  }

  if (fingerprints[0] !== fingerprints[1]) {
    throw new Error(reviewerMessages.DRY_RUN_MISMATCH);
  }

  print('Both runs wrote the same documents.');
}

main().catch((error: unknown) => {
  process.stderr.write(`Reviewer dry run failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
