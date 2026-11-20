const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readConfig, runDevice } = require('./index.cjs');

const env = {
  ULTRA_TASKS_RELAY_URL: 'https://relay.example.invalid/bridge/',
  ULTRA_TASKS_RELAY_DEVICE_KEY: 'relay_secret_' + 'a'.repeat(40),
  ULTRA_TASKS_LOCAL_ASSISTANT_KEY: 'sp_mcp_connection_' + 'b'.repeat(50),
};

const relay = readConfig(env);
const empty = () => new Response(null, { status: 204 });
const delivery = (request) => Response.json({ id: 'test-id', request });
const makeRequest = (overrides) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{"jsonrpc":"2.0","method":"tools/list","id":1}',
  ...overrides,
});

function companionScript(...responses) {
  const controller = new AbortController();
  const calls = [];
  const messages = [];
  const waits = [];
  const fakeRequest = (source) => async (url, options) => {
    calls.push({ source, url: String(url), ...options });
    if (responses.length === 0) {
      controller.abort();
      throw new Error('End of test');
    }
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  };
  const done = runDevice(relay, {
    signal: controller.signal,
    fetcher: fakeRequest('relay'),
    loopback: fakeRequest('loopback'),
    wait: async (timeout) => waits.push(timeout),
    report: (message) => messages.push(message),
  });
  return { calls, messages, waits, done };
}

test('requires HTTPS and retains separate device and named local keys', () => {
  for (const url of [
    'http://relay.example.invalid',
    'https://user:secret@relay.example.invalid',
    'https://relay.example.invalid/?link=1',
    'https://relay.example.invalid/#token',
  ]) {
    assert.throws(() => readConfig({ ...env, ULTRA_TASKS_RELAY_URL: url }), /HTTPS/);
  }
  assert.throws(
    () => readConfig({ ...env, ULTRA_TASKS_RELAY_DEVICE_KEY: 'short' }),
    /RELAY_DEVICE_KEY/,
  );
  assert.throws(
    () => readConfig({ ...env, ULTRA_TASKS_LOCAL_ASSISTANT_KEY: relay.deviceKey }),
    /LOCAL_ASSISTANT_KEY/,
  );
  assert.notEqual(relay.deviceKey, relay.assistantKey);
});

test('uses exactly the loopback MCP destination and keeps the two wire credentials apart', async () => {
  const request = makeRequest({
    url: 'https://untrusted.example.invalid/',
    path: '/admin',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-method': 'tools/list',
      'mcp-session-id': 'mcp-id',
      'mcp-name': 'bad\nheader',
      authorization: 'Bearer remote-session',
      origin: 'https://untrusted.example.invalid',
      host: 'untrusted.example.invalid',
      cookie: 'secret',
    },
  });
  const { calls, done } = companionScript(
    delivery(request),
    new Response('{"jsonrpc":"2.0","result":{},"id":1}', {
      headers: {
        'content-type': 'application/json',
        'mcp-protocol-version': '2025-11-25',
        'set-cookie': 'secret',
        'www-authenticate': 'something else',
      },
    }),
    empty(),
  );
  await done;

  const [poll, local, reply] = calls;
  assert.equal(poll.url, 'https://relay.example.invalid/bridge/device/poll');
  assert.deepEqual(poll.headers, { authorization: 'Bearer ' + relay.deviceKey });
  assert.equal(local.url, 'http://127.0.0.1:3876/mcp');
  assert.equal(local.source, 'loopback');
  assert(calls.filter((call) => call !== local).every((call) => call.source === 'relay'));
  assert.equal(local.body, request.body);
  assert.deepEqual(local.headers, {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-method': 'tools/list',
    'mcp-session-id': 'mcp-id',
    authorization: 'Bearer ' + relay.assistantKey,
  });
  assert.equal(reply.url, 'https://relay.example.invalid/bridge/device/reply');
  assert.deepEqual(reply.headers, {
    'content-type': 'application/json',
    authorization: 'Bearer ' + relay.deviceKey,
  });
  assert.deepEqual(JSON.parse(reply.body), {
    id: 'test-id',
    response: {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'mcp-protocol-version': '2025-11-25',
      },
      body: '{"jsonrpc":"2.0","result":{},"id":1}',
    },
  });
  assert(calls.every((call) => call.redirect === 'error'));
});

test('retries sending a reply without repeating the local request', async () => {
  const { calls, done, waits } = companionScript(
    delivery(makeRequest()),
    new Response(null, { status: 202 }),
    new Error('Connection interrupted after sending reply'),
    new Response(null, { status: 404 }),
  );
  await done;

  assert.equal(calls.filter((call) => call.url.startsWith('http:')).length, 1);
  const replies = calls.filter((call) => call.url.endsWith('/device/reply'));
  assert.equal(replies.length, 2);
  assert.equal(replies[0].body, replies[1].body);
  assert.deepEqual(JSON.parse(replies[0].body).response, {
    status: 202,
    headers: {},
    body: '',
  });
  assert.deepEqual(waits, [500]);
});

test('handles invalid deliveries, retries poll failures and stops on revoked device key', async () => {
  const { calls, done, messages, waits } = companionScript(
    delivery(makeRequest({ method: 'PUT' })),
    new Error('Sensitive connection error'),
    empty(),
    new Response(null, { status: 401 }),
  );
  await assert.rejects(done, /relay rejected the device key/i);
  assert(calls.every((call) => call.url.endsWith('/device/poll')));
  assert.deepEqual(waits, [1000, 2000, 250]);
  assert.deepEqual(messages, [
    'Could not reach the relay. Check its URL and HTTPS connection. Retrying.',
    'The relay is reachable again.',
  ]);
});

test('reports an uncertain loopback failure without leaking low-level errors', async () => {
  const { calls, done } = companionScript(
    delivery(makeRequest()),
    new Error('Connection failed with sensitive debug context'),
    empty(),
  );
  await done;
  const localResponse = JSON.parse(calls[2].body).response;
  assert.equal(localResponse.status, 502);
  assert.match(localResponse.body, /may have been applied/);
  assert.doesNotMatch(localResponse.body, /sensitive/);
});

test('never follows or returns a redirect from the local endpoint', async () => {
  const { calls, done } = companionScript(
    delivery(makeRequest()),
    Response.redirect('https://untrusted.example.invalid/collect'),
    empty(),
  );
  await done;
  assert(calls.every((call) => !call.url.includes('untrusted')));
  const localResponse = JSON.parse(calls[2].body).response;
  assert.equal(localResponse.status, 502);
  assert(!('location' in localResponse.headers));
});

test('can send large normal MCP replies and rejects an oversized loopback response', async () => {
  const payload = 'a'.repeat(512 * 1024);
  const { calls, done } = companionScript(
    delivery(makeRequest()),
    new Response(payload),
    empty(),
    delivery(makeRequest()),
    new Response('a'.repeat(1024 * 1024 + 1)),
    empty(),
  );
  await done;
  assert.equal(JSON.parse(calls[2].body).response.body, payload);
  assert.equal(JSON.parse(calls[5].body).response.status, 502);
});
