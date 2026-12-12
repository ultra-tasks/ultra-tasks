import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AUTH_METHODS } from './config.mjs';

const SCOPE = 'mcp';
const ACCESS_SECONDS = 3600;
const REFRESH_MS = 30 * 24 * 3600 * 1000;
const CONSENT_MS = 5 * 60 * 1000;
const CODE_MS = 90 * 1000;
const REGISTRATION_MS = 15 * 60 * 1000;
const MAX_PENDING = 64;
const MAX_DYNAMIC_CLIENTS = 48;
const MAX_GRANTS = 96;
const MAX_REFRESH_IDS = 3072;
const MAX_ACCESS_TOKENS_PER_GRANT = 4;
const token = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest();
const keyOf = (value) => digest(value).toString('base64url');
const validToken = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const validVerifier = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(value);

export const secretsMatch = (provided, expected) =>
  typeof provided === 'string' &&
  typeof expected === 'string' &&
  timingSafeEqual(digest(provided), digest(expected));

export const bearerFrom = (header) =>
  /^Bearer ([A-Za-z0-9_-]+)$/i.exec(header || '')?.[1];

const field = (params, name) =>
  params.getAll(name).length === 1 ? params.get(name) : null;
const missingOrEqual = (params, name, expected) =>
  !params.has(name) || field(params, name) === expected;
const failure = (error, status = 400) => ({ status, body: { error } });

function parseBasic(header) {
  const encoded = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header || '')?.[1];
  if (!encoded) return undefined;
  const value = Buffer.from(encoded, 'base64').toString('utf8');
  const split = value.indexOf(':');
  if (split < 1) return undefined;
  try {
    const decode = (component) => decodeURIComponent(component.replace(/\+/g, ' '));
    return { id: decode(value.slice(0, split)), secret: decode(value.slice(split + 1)) };
  } catch {
    return undefined;
  }
}

export function createOAuth(config, now = Date.now) {
  const { origin } = config;
  const resource = `${origin}/mcp`;
  const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp`;
  const clients = new Map(config.clients.map((client) => [client.id, { ...client }]));
  const allowedRedirects = new Set(config.registrationRedirects);
  const consents = new Map();
  const codes = new Map();
  const grants = new Map();
  const accessTokens = new Map();
  const refreshTokens = new Map();

  const metadata = {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    ...(allowedRedirects.size && { registration_endpoint: `${origin}/oauth/register` }),
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [SCOPE],
    token_endpoint_auth_methods_supported: AUTH_METHODS,
    revocation_endpoint_auth_methods_supported: AUTH_METHODS,
    authorization_response_iss_parameter_supported: true,
  };

  const revokeGrant = (grant) => {
    grants.delete(grant.id);
    for (const key of grant.accessKeys) accessTokens.delete(key);
    // Consumed refresh hashes only matter while their grant is active.
    for (const [key, entry] of refreshTokens) {
      if (entry.grantId === grant.id) refreshTokens.delete(key);
    }
  };

  const sweep = () => {
    const timestamp = now();
    for (const map of [consents, codes]) {
      for (const [id, entry] of map) if (entry.expiresAt <= timestamp) map.delete(id);
    }
    for (const [key, entry] of accessTokens) {
      if (entry.expiresAt <= timestamp) {
        accessTokens.delete(key);
        grants.get(entry.grantId)?.accessKeys.delete(key);
      }
    }
    for (const [id, client] of clients) {
      if (client.registrationExpiresAt <= timestamp) clients.delete(id);
    }
    for (const grant of grants.values()) {
      if (grant.expiresAt <= timestamp || clients.get(grant.clientId)?.revoked)
        revokeGrant(grant);
    }
  };

  const makeRedirect = ({ redirectUri, state }, values) => {
    const url = new URL(redirectUri);
    for (const [name, value] of Object.entries(values)) url.searchParams.set(name, value);
    if (state !== null) url.searchParams.set('state', state);
    url.searchParams.set('iss', origin);
    return url.href;
  };

  const authenticatedClient = (request, params) => {
    const { authorization } = request.headers;
    if (authorization) {
      const basic = parseBasic(authorization);
      if (
        !basic ||
        params.has('client_secret') ||
        !missingOrEqual(params, 'client_id', basic.id)
      )
        return undefined;
      const client = clients.get(basic.id);
      return client &&
        !client.revoked &&
        (client.authMethod === 'client_secret_basic' || client.authMethod === 'either') &&
        secretsMatch(basic.secret, client.secret)
        ? client
        : undefined;
    }
    const client = clients.get(field(params, 'client_id'));
    if (!client || client.revoked) return undefined;
    if (client.authMethod === 'none' && !params.has('client_secret')) return client;
    if (
      (client.authMethod === 'client_secret_post' || client.authMethod === 'either') &&
      secretsMatch(field(params, 'client_secret'), client.secret)
    )
      return client;
    return undefined;
  };

  const newTokens = (grant) => {
    const access = token();
    const refresh = token();
    const accessKey = keyOf(access);
    grant.accessKeys.add(accessKey);
    grant.refreshKey = keyOf(refresh);
    accessTokens.set(accessKey, {
      grantId: grant.id,
      expiresAt: now() + ACCESS_SECONDS * 1000,
    });
    refreshTokens.set(grant.refreshKey, { grantId: grant.id });
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: ACCESS_SECONDS,
      scope: SCOPE,
    };
  };

  return {
    metadata,
    resourceMetadata: {
      resource,
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ['header'],
    },
    challenge: `Bearer resource_metadata="${resourceMetadataUrl}", scope="${SCOPE}"`,

    register(body) {
      sweep();
      if (!allowedRedirects.size) return failure('invalid_client_metadata', 404);
      const authMethod = body?.token_endpoint_auth_method ?? 'client_secret_basic';
      const redirectUris = body?.redirect_uris;
      if (
        !Array.isArray(redirectUris) ||
        !redirectUris.length ||
        redirectUris.length > 8 ||
        !redirectUris.every((uri) => typeof uri === 'string' && allowedRedirects.has(uri))
      ) {
        return failure('invalid_redirect_uri');
      }
      if (
        !AUTH_METHODS.includes(authMethod) ||
        (body.grant_types !== undefined &&
          (!Array.isArray(body.grant_types) ||
            !body.grant_types.includes('authorization_code') ||
            body.grant_types.some(
              (grant) => !metadata.grant_types_supported.includes(grant),
            ))) ||
        (body.response_types !== undefined &&
          (!Array.isArray(body.response_types) ||
            body.response_types.length !== 1 ||
            body.response_types[0] !== 'code'))
      ) {
        return failure('invalid_client_metadata');
      }
      if (clients.size - config.clients.length >= MAX_DYNAMIC_CLIENTS)
        return failure('temporarily_unavailable', 429);
      const id = token();
      const secret = authMethod === 'none' ? undefined : token();
      const name =
        (typeof body.client_name === 'string' && body.client_name.trim().slice(0, 100)) ||
        'Dynamic OAuth client';
      clients.set(id, {
        id,
        name,
        authMethod,
        secret,
        redirectUris,
        registrationExpiresAt: now() + REGISTRATION_MS,
      });
      return {
        status: 201,
        body: {
          client_id: id,
          client_name: name,
          redirect_uris: redirectUris,
          client_id_issued_at: Math.floor(now() / 1000),
          token_endpoint_auth_method: authMethod,
          grant_types: metadata.grant_types_supported,
          response_types: ['code'],
          ...(secret && { client_secret: secret, client_secret_expires_at: 0 }),
        },
      };
    },

    begin(params) {
      sweep();
      const client = clients.get(field(params, 'client_id'));
      const redirectUri = field(params, 'redirect_uri');
      const codeChallenge = field(params, 'code_challenge');
      const state = field(params, 'state');
      if (!client || client.revoked || !client.redirectUris.includes(redirectUri))
        return failure('invalid_request');
      if (
        field(params, 'response_type') !== 'code' ||
        field(params, 'code_challenge_method') !== 'S256' ||
        !validToken(codeChallenge) ||
        !missingOrEqual(params, 'resource', resource) ||
        (state === null && params.has('state')) ||
        (state !== null && state.length > 1024)
      ) {
        return failure('invalid_request');
      }
      if (!missingOrEqual(params, 'scope', SCOPE)) return failure('invalid_scope');
      if (consents.size >= MAX_PENDING) return failure('temporarily_unavailable', 429);
      const id = token();
      consents.set(id, {
        clientId: client.id,
        redirectUri,
        codeChallenge,
        state,
        expiresAt: now() + CONSENT_MS,
      });
      return { id, name: client.name, clientId: client.id, redirectUri };
    },

    consent(params) {
      sweep();
      const id = field(params, 'consent_id');
      const pending = consents.get(id);
      const client = clients.get(pending?.clientId);
      const decision = field(params, 'decision');
      if (
        !pending ||
        !client ||
        client.revoked ||
        (decision !== 'approve' && decision !== 'deny')
      ) {
        return failure('invalid_request');
      }
      if (decision === 'deny') {
        consents.delete(id);
        return { location: makeRedirect(pending, { error: 'access_denied' }) };
      }
      if (!secretsMatch(field(params, 'owner_secret'), config.ownerSecret))
        return failure('access_denied', 403);
      if (codes.size >= MAX_PENDING) return failure('temporarily_unavailable', 429);
      consents.delete(id);
      delete client.registrationExpiresAt;
      const code = token();
      codes.set(keyOf(code), { ...pending, expiresAt: now() + CODE_MS });
      return { location: makeRedirect(pending, { code }) };
    },

    exchange(request, params) {
      sweep();
      const client = authenticatedClient(request, params);
      if (!client) return failure('invalid_client', 401);
      if (
        !missingOrEqual(params, 'resource', resource) ||
        !missingOrEqual(params, 'scope', SCOPE)
      ) {
        return failure('invalid_target');
      }
      if (field(params, 'grant_type') === 'authorization_code') {
        const code = field(params, 'code');
        const verifier = field(params, 'code_verifier');
        if (!validToken(code) || !validVerifier(verifier))
          return failure('invalid_grant');
        const codeKey = keyOf(code);
        const pending = codes.get(codeKey);
        if (
          !pending ||
          pending.clientId !== client.id ||
          pending.redirectUri !== field(params, 'redirect_uri') ||
          !secretsMatch(keyOf(verifier), pending.codeChallenge)
        )
          return failure('invalid_grant');
        if (grants.size >= MAX_GRANTS || refreshTokens.size >= MAX_REFRESH_IDS)
          return failure('temporarily_unavailable', 429);
        codes.delete(codeKey);
        const grant = {
          id: token(),
          clientId: client.id,
          expiresAt: now() + REFRESH_MS,
          accessKeys: new Set(),
        };
        grants.set(grant.id, grant);
        return { status: 200, body: newTokens(grant) };
      }
      if (field(params, 'grant_type') === 'refresh_token') {
        const refresh = field(params, 'refresh_token');
        if (!validToken(refresh)) return failure('invalid_grant');
        const refreshKey = keyOf(refresh);
        const grant = grants.get(refreshTokens.get(refreshKey)?.grantId);
        if (!grant || grant.clientId !== client.id) return failure('invalid_grant');
        if (grant.refreshKey !== refreshKey) {
          revokeGrant(grant);
          return { ...failure('invalid_grant'), invalidatedGrant: true };
        }
        // A refresh may overlap an already dispatched MCP write. Preserve every
        // outstanding access token until its original expiry or grant revocation.
        if (
          refreshTokens.size >= MAX_REFRESH_IDS ||
          grant.accessKeys.size >= MAX_ACCESS_TOKENS_PER_GRANT
        )
          return failure('temporarily_unavailable', 429);
        return { status: 200, body: newTokens(grant) };
      }
      return failure('unsupported_grant_type');
    },

    validate(access) {
      if (!validToken(access)) return undefined;
      const record = accessTokens.get(keyOf(access));
      const grant = grants.get(record?.grantId);
      return record &&
        grant &&
        record.expiresAt > now() &&
        grant.expiresAt > now() &&
        !clients.get(grant.clientId)?.revoked
        ? grant.clientId
        : undefined;
    },

    unlink(request, params) {
      sweep();
      const client = authenticatedClient(request, params);
      if (!client) return failure('invalid_client', 401);
      const candidate = field(params, 'token');
      if (!candidate) return failure('invalid_request');
      const id = keyOf(candidate);
      const grant = grants.get(
        refreshTokens.get(id)?.grantId ?? accessTokens.get(id)?.grantId,
      );
      if (grant?.clientId === client.id) revokeGrant(grant);
      return { status: 200 };
    },

    listClients() {
      sweep();
      return [...clients.values()].map((client) => ({
        client_id: client.id,
        name: client.name,
        redirect_uris: client.redirectUris,
        revoked: !!client.revoked,
        pending: !!client.registrationExpiresAt,
      }));
    },

    revokeClient(id) {
      const client = clients.get(id);
      if (!client) return false;
      if (config.clients.some((entry) => entry.id === id)) client.revoked = true;
      else clients.delete(id);
      for (const map of [consents, codes]) {
        for (const [key, entry] of map) if (entry.clientId === id) map.delete(key);
      }
      for (const grant of grants.values()) if (grant.clientId === id) revokeGrant(grant);
      return true;
    },
  };
}
