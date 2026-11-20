const { request: httpRequest } = require('node:http');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');

const LOCAL_MCP_URL = 'http://127.0.0.1:3876/mcp';
const REQUEST_BYTES = 64 * 1024;
const POLL_BYTES = 384 * 1024;
const LOCAL_RESPONSE_BYTES = 1024 * 1024;
const REPLY_BYTES = 2 * 1024 * 1024;
const REQUEST_HEADERS = [
  'content-type',
  'accept',
  'mcp-protocol-version',
  'mcp-method',
  'mcp-name',
  'mcp-session-id',
  'last-event-id',
];
const RESPONSE_HEADERS = [
  'content-type',
  'allow',
  'mcp-protocol-version',
  'mcp-session-id',
  'retry-after',
];

class DeviceConfigurationError extends Error {}

function readConfig(env) {
  let relay;
  try {
    relay = new URL(env.ULTRA_TASKS_RELAY_URL);
  } catch {
    throw new DeviceConfigurationError(
      'Set ULTRA_TASKS_RELAY_URL to the HTTPS relay URL.',
    );
  }
  if (
    relay.protocol !== 'https:' ||
    relay.username ||
    relay.password ||
    relay.search ||
    relay.hash
  ) {
    throw new DeviceConfigurationError(
      'Use an HTTPS relay URL without credentials, query, or fragment.',
    );
  }
  const deviceKey = env.ULTRA_TASKS_RELAY_DEVICE_KEY;
  const assistantKey = env.ULTRA_TASKS_LOCAL_ASSISTANT_KEY;
  if (!/^[A-Za-z0-9._~-]{32,250}$/.test(deviceKey ?? '')) {
    throw new DeviceConfigurationError(
      'Set ULTRA_TASKS_RELAY_DEVICE_KEY to the key issued by your relay.',
    );
  }
  if (!/^sp_mcp_connection_[A-Za-z0-9_-]{40,200}$/.test(assistantKey ?? '')) {
    throw new DeviceConfigurationError(
      'Set ULTRA_TASKS_LOCAL_ASSISTANT_KEY to a named Ultra Tasks assistant key.',
    );
  }
  return { relay, deviceKey, assistantKey };
}

function relayEndpoint(relay, path) {
  const endpoint = new URL(relay);
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + path;
  return endpoint;
}

function selectHeaders(source, allowedNames) {
  const headers = {};
  for (const name of allowedNames) {
    const value = source instanceof Headers ? source.get(name) : source[name];
    if (
      typeof value === 'string' &&
      value.length <= 2048 &&
      !/[\u0000-\u0008\u000A-\u001F\u007F]/.test(value)
    ) {
      headers[name] = value;
    }
  }
  return headers;
}

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseDelivery(body) {
  const envelope = JSON.parse(body);
  if (
    !isRecord(envelope) ||
    typeof envelope.id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(envelope.id)
  ) {
    throw new Error('Invalid device delivery id');
  }
  const { id, request } = envelope;
  if (
    !isRecord(request) ||
    !['POST', 'GET', 'DELETE'].includes(request.method) ||
    !isRecord(request.headers) ||
    typeof request.body !== 'string' ||
    Buffer.byteLength(request.body) > REQUEST_BYTES ||
    (request.method !== 'POST' && request.body !== '')
  ) {
    throw new Error('Invalid device request');
  }
  return { id, request };
}

async function readBody(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  let bytes = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes).toString('utf8');
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error('Response is too large');
      chunks.push(value);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // A timeout may have already aborted the stream.
    }
    reader.releaseLock();
  }
}

function deviceError(message) {
  return {
    status: 502,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ error: message }),
  };
}

function requestLoopback(url, { method, headers, body, signal }) {
  // Send the local key through a direct socket even if Node has an HTTP proxy.
  // The native HTTP client also never follows redirects.
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      url,
      { method, headers, signal, agent: false },
      (response) => {
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Readable.toWeb(response),
        });
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}

async function runDevice(config, options = {}) {
  const signal = options.signal ?? new AbortController().signal;
  const fetcher = options.fetcher ?? fetch;
  const loopback = options.loopback ?? requestLoopback;
  const wait =
    options.wait ?? ((milliseconds) => delay(milliseconds, undefined, { signal }));
  const report = options.report ?? ((message) => console.error(message));
  const relayHeaders = { authorization: 'Bearer ' + config.deviceKey };
  const pollUrl = relayEndpoint(config.relay, '/device/poll');
  const replyUrl = relayEndpoint(config.relay, '/device/reply');
  const request = (perform, url, init, timeout) =>
    perform(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    });

  async function poll() {
    const response = await request(
      fetcher,
      pollUrl,
      { method: 'GET', headers: relayHeaders },
      25_000,
    );
    if (response.status === 200) {
      return parseDelivery(await readBody(response, POLL_BYTES));
    }
    await response.body?.cancel();
    if (response.status === 204) return undefined;
    if (response.status === 401 || response.status === 403) {
      throw new DeviceConfigurationError(
        'The relay rejected the device key. Check or replace it and restart the companion.',
      );
    }
    throw new Error('Device relay poll failed');
  }

  async function forward(job) {
    const { method, body } = job.request;
    try {
      const response = await request(
        loopback,
        LOCAL_MCP_URL,
        {
          method,
          headers: {
            ...selectHeaders(job.request.headers, REQUEST_HEADERS),
            authorization: 'Bearer ' + config.assistantKey,
          },
          ...(method === 'POST' ? { body } : {}),
        },
        47_000,
      );
      const responseBody = await readBody(response, LOCAL_RESPONSE_BYTES);
      if (response.status >= 300 && response.status < 400) {
        return deviceError(
          'The local Ultra Tasks MCP endpoint returned an unexpected redirect.',
        );
      }
      if (response.status === 401) {
        return deviceError(
          'Ultra Tasks rejected the local assistant key. Check the key on the connected device.',
        );
      }
      return {
        status: response.status,
        headers: selectHeaders(response.headers, RESPONSE_HEADERS),
        body: responseBody,
      };
    } catch {
      return deviceError(
        'The local Ultra Tasks request did not return a usable result. It may have been applied. Check the task before retrying.',
      );
    }
  }

  async function reply(id, localResponse) {
    let body = JSON.stringify({ id, response: localResponse });
    if (Buffer.byteLength(body) > REPLY_BYTES) {
      body = JSON.stringify({
        id,
        response: deviceError(
          'Ultra Tasks returned too much data for this request. Try a smaller read.',
        ),
      });
    }
    for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
      try {
        const response = await request(
          fetcher,
          replyUrl,
          {
            method: 'POST',
            headers: { ...relayHeaders, 'content-type': 'application/json' },
            body,
          },
          4_000,
        );
        await response.body?.cancel();
        if (response.status === 204 || response.status === 404) return;
        if (response.status === 401 || response.status === 403) {
          throw new DeviceConfigurationError(
            'The relay rejected the device key. Check or replace it and restart the companion.',
          );
        }
      } catch (error) {
        if (error instanceof DeviceConfigurationError) throw error;
      }
      if (attempt < 2) await wait(500 * 2 ** attempt);
    }
    if (!signal.aborted) {
      report(
        'Could not deliver the tool result to the relay. The local request was sent once.',
      );
    }
  }

  let failures = 0;
  while (!signal.aborted) {
    try {
      const job = await poll();
      if (failures) report('The relay is reachable again.');
      failures = 0;
      if (job && !signal.aborted) {
        await reply(job.id, await forward(job));
      } else if (!signal.aborted) {
        await wait(250);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof DeviceConfigurationError) throw error;
      if (!failures)
        report(
          'Could not reach the relay. Check its URL and HTTPS connection. Retrying.',
        );
      failures = Math.min(failures + 1, 6);
      try {
        await wait(Math.min(30_000, 1_000 * 2 ** (failures - 1)));
      } catch {
        if (signal.aborted) return;
        throw new Error('Device delay failed');
      }
    }
  }
}

if (require.main === module) {
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());
  Promise.resolve()
    .then(() => readConfig(process.env))
    .then((config) => {
      console.log('Ultra Tasks companion is running. Keep Ultra Tasks open.');
      return runDevice(config, { signal: controller.signal });
    })
    .catch((error) => {
      console.error(
        error instanceof DeviceConfigurationError
          ? error.message
          : 'The Ultra Tasks companion stopped unexpectedly.',
      );
      process.exitCode = 1;
    });
}

module.exports = { readConfig, runDevice };
