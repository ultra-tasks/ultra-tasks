import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { readRelayConfig } from './config.mjs';
import { createRelay } from './index.mjs';

const origin = 'https://relay.example.test';
const host = new URL(origin).host;
const resource = `${origin}/mcp`;
const ownerSecret = 'owner_secret_abcdefghijklmnopqrstuvwxyz';
const deviceSecret = 'device_secret_abcdefghijklmnopqrstuvwxyz';
const clientSecret = 'client_secret_abcdefghijklmnopqrstuvwxyz';
const callback = 'https://assistant.example.test/callback';
const dynamicCallback = 'https://dynamic.example.test/callback';
const verifier = 'abcdefghijklmnopqrstuvwxyz-0123456789-verifier';
const challenge = createHash('sha256').update(verifier).digest('base64url');

const clients = [
  {
    id: 'public',
    name: 'Assistant <test>',
    authMethod: 'none',
    redirectUris: [callback],
  },
  {
    id: 'confidential',
    name: 'Private app',
    authMethod: 'client_secret_post',
    secret: clientSecret,
    redirectUris: [callback],
  },
];

const env = {
  ULTRA_RELAY_PUBLIC_ORIGIN: origin,
  ULTRA_RELAY_OWNER_SECRET: ownerSecret,
  ULTRA_RELAY_DEVICE_SECRET: deviceSecret,
  ULTRA_RELAY_CLIENTS_JSON: JSON.stringify(clients),
  ULTRA_RELAY_DCR_REDIRECT_URIS: JSON.stringify([dynamicCallback]),
};

async function fixture(t, options = {}) {
  const server = createRelay(readRelayConfig(env), {
    waitMs: 2_000,
    pollMs: 250,
    ...options,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  return (path, method = 'GET', headers = {}, input) =>
    new Promise((resolve, reject) => {
      const request = http.request(
        {
          hostname: '127.0.0.1',
          port: address.port,
          method,
          path,
          headers: {
            Host: host,
            ...(input && { 'Content-Length': Buffer.byteLength(input) }),
            ...headers,
          },
        },
        (response) => {
          let body = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => (body += chunk));
          response.on('error', reject);
          response.on('end', () => {
            const json =
              response.headers['content-type'] === 'application/json' && JSON.parse(body);
            resolve({
              status: response.statusCode,
              headers: response.headers,
              body,
              json,
            });
          });
        },
      );
      request.on('error', reject);
      request.end(input);
    });
}

const bearer = (value) => ({ Authorization: `Bearer ${value}` });
const basic = (id, secret) => ({
  Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
});
const jsonPost = (call, path, body, headers = {}) =>
  call(
    path,
    'POST',
    { ...headers, 'Content-Type': 'application/json' },
    JSON.stringify(body),
  );
const formPost = (call, path, body, headers = {}) =>
  call(
    path,
    'POST',
    { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
    new URLSearchParams(body).toString(),
  );
const start = (call, id, redirect, override = {}) =>
  call(
    `/oauth/authorize?${new URLSearchParams({
      client_id: id,
      redirect_uri: redirect,
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state: 'initial-state',
      scope: 'mcp',
      resource,
      ...override,
    })}`,
  );
const consentId = (page) =>
  /name="consent_id" value="([A-Za-z0-9_-]+)"/.exec(page.body)?.[1];
const approve = (call, id, key = ownerSecret, browserOrigin = origin) =>
  formPost(
    call,
    '/oauth/authorize',
    {
      consent_id: id,
      decision: 'approve',
      owner_secret: key,
    },
    { Origin: browserOrigin },
  );
const exchange = (call, code, id, redirect, override = {}, auth = {}) =>
  formPost(
    call,
    '/oauth/token',
    {
      grant_type: 'authorization_code',
      ...(id && { client_id: id }),
      redirect_uri: redirect,
      code,
      code_verifier: verifier,
      resource,
      ...override,
    },
    auth,
  );
const refresh = (call, access, id, auth = {}) =>
  formPost(
    call,
    '/oauth/token',
    {
      grant_type: 'refresh_token',
      refresh_token: access,
      ...(id && { client_id: id }),
      resource,
    },
    auth,
  );

async function tokenFor(
  call,
  client = 'public',
  redirect = callback,
  auth = {},
  form = {},
) {
  const page = await start(call, client, redirect);
  assert.equal(page.status, 200);
  const consent = await approve(call, consentId(page));
  assert.equal(consent.status, 303);
  const code = new URL(consent.headers.location).searchParams.get('code');
  const response = await exchange(
    call,
    code,
    auth.Authorization ? undefined : client,
    redirect,
    form,
    auth,
  );
  assert.equal(response.status, 200);
  return response.json;
}

test('requires a canonical HTTPS origin and independent secrets', () => {
  assert.equal(readRelayConfig(env).origin, origin);
  assert.throws(() =>
    readRelayConfig({ ...env, ULTRA_RELAY_PUBLIC_ORIGIN: `${origin}/mcp` }),
  );
  assert.throws(() =>
    readRelayConfig({ ...env, ULTRA_RELAY_DEVICE_SECRET: ownerSecret }),
  );
  assert.throws(() =>
    readRelayConfig({
      ...env,
      ULTRA_RELAY_DCR_REDIRECT_URIS: '["https://user@evil.example.test/callback"]',
    }),
  );
});

test('protects consent and enforces audience, exact callbacks, S256, and one-use authorization codes', async (t) => {
  const call = await fixture(t);
  const unauthorized = await call('/mcp');
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers['www-authenticate'], /oauth-protected-resource\/mcp/);
  const metadata = await call('/.well-known/oauth-protected-resource/mcp');
  assert.deepEqual(metadata.json.authorization_servers, [origin]);
  assert.equal(metadata.json.resource, resource);
  const issuer = await call('/.well-known/oauth-authorization-server');
  assert.equal(issuer.json.issuer, origin);
  assert.deepEqual(issuer.json.code_challenge_methods_supported, ['S256']);
  assert.equal((await call('/mcp', 'GET', { Host: 'rebound.example.test' })).status, 400);

  assert.equal((await start(call, 'public', `${callback}/other`)).status, 400);
  assert.equal(
    (await start(call, 'public', callback, { code_challenge_method: 'plain' })).status,
    400,
  );
  assert.equal(
    (await start(call, 'public', callback, { resource: `${origin}/other` })).status,
    400,
  );
  const page = await start(call, 'public', callback);
  assert.equal(page.status, 200);
  assert.match(page.body, /Assistant &lt;test&gt;/);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal((await approve(call, consentId(page), 'wrong')).status, 403);
  assert.equal(
    (await approve(call, consentId(page), ownerSecret, 'https://foreign.test')).status,
    403,
  );
  const approval = await approve(call, consentId(page));
  const returnUrl = new URL(approval.headers.location);
  assert.equal(approval.status, 303);
  assert.equal(returnUrl.origin + returnUrl.pathname, callback);
  assert.equal(returnUrl.searchParams.get('iss'), origin);
  assert.equal(returnUrl.searchParams.get('state'), 'initial-state');
  assert.equal((await approve(call, consentId(page))).status, 400);

  const code = returnUrl.searchParams.get('code');
  assert.equal(
    (await exchange(call, code, 'public', callback, { code_verifier: 'a'.repeat(43) }))
      .json.error,
    'invalid_grant',
  );
  assert.equal(
    (await exchange(call, code, 'public', `${callback}/denied`)).json.error,
    'invalid_grant',
  );
  assert.equal(
    (await exchange(call, code, 'public', callback, { resource: `${origin}/denied` }))
      .json.error,
    'invalid_target',
  );
  assert.equal(
    (
      await exchange(call, code, 'confidential', callback, {
        client_secret: clientSecret,
      })
    ).json.error,
    'invalid_grant',
  );
  const issued = await exchange(call, code, 'public', callback);
  assert.equal(issued.status, 200);
  assert.equal(issued.headers['cache-control'], 'no-store');
  assert.equal(
    (await exchange(call, code, 'public', callback)).json.error,
    'invalid_grant',
  );
  assert.equal(
    (await call('/device/poll', 'GET', bearer(issued.json.access_token))).status,
    401,
  );
});

test('lets the owner decline without a key and consumes the pending consent', async (t) => {
  const call = await fixture(t);
  const page = await start(call, 'public', callback);
  assert.match(page.body, /value="deny" formnovalidate/);
  const fields = { consent_id: consentId(page), decision: 'deny' };
  const foreign = await formPost(call, '/oauth/authorize', fields, {
    Origin: 'https://foreign.test',
  });
  assert.equal(foreign.status, 403);
  const denial = await formPost(call, '/oauth/authorize', fields, { Origin: origin });
  assert.equal(denial.status, 303);
  const returnUrl = new URL(denial.headers.location);
  assert.equal(returnUrl.origin + returnUrl.pathname, callback);
  assert.deepEqual(Object.fromEntries(returnUrl.searchParams), {
    error: 'access_denied',
    state: 'initial-state',
    iss: origin,
  });
  assert.equal((await approve(call, consentId(page))).status, 400);
});

test('allows configured dynamic registration and rotates and revokes credentials', async (t) => {
  const call = await fixture(t);
  const denied = await jsonPost(call, '/oauth/register', {
    redirect_uris: [`${dynamicCallback}/wrong`],
  });
  assert.equal(denied.json.error, 'invalid_redirect_uri');
  const { status, json: registration } = await jsonPost(call, '/oauth/register', {
    redirect_uris: [dynamicCallback],
    token_endpoint_auth_method: 'client_secret_basic',
    grant_types: ['authorization_code', 'refresh_token'],
    client_name: 'Dynamic assistant',
  });
  assert.equal(status, 201);
  const auth = basic(registration.client_id, registration.client_secret);
  const issued = await tokenFor(call, registration.client_id, dynamicCallback, auth);
  assert.equal(
    (await refresh(call, issued.refresh_token, registration.client_id)).json.error,
    'invalid_client',
  );
  const rotated = await refresh(call, issued.refresh_token, undefined, auth);
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.json.refresh_token, issued.refresh_token);
  const olderRequest = call('/mcp', 'GET', bearer(issued.access_token));
  assert.equal((await call('/device/poll', 'GET', bearer(deviceSecret))).status, 200);
  assert.equal(
    (await refresh(call, issued.refresh_token, undefined, auth)).json.error,
    'invalid_grant',
  );
  assert.equal((await olderRequest).status, 401);
  assert.equal((await call('/mcp', 'GET', bearer(issued.access_token))).status, 401);
  assert.equal(
    (await call('/mcp', 'GET', bearer(rotated.json.access_token))).status,
    401,
  );

  const confidential = await tokenFor(
    call,
    'confidential',
    callback,
    {},
    { client_secret: clientSecret },
  );
  const pending = call('/mcp', 'GET', bearer(confidential.access_token));
  assert.equal((await call('/device/poll', 'GET', bearer(deviceSecret))).status, 200);
  assert.equal(
    (
      await formPost(call, '/oauth/revoke', {
        client_id: 'confidential',
        client_secret: clientSecret,
        token: confidential.refresh_token,
      })
    ).status,
    200,
  );
  const revoked = await pending;
  assert.equal(revoked.status, 401);
  assert.match(revoked.headers['www-authenticate'], /error="invalid_token"/);
  assert.equal(
    (await call('/mcp', 'GET', bearer(confidential.access_token))).status,
    401,
  );
  assert.equal(
    (await call('/admin/clients', 'GET', bearer(ownerSecret))).json.clients.length,
    3,
  );
});

test('finishes an in-flight call across refresh and bounds outstanding access tokens', async (t) => {
  let timestamp = Date.now();
  const call = await fixture(t, { now: () => timestamp });
  const issued = await tokenFor(call);
  const deviceAuth = bearer(deviceSecret);
  const request = jsonPost(
    call,
    '/mcp',
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_task' } },
    bearer(issued.access_token),
  );
  const { json: work } = await call('/device/poll', 'GET', deviceAuth);
  let refreshToken = issued.refresh_token;
  for (let index = 0; index < 3; index++) {
    const rotated = await refresh(call, refreshToken, 'public');
    assert.equal(rotated.status, 200);
    refreshToken = rotated.json.refresh_token;
  }
  const limited = await refresh(call, refreshToken, 'public');
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error, 'temporarily_unavailable');

  const result = { jsonrpc: '2.0', id: 1, result: { content: [] } };
  const reply = await jsonPost(
    call,
    '/device/reply',
    {
      id: work.id,
      response: {
        status: 200,
        body: JSON.stringify(result),
        headers: { 'content-type': 'application/json' },
      },
    },
    deviceAuth,
  );
  assert.equal(reply.status, 204);
  assert.deepEqual((await request).json, result);

  timestamp += 60 * 60 * 1000;
  assert.equal((await call('/mcp', 'GET', bearer(issued.access_token))).status, 401);
  assert.equal((await refresh(call, refreshToken, 'public')).status, 200);
});

test('relays MCP with raw bodies, no credential forwarding, and immediate revocation', async (t) => {
  const call = await fixture(t);
  const { access_token: access } = await tokenFor(call);
  const deviceAuth = bearer(deviceSecret);
  assert.equal((await call('/device/poll', 'GET', deviceAuth)).status, 204);
  assert.equal((await call('/mcp', 'GET', bearer(deviceSecret))).status, 401);
  assert.equal(
    (await call('/mcp', 'POST', { ...bearer(access), Origin: 'https://foreign.test' }))
      .status,
    403,
  );
  const headers = {
    ...bearer(access),
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'Mcp-Protocol-Version': '2025-11-25',
    Cookie: 'private=discard',
  };
  assert.equal(
    (await call('/mcp', 'POST', headers, 'a'.repeat(64 * 1024 + 1))).status,
    413,
  );
  const body = '{"jsonrpc":"2.0", "id":7, "method":"tools/list"}';
  const poll = call('/device/poll', 'GET', deviceAuth);
  const requesting = call('/mcp', 'POST', headers, body);
  const work = (await poll).json;
  assert.deepEqual(work.request, {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
    },
  });
  const responseBody = '{"jsonrpc":"2.0", "id":7, "result":{"tools":[]}}';
  const reply = {
    id: work.id,
    response: {
      status: 200,
      body: responseBody,
      headers: {
        'content-type': 'application/json',
        'set-cookie': 'secret',
        'www-authenticate': 'secret',
      },
    },
  };
  assert.equal((await jsonPost(call, '/device/reply', reply, deviceAuth)).status, 204);
  const result = await requesting;
  assert.equal(result.body, responseBody);
  assert.equal(result.headers['set-cookie'], undefined);
  assert.equal(result.headers['www-authenticate'], undefined);
  assert.equal((await jsonPost(call, '/device/reply', reply, deviceAuth)).status, 404);

  const awaiting = call('/mcp', 'POST', headers, body);
  const next = (await call('/device/poll', 'GET', deviceAuth)).json;
  assert.equal(
    (await jsonPost(call, '/admin/revoke', { client_id: 'public' }, bearer(ownerSecret)))
      .status,
    204,
  );
  assert.equal((await awaiting).status, 401);
  assert.equal(
    (await jsonPost(call, '/device/reply', { ...reply, id: next.id }, deviceAuth)).status,
    404,
  );
  assert.equal((await call('/mcp', 'GET', bearer(access))).status, 401);
});
