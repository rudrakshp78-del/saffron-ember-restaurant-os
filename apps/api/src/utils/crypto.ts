import crypto from 'node:crypto';

export interface SignedCustomerTokenPayload {
  sid: string; // table_session.id
  tid: string; // table_id
  rid: string; // restaurant_id
  exp: number; // unix epoch ms
  jti: string; // random nonce
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueHex(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function signCustomerToken(
  payload: SignedCustomerTokenPayload,
  secret: string
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyCustomerToken(
  token: string,
  secret: string
): SignedCustomerTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SignedCustomerTokenPayload;
    if (!parsed.sid || !parsed.tid || !parsed.rid || !parsed.exp) {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
