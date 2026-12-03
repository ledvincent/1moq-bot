import {
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from '@simplewebauthn/browser';
import { useEffect, useState } from 'react';
import { browser, postStep } from './api.ts';
import { PageHeader } from './ui/page-header.tsx';

type State = 'idle' | 'working' | 'link-refused' | 'failed';

export const LINK_REFUSED =
  'This setup link has been used or has expired. Ask the developer for a new one.';

/**
 * The setup link page (MOQ-4 design D5): the link's secret is in the fragment, which browsers
 * never send to the server. The page reads it, removes it from the address bar, and sends it
 * only in POST bodies. The ceremony starts on the "Create passkey" click (a user gesture).
 */
export function SetupPage() {
  // Read without side effects: React may run an initializer twice.
  const [token] = useState(() => window.location.hash.slice(1));
  const [state, setState] = useState<State>(token ? 'idle' : 'link-refused');

  useEffect(() => {
    document.title = 'Set up your passkey · 1moq-bot';
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  async function createPasskey() {
    setState('working');
    try {
      const options = await postStep<PublicKeyCredentialCreationOptionsJSON>(
        '/api/access/setup/options',
        { token },
      );
      if (options.status === 400) return setState('link-refused');
      if (options.status !== 200 || !options.data) throw new Error('no setup options');
      const response = await startRegistration({ optionsJSON: options.data });
      const verify = await postStep('/api/access/setup/verify', { token, response });
      if (verify.status === 200) return browser.goTo('/');
      setState('failed');
    } catch {
      // A closed or cancelled prompt does not use up the link: the owner can try again.
      setState('failed');
    }
  }

  return (
    <main className="page access-page">
      <PageHeader title="Set up your passkey" sample={false}>
        Create the passkey you will sign in with: Touch ID on the Mac, or the device&apos;s own
        passkey.
      </PageHeader>
      {state === 'link-refused' ? (
        <p role="alert" className="access-message">
          {LINK_REFUSED}
        </p>
      ) : (
        <button
          type="button"
          className="button button-primary"
          onClick={() => void createPasskey()}
          disabled={state === 'working'}
        >
          Create passkey
        </button>
      )}
      {state === 'failed' && (
        <p role="alert" className="access-message">
          The passkey was not created. Try again.
        </p>
      )}
    </main>
  );
}
