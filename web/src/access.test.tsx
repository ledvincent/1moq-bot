import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, browser, postStep, signOut } from './api.ts';
import { LINK_REFUSED } from './setup.tsx';
import { byText, click, renderAt } from './test/render.tsx';

// The browser's passkey prompt is the system's edge: replaced here.
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

type Reply = { status: number; body?: unknown };

// A fake server: answers each path with the reply given, records every call.
function serve(replies: Record<string, Reply | Reply[]>) {
  const calls: { path: string; method: string; body: unknown }[] = [];
  const fetchSpy = vi.fn(async (path: string, init: RequestInit = {}) => {
    calls.push({
      path,
      method: init.method ?? 'GET',
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    const entry = replies[path];
    const reply = Array.isArray(entry) ? entry.shift() : entry;
    if (!reply) throw new Error(`unexpected call to ${path}`);
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
    });
  });
  vi.stubGlobal('fetch', fetchSpy);
  return calls;
}

let goTo: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  goTo = vi.spyOn(browser, 'goTo').mockImplementation(() => undefined);
  vi.mocked(startAuthentication).mockReset();
  vi.mocked(startRegistration).mockReset();
});

// Lets pending promises (fetch, the passkey prompt) settle inside act().
async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

describe('api', () => {
  it('sends the browser to the sign-in page on a 401', async () => {
    serve({ '/api/leads': { status: 401, body: { error: 'sign-in required' } } });
    const answer = await api('/api/leads');
    expect(answer.status).toBe(401);
    expect(goTo).toHaveBeenCalledWith('/sign-in');
  });

  it('returns the answer and stays on the page otherwise', async () => {
    serve({ '/api/access/session': { status: 200, body: { displayName: 'Owner' } } });
    expect(await api('/api/access/session')).toEqual({
      status: 200,
      data: { displayName: 'Owner' },
    });
    expect(goTo).not.toHaveBeenCalled();
  });

  it('sends a JSON body with the method given', async () => {
    const calls = serve({ '/api/x': { status: 200, body: {} } });
    await api('/api/x', { method: 'PUT', body: { a: 1 } });
    expect(calls).toEqual([{ path: '/api/x', method: 'PUT', body: { a: 1 } }]);
  });
});

describe('postStep', () => {
  it('returns a 401 to the caller without leaving the page', async () => {
    serve({ '/api/access/sign-in/verify': { status: 401, body: { error: 'sign-in refused' } } });
    expect((await postStep('/api/access/sign-in/verify', {})).status).toBe(401);
    expect(goTo).not.toHaveBeenCalled();
  });
});

describe('signOut', () => {
  it('posts the sign-out and shows the sign-in page', async () => {
    const calls = serve({ '/api/access/sign-out': { status: 204 } });
    await signOut();
    expect(calls).toEqual([{ path: '/api/access/sign-out', method: 'POST', body: {} }]);
    expect(goTo).toHaveBeenCalledWith('/sign-in');
  });

  it('stays on the page when the sign-out is refused', async () => {
    serve({
      '/api/access/sign-out': { status: 403, body: { error: 'cross-site request refused' } },
    });
    await signOut();
    expect(goTo).not.toHaveBeenCalled();
  });
});

describe('sign-in page', () => {
  it('shows one button and no menu or data, and asks for nothing before the click', async () => {
    const calls = serve({});
    const root = await renderAt('/sign-in');
    expect(root.querySelector('h1')!.textContent).toBe('Sign in');
    expect(root.querySelector('nav')).toBeNull();
    expect(root.querySelector('[data-sample-marker]')).toBeNull();
    expect(byText(root, 'button', 'Sign in with passkey')).toBeDefined();
    expect(calls).toEqual([]);
    expect(document.title).toBe('Sign in · 1moq-bot');
  });

  it('signs in with the passkey and opens the tool', async () => {
    const calls = serve({
      '/api/access/sign-in/options': { status: 200, body: { challenge: 'c1' } },
      '/api/access/sign-in/verify': { status: 200, body: { signedIn: true } },
    });
    vi.mocked(startAuthentication).mockResolvedValue({ id: 'cred' } as never);
    const root = await renderAt('/sign-in');
    await click(byText(root, 'button', 'Sign in with passkey'));
    await settle();
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: 'c1' } });
    expect(calls.map((call) => call.path)).toEqual([
      '/api/access/sign-in/options',
      '/api/access/sign-in/verify',
    ]);
    expect(calls[1]!.body).toEqual({ response: { id: 'cred' } });
    expect(goTo).toHaveBeenCalledWith('/');
  });

  it('says so when the passkey is refused', async () => {
    serve({
      '/api/access/sign-in/options': { status: 200, body: { challenge: 'c1' } },
      '/api/access/sign-in/verify': { status: 401, body: { error: 'sign-in refused' } },
    });
    vi.mocked(startAuthentication).mockResolvedValue({ id: 'cred' } as never);
    const root = await renderAt('/sign-in');
    await click(byText(root, 'button', 'Sign in with passkey'));
    await settle();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(
      'This passkey is not registered for this tool. Ask the developer for a setup link.',
    );
    expect(goTo).not.toHaveBeenCalled();
  });

  it('lets the owner try again after closing the prompt', async () => {
    serve({ '/api/access/sign-in/options': { status: 200, body: { challenge: 'c1' } } });
    vi.mocked(startAuthentication).mockRejectedValue(new Error('NotAllowedError'));
    const root = await renderAt('/sign-in');
    await click(byText(root, 'button', 'Sign in with passkey'));
    await settle();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(
      'Sign-in did not finish. Try again.',
    );
    expect(byText(root, 'button', 'Sign in with passkey').hasAttribute('disabled')).toBe(false);
  });
});

describe('setup page', () => {
  const token = 'A'.repeat(43);

  it('reads the secret from the fragment and removes it from the address bar', async () => {
    const calls = serve({});
    const root = await renderAt(`/setup#${token}`);
    expect(location.hash).toBe('');
    expect(location.pathname).toBe('/setup');
    expect(byText(root, 'button', 'Create passkey')).toBeDefined();
    expect(root.querySelector('nav')).toBeNull();
    expect(root.querySelector('[data-sample-marker]')).toBeNull();
    // Nothing starts before the click (Safari needs a user gesture).
    expect(calls).toEqual([]);
  });

  it('registers the passkey with the secret in the POST bodies, then opens the tool', async () => {
    const calls = serve({
      '/api/access/setup/options': { status: 200, body: { challenge: 's1' } },
      '/api/access/setup/verify': { status: 200, body: { signedIn: true } },
    });
    vi.mocked(startRegistration).mockResolvedValue({ id: 'new' } as never);
    const root = await renderAt(`/setup#${token}`);
    await click(byText(root, 'button', 'Create passkey'));
    await settle();
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: 's1' } });
    expect(calls).toEqual([
      { path: '/api/access/setup/options', method: 'POST', body: { token } },
      {
        path: '/api/access/setup/verify',
        method: 'POST',
        body: { token, response: { id: 'new' } },
      },
    ]);
    expect(goTo).toHaveBeenCalledWith('/');
  });

  it('shows the refused-link message for a used or expired link, with no button', async () => {
    serve({ '/api/access/setup/options': { status: 400, body: { error: 'setup link refused' } } });
    const root = await renderAt(`/setup#${token}`);
    await click(byText(root, 'button', 'Create passkey'));
    await settle();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(LINK_REFUSED);
    expect(root.querySelector('button')).toBeNull();
    expect(goTo).not.toHaveBeenCalled();
  });

  it('shows the refused-link message straight away without a secret', async () => {
    const calls = serve({});
    const root = await renderAt('/setup');
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(LINK_REFUSED);
    expect(root.querySelector('button')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('a cancelled prompt keeps the button, so the owner can try again', async () => {
    serve({ '/api/access/setup/options': { status: 200, body: { challenge: 's1' } } });
    vi.mocked(startRegistration).mockRejectedValue(new Error('NotAllowedError'));
    const root = await renderAt(`/setup#${token}`);
    await click(byText(root, 'button', 'Create passkey'));
    await settle();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(
      'The passkey was not created. Try again.',
    );
    expect(byText(root, 'button', 'Create passkey').hasAttribute('disabled')).toBe(false);
  });
});

describe('Sign out in the menu bar', () => {
  it('Owner signs out: the button ends the session and shows the sign-in page', async () => {
    const calls = serve({ '/api/access/sign-out': { status: 204 } });
    const root = await renderAt('/leads');
    await click(byText(root, 'header button', 'Sign out'));
    await settle();
    expect(calls).toEqual([{ path: '/api/access/sign-out', method: 'POST', body: {} }]);
    expect(goTo).toHaveBeenCalledWith('/sign-in');
  });
});
