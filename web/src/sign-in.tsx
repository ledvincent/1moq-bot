import {
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { useEffect, useState } from 'react';
import { browser, postStep } from './api.ts';
import { PageHeader } from './ui/page-header.tsx';

type State = 'idle' | 'working' | 'refused' | 'failed';

/**
 * The sign-in page (MOQ-4 design D10): one button that asks the browser for the owner's passkey.
 * The ceremony starts only on the click, since Safari allows WebAuthn only after a user gesture.
 */
export function SignInPage() {
  const [state, setState] = useState<State>('idle');

  useEffect(() => {
    document.title = 'Sign in · 1moq-bot';
  }, []);

  async function signIn() {
    setState('working');
    try {
      const options = await postStep<PublicKeyCredentialRequestOptionsJSON>(
        '/api/access/sign-in/options',
      );
      if (options.status !== 200 || !options.data) throw new Error('no sign-in options');
      const response = await startAuthentication({ optionsJSON: options.data });
      const verify = await postStep('/api/access/sign-in/verify', { response });
      if (verify.status === 200) return browser.goTo('/');
      setState('refused');
    } catch {
      // Includes a closed or cancelled passkey prompt.
      setState('failed');
    }
  }

  return (
    <main className="page access-page">
      <PageHeader title="Sign in" sample={false}>
        Use the passkey on this device: Touch ID on the Mac, or the device&apos;s own passkey.
      </PageHeader>
      <button
        type="button"
        className="button button-primary"
        onClick={() => void signIn()}
        disabled={state === 'working'}
      >
        Sign in with passkey
      </button>
      {state === 'refused' && (
        <p role="alert" className="access-message">
          This passkey is not registered for this tool. Ask the developer for a setup link.
        </p>
      )}
      {state === 'failed' && (
        <p role="alert" className="access-message">
          Sign-in did not finish. Try again.
        </p>
      )}
    </main>
  );
}
