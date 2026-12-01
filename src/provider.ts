import type { Response } from 'express';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTokenError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { CanvasClient } from './canvas/client.js';
import { normalizeCanvasUrl } from './net.js';
import { fingerprint, open, seal } from './seal.js';
import { connectPage } from './pages.js';

const ACCESS_TTL = 60 * 60; // 1 hour
const REFRESH_TTL = 90 * 24 * 60 * 60; // 90 days; the Canvas token's own expiry still applies
const CODE_TTL = 2 * 60; // 2 minutes
const PENDING_TTL = 15 * 60; // time allowed to fill in the sign-in form

/**
 * Only Claude's own OAuth callbacks may receive codes. Without this, anyone could register a client
 * pointing at their own site and phish people's Canvas tokens through this sign-in page.
 */
function allowedRedirectHosts(): string[] {
  return (process.env.ALLOWED_REDIRECT_HOSTS ?? 'claude.ai,claude.com')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

export function isAllowedRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (process.env.ALLOW_LOCALHOST_REDIRECTS === '1' && !process.env.VERCEL) {
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return true;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return allowedRedirectHosts().some(h => host === h || host.endsWith(`.${h}`));
}

type ClientData = Omit<OAuthClientInformationFull, 'client_id'>;
type PendingData = { cid: string; ru: string; st?: string; cc: string; rs?: string };
type GrantData = { cid: string; b: string; t: string; u?: string };
type CodeData = GrantData & { ru: string; cc: string; rs?: string };

/** Client registrations are sealed into the client_id itself, so no registry is stored. */
const clientsStore: OAuthRegisteredClientsStore = {
  getClient(clientId: string) {
    const data = open<ClientData>('client', clientId);
    if (!data) return undefined;
    delete (data as { exp?: number }).exp;
    return { ...data, client_id: clientId } as OAuthClientInformationFull;
  },
  registerClient(client) {
    if (!client.redirect_uris?.length || !client.redirect_uris.every(u => isAllowedRedirect(String(u)))) {
      throw new InvalidClientMetadataError('This connector only works with Claude (redirect URI not allowed)');
    }
    const issuedAt = Math.floor(Date.now() / 1000);
    const full = { ...client, client_id_issued_at: issuedAt };
    return { ...full, client_id: seal('client', full as Record<string, unknown>) } as OAuthClientInformationFull;
  },
};

function issueTokens(grant: GrantData): OAuthTokens {
  const data = { cid: grant.cid, b: grant.b, t: grant.t, u: grant.u };
  return {
    access_token: seal('access', data, ACCESS_TTL),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    refresh_token: seal('refresh', data, REFRESH_TTL),
  };
}

export const provider: OAuthServerProvider = {
  get clientsStore() {
    return clientsStore;
  },

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    // The SDK has already checked redirect_uri against this client's registration.
    const pending = seal('pending', {
      cid: fingerprint(client.client_id),
      ru: params.redirectUri,
      st: params.state,
      cc: params.codeChallenge,
      rs: params.resource?.href,
    } satisfies PendingData, PENDING_TTL);
    res.status(200).type('html').send(connectPage({
      pending,
      clientName: client.client_name,
      redirectHost: new URL(params.redirectUri).host,
    }));
  },

  async challengeForAuthorizationCode(client, authorizationCode) {
    const code = open<CodeData>('code', authorizationCode);
    if (!code || code.cid !== fingerprint(client.client_id)) throw new InvalidGrantError('Invalid or expired code');
    return code.cc;
  },

  async exchangeAuthorizationCode(client, authorizationCode, _codeVerifier, redirectUri, resource) {
    // PKCE (code_verifier vs code_challenge) is verified by the SDK's token handler before this runs.
    const code = open<CodeData>('code', authorizationCode);
    if (!code || code.cid !== fingerprint(client.client_id)) throw new InvalidGrantError('Invalid or expired code');
    if (redirectUri !== undefined && redirectUri !== code.ru) throw new InvalidGrantError('redirect_uri mismatch');
    if (resource && code.rs && resource.href !== code.rs) throw new InvalidGrantError('resource mismatch');
    return issueTokens(code);
  },

  async exchangeRefreshToken(client, refreshToken) {
    const grant = open<GrantData>('refresh', refreshToken);
    if (!grant || grant.cid !== fingerprint(client.client_id)) throw new InvalidGrantError('Invalid or expired refresh token');
    return issueTokens(grant);
  },

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const grant = open<GrantData>('access', token);
    if (!grant || typeof grant.exp !== 'number') throw new InvalidTokenError('Invalid or expired access token');
    return {
      token,
      clientId: grant.cid,
      scopes: [],
      expiresAt: grant.exp,
      extra: { canvasBaseUrl: grant.b, canvasToken: grant.t },
    };
  },
};

/** Handles the sign-in form. Returns where to send the browser, or an error to show on the form. */
export async function completeSignIn(form: Record<string, unknown>): Promise<
  { redirect: string } | { error: string; pending?: string; canvasUrl?: string }
> {
  const pendingToken = typeof form.pending === 'string' ? form.pending : '';
  const pending = open<PendingData>('pending', pendingToken);
  if (!pending || !isAllowedRedirect(pending.ru)) {
    return { error: 'This sign-in page has expired. Go back to Claude and click Connect again.' };
  }
  const canvasUrlInput = typeof form.canvas_url === 'string' ? form.canvas_url : '';
  const retry = (error: string) => ({ error, pending: pendingToken, canvasUrl: canvasUrlInput.slice(0, 255) });

  let baseUrl: string;
  try {
    baseUrl = await normalizeCanvasUrl(canvasUrlInput);
  } catch (e) {
    return retry((e as Error).message);
  }
  const token = (typeof form.canvas_token === 'string' ? form.canvas_token : '').trim();
  if (!token) return retry('Paste your Canvas access token');
  if (token.length > 512 || /\s/.test(token)) return retry('That does not look like a Canvas access token');

  let userName: string | undefined;
  try {
    const me = await new CanvasClient({ baseUrl, apiToken: token }).getCurrentUser();
    if (!me || typeof me.id !== 'number') throw new Error('unexpected');
    userName = typeof me.name === 'string' ? me.name.slice(0, 100) : undefined;
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (/\b401\b/.test(msg)) return retry('Canvas did not accept that token. Check you copied all of it, or make a new one');
    return retry(`Could not reach Canvas at ${new URL(baseUrl).host}. Check the address`);
  }

  const code = seal('code', {
    cid: pending.cid, ru: pending.ru, cc: pending.cc, rs: pending.rs, b: baseUrl, t: token, u: userName,
  } satisfies CodeData, CODE_TTL);
  const redirect = new URL(pending.ru);
  redirect.searchParams.set('code', code);
  if (pending.st) redirect.searchParams.set('state', pending.st);
  return { redirect: redirect.href };
}
