// A software passkey for tests (MOQ-4 design D11): it stands in for Touch ID or Windows Hello, so
// the @simplewebauthn/server checks run unchanged without a real authenticator. One instance is
// one passkey: a P-256 key pair and a credential ID.
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';

/** Where the browser runs the ceremony: the page's origin and the relying party ID it uses. */
export interface Site {
  origin: string;
  rpId: string;
}

export const LOCAL_SITE: Site = { origin: 'http://localhost:3000', rpId: 'localhost' };

// Authenticator data flags (WebAuthn §6.1): user present, user verified, backup eligible,
// backed up (a synced passkey), attested credential data included.
const UP = 0x01;
const UV = 0x04;
const BE = 0x08;
const BS = 0x10;
const AT = 0x40;

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();

function uint32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
}

function clientData(type: 'webauthn.create' | 'webauthn.get', challenge: string, site: Site) {
  return Buffer.from(JSON.stringify({ type, challenge, origin: site.origin, crossOrigin: false }));
}

export class SoftAuthenticator {
  /** The credential ID, base64url, as the server stores it. */
  readonly credentialId: string;
  private readonly rawId: Buffer;
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  private readonly site: Site;
  private counter = 0;
  private userHandle = '';

  constructor(site: Site = LOCAL_SITE) {
    this.site = site;
    const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = keys.privateKey;
    this.publicKey = keys.publicKey;
    this.rawId = randomBytes(16);
    this.credentialId = this.rawId.toString('base64url');
  }

  /** The public key as a COSE_Key (EC2, ES256), as the server stores it after registration. */
  coseKey(): Uint8Array {
    const jwk = this.publicKey.export({ format: 'jwk' });
    return isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
        [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
      ]),
    );
  }

  /**
   * Answers registration options (`navigator.credentials.create`) with a `none` attestation,
   * as the browser would on `site` (default: the instance's site).
   */
  register(
    options: { challenge: string; user: { id: string } },
    site: Site = this.site,
  ): RegistrationResponseJSON {
    this.userHandle = options.user.id;
    const credentialIdLength = Buffer.alloc(2);
    credentialIdLength.writeUInt16BE(this.rawId.length);
    const authData = Buffer.concat([
      sha256(site.rpId),
      Buffer.from([UP | UV | BE | BS | AT]),
      uint32(this.counter),
      Buffer.alloc(16), // AAGUID: none
      credentialIdLength,
      this.rawId,
      Buffer.from(this.coseKey()),
    ]);
    const attestationObject = isoCBOR.encode(
      new Map<string, Parameters<typeof isoCBOR.encode>[0]>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', new Uint8Array(authData)],
      ]),
    );
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: 'public-key',
      response: {
        clientDataJSON: clientData('webauthn.create', options.challenge, site).toString(
          'base64url',
        ),
        attestationObject: Buffer.from(attestationObject).toString('base64url'),
        transports: ['internal', 'hybrid'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  /**
   * Answers authentication options (`navigator.credentials.get`) with an assertion signed by
   * this passkey, user verified, as the browser would on `site`.
   */
  authenticate(options: { challenge: string }, site: Site = this.site): AuthenticationResponseJSON {
    this.counter += 1;
    const authData = Buffer.concat([
      sha256(site.rpId),
      Buffer.from([UP | UV | BE | BS]),
      uint32(this.counter),
    ]);
    const clientDataJSON = clientData('webauthn.get', options.challenge, site);
    // ECDSA with SHA-256 over authenticatorData || SHA-256(clientDataJSON), DER encoded.
    const signature = sign(
      'sha256',
      Buffer.concat([authData, sha256(clientDataJSON)]),
      this.privateKey,
    );
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: 'public-key',
      response: {
        clientDataJSON: clientDataJSON.toString('base64url'),
        authenticatorData: authData.toString('base64url'),
        signature: signature.toString('base64url'),
        userHandle: this.userHandle || undefined,
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }
}
