import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { readRelayConfig } from './config.mjs';
import { bearerFrom, createOAuth, secretsMatch } from './oauth.mjs';
import {
  createDeviceTransport,
  parseDesktopReply,
  pickHeaders,
  REQUEST_HEADERS,
} from './transport.mjs';

const FORM_LIMIT = 16 * 1024;
const MCP_REQUEST_LIMIT = 64 * 1024;
const DEVICE_REPLY_LIMIT = 2 * 1024 * 1024;
const DEFAULT_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

const send = (res, status, headers = {}, body) => {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { ...DEFAULT_HEADERS, ...headers });
  res.end(body);
};

const sendJson = (res, status, body, headers = {}) =>
  send(
    res,
    status,
    { 'Content-Type': 'application/json', ...headers },
    JSON.stringify(body),
  );

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

async function readBody(req, limit) {
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw new RequestError(413, 'request_too_large');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new RequestError(413, 'request_too_large');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

const hasType = (req, mediaType) =>
  req.headers['content-type']?.split(';')[0].trim().toLowerCase() === mediaType;

async function readJson(req, limit) {
  if (!hasType(req, 'application/json'))
    throw new RequestError(415, 'unsupported_media_type');
  const raw = await readBody(req, limit);
  try {
    return JSON.parse(raw);
  } catch {
    throw new RequestError(400, 'invalid_json');
  }
}

async function readForm(req) {
  if (!hasType(req, 'application/x-www-form-urlencoded'))
    throw new RequestError(415, 'unsupported_media_type');
  return new URLSearchParams(await readBody(req, FORM_LIMIT));
}

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );

const renderConsent = ({ id, name, clientId, redirectUri }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Allow access to Ultra Tasks</title><style>
:root { color-scheme: light dark; font: 1rem/1.45 system-ui, sans-serif; }
main { max-width: 36rem; margin: 12vh auto; padding: 1.5rem; overflow-wrap: anywhere; }
label, input { display: block; } input { margin: .5rem 0 1rem; padding: .55rem; width: min(100%, 25rem); }
button { padding: .5rem .9rem; margin-inline-end: .4rem; }
</style></head><body><main><h1>Allow access to Ultra Tasks</h1>
<p><strong>${escapeHtml(name)}</strong> is asking to use the task permissions selected for this relay in the desktop app.</p>
<dl><dt>Client identifier</dt><dd>${escapeHtml(clientId)}</dd><dt>Returns to</dt><dd>${escapeHtml(redirectUri)}</dd></dl>
<form method="post" action="/oauth/authorize" autocomplete="off">
<input type="hidden" name="consent_id" value="${escapeHtml(id)}">
<label for="owner-secret">Relay owner key</label><input type="password" id="owner-secret" name="owner_secret" maxlength="128" required>
<button type="submit" name="decision" value="approve">Allow access</button>
<button type="submit" name="decision" value="deny" formnovalidate>Deny</button></form></main></body></html>`;

const formSecurity = (redirectUri) => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(redirectUri).origin}; base-uri 'none'; frame-ancestors 'none'`,
  'X-Frame-Options': 'DENY',
});

const sendOAuth = (res, reply) => {
  if (reply.location) return send(res, 303, { Location: reply.location });
  if (!reply.body) return send(res, reply.status);
  return sendJson(
    res,
    reply.status,
    reply.body,
    reply.status === 401 ? { 'WWW-Authenticate': 'Basic realm="Ultra Tasks relay"' } : {},
  );
};

export function createRelay(config, options = {}) {
  const oauth = createOAuth(config, options.now);
  const device = createDeviceTransport(options);
  const expectedHost = new URL(config.origin).host;
  const unauthorized = (res, tokenWasPresented) =>
    sendJson(
      res,
      401,
      { error: 'invalid_token' },
      {
        'WWW-Authenticate':
          oauth.challenge + (tokenWasPresented ? ', error="invalid_token"' : ''),
      },
    );

  const handler = async (req, res) => {
    const target = new URL(req.url, config.origin);
    if (
      req.headers.host !== expectedHost ||
      target.origin !== config.origin ||
      !req.url.startsWith('/') ||
      req.url.split('?')[0] !== target.pathname
    ) {
      return sendJson(res, 400, { error: 'invalid_endpoint' });
    }
    const { pathname, search, searchParams } = target;
    const { method } = req;
    if (search && pathname !== '/oauth/authorize')
      return sendJson(res, 400, { error: 'invalid_request' });

    if (
      method === 'GET' &&
      (pathname === '/.well-known/oauth-protected-resource/mcp' ||
        pathname === '/.well-known/oauth-protected-resource')
    ) {
      return sendJson(res, 200, oauth.resourceMetadata);
    }
    if (method === 'GET' && pathname === '/.well-known/oauth-authorization-server')
      return sendJson(res, 200, oauth.metadata);

    if (pathname === '/oauth/authorize') {
      if (method === 'GET') {
        const consent = oauth.begin(searchParams);
        return consent.id
          ? send(res, 200, formSecurity(consent.redirectUri), renderConsent(consent))
          : sendOAuth(res, consent);
      }
      if (method === 'POST') {
        if (req.headers.origin !== config.origin)
          return sendJson(res, 403, { error: 'invalid_origin' });
        return sendOAuth(res, oauth.consent(await readForm(req)));
      }
      return send(res, 405, { Allow: 'GET, POST' });
    }

    if (method === 'POST' && pathname === '/oauth/token') {
      const reply = oauth.exchange(req, await readForm(req));
      if (reply.invalidatedGrant) device.cancelUnauthorized();
      return sendOAuth(res, reply);
    }
    if (method === 'POST' && pathname === '/oauth/revoke') {
      const reply = oauth.unlink(req, await readForm(req));
      if (reply.status === 200) device.cancelUnauthorized();
      return sendOAuth(res, reply);
    }
    if (
      method === 'POST' &&
      pathname === '/oauth/register' &&
      oauth.metadata.registration_endpoint
    ) {
      return sendOAuth(res, oauth.register(await readJson(req, FORM_LIMIT)));
    }

    const credential = bearerFrom(req.headers.authorization);
    if (pathname === '/admin/clients' || pathname === '/admin/revoke') {
      if (!secretsMatch(credential, config.ownerSecret))
        return sendJson(res, 401, { error: 'invalid_token' });
      if (method === 'GET' && pathname === '/admin/clients')
        return sendJson(res, 200, { clients: oauth.listClients() });
      if (method === 'POST' && pathname === '/admin/revoke') {
        const { client_id: id } = (await readJson(req, FORM_LIMIT)) ?? {};
        if (typeof id !== 'string' || !oauth.revokeClient(id))
          return sendJson(res, 404, { error: 'unknown_client' });
        device.cancelUnauthorized();
        return send(res, 204);
      }
      return send(res, 405, { Allow: pathname === '/admin/clients' ? 'GET' : 'POST' });
    }

    if (pathname === '/device/poll' || pathname === '/device/reply') {
      if (!secretsMatch(credential, config.deviceSecret))
        return sendJson(res, 401, { error: 'invalid_token' });
      if (method === 'GET' && pathname === '/device/poll') {
        const work = await device.poll(res);
        if (work?.busy) return sendJson(res, 409, { error: 'poll_in_progress' });
        return work ? sendJson(res, 200, work) : send(res, 204);
      }
      if (method === 'POST' && pathname === '/device/reply') {
        const reply = parseDesktopReply(await readJson(req, DEVICE_REPLY_LIMIT));
        if (!reply) return sendJson(res, 400, { error: 'invalid_reply' });
        return send(res, device.reply(reply) ? 204 : 404);
      }
      return send(res, 405, { Allow: pathname === '/device/poll' ? 'GET' : 'POST' });
    }

    if (pathname !== '/mcp') return sendJson(res, 404, { error: 'not_found' });
    if (req.headers.origin !== undefined && req.headers.origin !== config.origin)
      return sendJson(res, 403, { error: 'invalid_origin' });
    const clientId = oauth.validate(credential);
    if (!clientId) return unauthorized(res, !!credential);
    if (method !== 'POST' && method !== 'GET' && method !== 'DELETE')
      return send(res, 405, { Allow: 'POST, GET, DELETE' });
    if (method === 'POST' && !hasType(req, 'application/json'))
      return sendJson(res, 415, { error: 'unsupported_media_type' });
    const body = await readBody(req, MCP_REQUEST_LIMIT);
    const stillAuthorized = () => oauth.validate(credential) === clientId;
    if (!stillAuthorized()) return unauthorized(res, true);
    const forward = await device.send(
      { method, headers: pickHeaders(req.headers, REQUEST_HEADERS), body },
      stillAuthorized,
      res,
    );
    if (forward.unauthorized) return unauthorized(res, true);
    if (forward.busy)
      return sendJson(res, 503, { error: 'relay_busy' }, { 'Retry-After': '2' });
    if (forward.timeout)
      return sendJson(res, 504, { error: 'desktop_timeout', outcome: 'unknown' });
    if (!forward.response) return;
    const { status, headers, body: responseBody } = forward.response;
    if (status === 401) return sendJson(res, 502, { error: 'desktop_key_rejected' });
    return send(res, status, headers, responseBody);
  };

  const server = createServer(
    {
      headersTimeout: 10_000,
      requestTimeout: 25_000,
      keepAliveTimeout: 5_000,
      maxHeaderSize: 16_384,
    },
    (req, res) => {
      handler(req, res).catch((error) => {
        if (error instanceof RequestError)
          sendJson(res, error.status, { error: error.message });
        else sendJson(res, 500, { error: 'relay_error' });
      });
    },
  );
  server.maxConnections = 128;
  server.on('close', () => device.close());
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const config = readRelayConfig();
    const server = createRelay(config);
    server.on('error', (error) => {
      console.error(
        `Could not start Ultra Tasks relay (${error.code ?? 'unknown error'}).`,
      );
      process.exitCode = 1;
    });
    server.listen(config.port, '127.0.0.1', () =>
      console.log(`Ultra Tasks relay listening on loopback port ${config.port}.`),
    );
  } catch (error) {
    console.error(
      error instanceof SyntaxError ? 'Invalid relay configuration JSON.' : error.message,
    );
    process.exitCode = 1;
  }
}
