import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { reviewerMessages, reviewerUser } from './reviewer.constants';
import { FirestoreSeedWriter } from './services/firestore-seed-writer.service';
import { ReviewerSeedService } from './services/reviewer-seed.service';

async function ensureReviewerUser(email: string): Promise<string> {
  const auth = getAuth();

  try {
    const holder = await auth.getUserByEmail(email);

    if (holder.uid !== reviewerUser.UID) {
      throw new Error(reviewerMessages.EMAIL_TAKEN);
    }
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') {
      throw error;
    }
  }

  const properties = { email, displayName: reviewerUser.DISPLAY_NAME, emailVerified: true, disabled: false };

  try {
    await auth.getUser(reviewerUser.UID);
    await auth.updateUser(reviewerUser.UID, properties);

    return 'Updated';
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') {
      throw error;
    }

    await auth.createUser({ uid: reviewerUser.UID, ...properties });

    return 'Created';
  }
}

async function turnOff(): Promise<void> {
  const auth = getAuth();
  await auth.updateUser(reviewerUser.UID, { disabled: true });
  await auth.revokeRefreshTokens(reviewerUser.UID);
  process.stdout.write(`Disabled the reviewer user (uid ${reviewerUser.UID}) and revoked its Firebase sessions. Its notes and Library are kept.\n`);
}

async function main(): Promise<void> {
  if (getApps().length === 0) {
    initializeApp();
  }

  if (process.argv.includes('--off')) {
    await turnOff();

    return;
  }

  const email = (process.env['REVIEWER_EMAIL'] ?? '').trim().toLowerCase();

  if (!email.includes('@')) {
    process.stderr.write(`${reviewerMessages.EMAIL_MISSING}\n`);
    process.exitCode = 1;

    return;
  }

  const outcome = await ensureReviewerUser(email);
  process.stdout.write(`${outcome} the reviewer user (uid ${reviewerUser.UID}), email verified, no password.\n`);

  const counts = await new ReviewerSeedService(new FirestoreSeedWriter(), email).run();
  process.stdout.write(`Seeded the reviewer account: ${JSON.stringify(counts)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
