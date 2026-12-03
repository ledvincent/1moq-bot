// Calls from the pages to the tool's API (MOQ-4 design D10).

/** Leaving the app's pages for another address. One place, so tests can watch it. */
export const browser = {
  goTo(path: string): void {
    window.location.assign(path);
  },
};

export interface ApiAnswer<T> {
  status: number;
  // The JSON body, or null when there is none.
  data: T | null;
}

async function call<T>(path: string, method: string, body?: unknown): Promise<ApiAnswer<T>> {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as T | null;
  return { status: response.status, data };
}

/**
 * Calls the tool's API. A 401 means the session has ended or never was: the browser goes to the
 * sign-in page.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiAnswer<T>> {
  const answer = await call<T>(path, init.method ?? 'GET', init.body);
  if (answer.status === 401) browser.goTo('/sign-in');
  return answer;
}

/**
 * Posts to a sign-in or setup step. Unlike api(), a 401 is returned to the caller: on the
 * sign-in page it means the passkey was refused.
 */
export function postStep<T>(path: string, body: unknown = {}): Promise<ApiAnswer<T>> {
  return call<T>(path, 'POST', body);
}

/** Ends this device's session and shows the sign-in page. */
export async function signOut(): Promise<void> {
  const answer = await call<unknown>('/api/access/sign-out', 'POST', {});
  if (answer.status === 204 || answer.status === 401) browser.goTo('/sign-in');
}
