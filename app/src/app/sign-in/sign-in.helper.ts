import { serverReturn } from './sign-in.constants';

export function serverReturnUrl(returnUrl: string | null, origin: string): string | null {
  if (!returnUrl || !returnUrl.startsWith('/') || returnUrl.startsWith('//') || /[\s\\]/.test(returnUrl)) {
    return null;
  }

  try {
    const url = new URL(returnUrl, origin);
    const allowed = (serverReturn.PATHS as readonly string[]).includes(url.pathname);

    return url.origin === origin && allowed && url.search ? `${url.pathname}${url.search}` : null;
  } catch {
    return null;
  }
}

export function claimAutoContinue(storage: Storage | null, now: number): boolean {
  if (!storage) {
    return false;
  }

  try {
    const last = Number(storage.getItem(serverReturn.AUTO_CONTINUE_KEY));

    if (last && now - last < serverReturn.AUTO_CONTINUE_WINDOW_MS) {
      return false;
    }

    storage.setItem(serverReturn.AUTO_CONTINUE_KEY, String(now));

    return true;
  } catch {
    return false;
  }
}

export function emailCodeUrl(returnUrl: string, origin: string): string {
  const url = new URL(returnUrl, origin);
  url.searchParams.set(serverReturn.EMAIL_CODE_PARAM, '1');

  return `${url.pathname}${url.search}`;
}
