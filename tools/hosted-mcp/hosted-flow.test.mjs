import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import test from 'node:test';
import device from './device/index.cjs';
import { readRelayConfig } from './relay/config.mjs';
import { createRelay } from './relay/index.mjs';

// A public test key and certificate for 127.0.0.1 only. The client explicitly
// trusts this certificate for this fixture, leaving TLS verification enabled.
const testOnlyKey = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgLPPw+TdHs8ZXPU2w
JuvC1/90AumNXTl0Q9CmO9GuTvGhRANCAATwecNWOi/S/OiJgo9C/jDf3rrkfikR
o4P4trO3BVp55uKpdd6nnEYLF6Tirb0Dn2bVIXT7gfCpQcc0mi/tFP8+
-----END PRIVATE KEY-----`;
const testOnlyCertificate = `-----BEGIN CERTIFICATE-----
MIIBkDCCATagAwIBAgIUP54WSorhzXVp6iXBZi+xYNrBEUIwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJMTI3LjAuMC4xMCAXDTAwMDEwMTAwMDAwMFoYDzIwOTkwMTAx
MDAwMDAwWjAUMRIwEAYDVQQDDAkxMjcuMC4wLjEwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAATwecNWOi/S/OiJgo9C/jDf3rrkfikRo4P4trO3BVp55uKpdd6nnEYL
F6Tirb0Dn2bVIXT7gfCpQcc0mi/tFP8+o2QwYjAdBgNVHQ4EFgQUFsmilh5v+K3a
Sylukyv17OO8hqwwHwYDVR0jBBgwFoAUFsmilh5v+K3aSylukyv17OO8hqwwDwYD
VR0TAQH/BAUwAwEB/zAPBgNVHREECDAGhwR/AAABMAoGCCqGSM49BAMCA0gAMEUC
IQDsgrYpZPrj1ISGq6wEi2b6Kp3cAswOf5l4LwIgGMsQCAIgUTYaXfgw/fhxAgd+
uqhJOq07iramjE4zDoPTtZ79kX0=
-----END CERTIFICATE-----`;

async function listen(server, t) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return server.address().port;
}

function tlsFetch(url, options = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      url,
      {
        ca: testOnlyCertificate,
        agent: false,
        method: options.method || 'GET',
        headers: options.headers,
        signal: options.signal,
      },
      (response) => {
        const { statusCode: status, headers } = response;
        if (options.redirect === 'error' && status >= 300 && status < 400) {
          response.resume();
          reject(new Error('Unexpected redirect in the TLS fixture'));
          return;
        }
        if (status === 204) response.resume();
        resolve(
          new Response(status === 204 ? null : Readable.toWeb(response), {
            status,
            headers,
          }),
        );
      },
    );
    request.on('error', reject);
    request.end(options.body);
  });
}

const ownerSecret = 'test_owner_abcdefghijklmnopqrstuvwxyz';
const deviceSecret = 'test_device_abcdefghijklmnopqrstuvwxyz';
const localKey = `sp_mcp_connection_${'k'.repeat(48)}`;
const clientId = 'fixture-client';
const callback = 'https://assistant.example.test/oauth/callback';
const auth = (key) => ({ Authorization: `Bearer ${key}` });
const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded' };
const jsonHeaders = { 'Content-Type': 'application/json' };

async function oauthLogin(origin) {
  const unauthorized = await tlsFetch(`${origin}/mcp`);
  assert.equal(unauthorized.status, 401);
  await unauthorized.body.cancel();
  const resource = (
    await (await tlsFetch(`${origin}/.well-known/oauth-protected-resource/mcp`)).json()
  ).resource;
  const issuer = await (
    await tlsFetch(`${origin}/.well-known/oauth-authorization-server`)
  ).json();
  const verifier = 'v'.repeat(43);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback,
    response_type: 'code',
    scope: 'mcp',
    resource,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  const page = await tlsFetch(`${issuer.authorization_endpoint}?${params}`);
  assert.equal(page.status, 200);
  const [, id] = /name="consent_id" value="([A-Za-z0-9_-]+)"/.exec(await page.text());
  const approved = await tlsFetch(issuer.authorization_endpoint, {
    method: 'POST',
    headers: { ...formHeaders, Origin: origin },
    body: new URLSearchParams({
      consent_id: id,
      decision: 'approve',
      owner_secret: ownerSecret,
    }).toString(),
  });
  assert.equal(approved.status, 303);
  await approved.body.cancel();
  const code = new URL(approved.headers.get('location')).searchParams.get('code');
  const exchanged = await tlsFetch(issuer.token_endpoint, {
    method: 'POST',
    headers: formHeaders,
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: callback,
      code,
      code_verifier: verifier,
      resource,
    }).toString(),
  });
  assert.equal(exchanged.status, 200);
  return (await exchanged.json()).access_token;
}

test(
  'hosts OAuth and a desktop round trip behind verified TLS, with uncertain write receipts and independent revocation',
  { timeout: 12_000 },
  async (t) => {
    const localRequests = [];
    let writes = 0;
    const localPort = await listen(
      http.createServer(async (req, res) => {
        assert.equal(req.url, '/mcp');
        assert.equal(req.headers.authorization, `Bearer ${localKey}`);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const rpc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        localRequests.push({ headers: req.headers, rpc });
        if (rpc.params.name === 'add_task') writes++;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result:
              rpc.params.name === 'add_task'
                ? { status: 'created', id: 'new-task' }
                : { isReady: true },
          }),
        );
      }),
      t,
    );

    let relayPort;
    const proxyRecords = [];
    const proxy = https.createServer(
      { key: testOnlyKey, cert: testOnlyCertificate },
      (req, res) => {
        proxyRecords.push({
          path: req.url.split('?')[0],
          authorization: req.headers.authorization,
        });
        const upstream = http.request(
          {
            hostname: '127.0.0.1',
            port: relayPort,
            method: req.method,
            path: req.url,
            headers: req.headers,
          },
          (reply) => {
            res.writeHead(reply.statusCode, reply.headers);
            reply.pipe(res);
          },
        );
        upstream.on('error', () => res.destroy());
        res.once('close', () => upstream.destroy());
        req.pipe(upstream);
      },
    );
    const origin = `https://127.0.0.1:${await listen(proxy, t)}`;
    relayPort = await listen(
      createRelay(
        readRelayConfig({
          ULTRA_RELAY_PUBLIC_ORIGIN: origin,
          ULTRA_RELAY_OWNER_SECRET: ownerSecret,
          ULTRA_RELAY_DEVICE_SECRET: deviceSecret,
          ULTRA_RELAY_CLIENTS_JSON: JSON.stringify([
            {
              id: clientId,
              name: 'Hosted test assistant',
              authMethod: 'none',
              redirectUris: [callback],
            },
          ]),
        }),
        { waitMs: 1_500, pollMs: 200 },
      ),
      t,
    );

    const access = await oauthLogin(origin);
    assert.notEqual(access, ownerSecret);
    assert.notEqual(access, deviceSecret);
    assert.notEqual(access, localKey);
    const signalController = new AbortController();
    let loseWriteReply = false;
    let droppedWriteReplies = 0;
    const companion = device.runDevice(
      device.readConfig({
        ULTRA_TASKS_RELAY_URL: origin,
        ULTRA_TASKS_RELAY_DEVICE_KEY: deviceSecret,
        ULTRA_TASKS_LOCAL_ASSISTANT_KEY: localKey,
      }),
      {
        signal: signalController.signal,
        fetcher: (url, options) => {
          if (loseWriteReply && url.pathname === '/device/reply') {
            droppedWriteReplies++;
            return new Response(null, { status: 503 });
          }
          return tlsFetch(url, options);
        },
        loopback: (url, options) => {
          assert.equal(String(url), 'http://127.0.0.1:3876/mcp');
          return fetch(`http://127.0.0.1:${localPort}/mcp`, options);
        },
        report: () => {},
      },
    );
    t.after(async () => {
      signalController.abort();
      await companion;
    });

    const call = (name) =>
      tlsFetch(`${origin}/mcp`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          ...auth(access),
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: name,
          method: 'tools/call',
          params: { name },
        }),
      });
    const status = await call('get_status');
    assert.equal(status.status, 200);
    assert.deepEqual((await status.json()).result, { isReady: true });

    loseWriteReply = true;
    const uncertain = await call('add_task');
    assert.equal(uncertain.status, 504);
    assert.deepEqual(await uncertain.json(), {
      error: 'desktop_timeout',
      outcome: 'unknown',
    });
    assert.equal(writes, 1);
    assert.ok(droppedWriteReplies > 0);

    signalController.abort();
    await companion;
    const disconnected = await call('get_status');
    assert.equal(disconnected.status, 504);
    await disconnected.body.cancel();
    assert.equal(localRequests.length, 2);

    const revoked = await tlsFetch(`${origin}/admin/revoke`, {
      method: 'POST',
      headers: { ...jsonHeaders, ...auth(ownerSecret) },
      body: JSON.stringify({ client_id: clientId }),
    });
    assert.equal(revoked.status, 204);
    const followup = await call('add_task');
    assert.equal(followup.status, 401);
    await followup.body.cancel();
    assert.equal(writes, 1);
    assert.ok(
      proxyRecords.some(
        ({ path, authorization }) =>
          path === '/device/reply' && authorization === `Bearer ${deviceSecret}`,
      ),
    );
    assert.ok(
      proxyRecords.every(({ authorization }) => authorization !== `Bearer ${localKey}`),
    );
    assert.ok(
      localRequests.every(
        ({ headers }) => headers.authorization === `Bearer ${localKey}`,
      ),
    );
  },
);
