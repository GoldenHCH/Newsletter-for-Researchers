export async function signOutEverywhere(
  endServerSession: () => Promise<unknown>,
  signOutOfFirebase: () => Promise<void>,
): Promise<void> {
  try {
    await endServerSession();
  } catch (error) {
    console.error('Could not end the server session', error);
  }

  await signOutOfFirebase();
}
