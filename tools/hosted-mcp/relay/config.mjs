const validSecret = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(value);

export const AUTH_METHODS = ['none', 'client_secret_basic', 'client_secret_post'];
const STATIC_AUTH_METHODS = [...AUTH_METHODS, 'either'];

function jsonArray(raw, name) {
  const value = JSON.parse(raw || '[]');
  if (!Array.isArray(value)) throw new Error(`${name} must be a JSON array`);
  return value;
}

export function isRedirectUri(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('https://'))
    return false;
  try {
    const uri = new URL(value);
    return (
      uri.protocol === 'https:' && !uri.username && !uri.password && !value.includes('#')
    );
  } catch {
    return false;
  }
}

export function readRelayConfig(env = process.env) {
  const origin = env.ULTRA_RELAY_PUBLIC_ORIGIN;
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://')) {
    throw new Error(
      'ULTRA_RELAY_PUBLIC_ORIGIN must be a canonical HTTPS origin with no path',
    );
  }

  const ownerSecret = env.ULTRA_RELAY_OWNER_SECRET;
  const deviceSecret = env.ULTRA_RELAY_DEVICE_SECRET;
  if (
    !validSecret(ownerSecret) ||
    !validSecret(deviceSecret) ||
    ownerSecret === deviceSecret
  ) {
    throw new Error(
      'Set distinct URL-safe ULTRA_RELAY_OWNER_SECRET and ULTRA_RELAY_DEVICE_SECRET values',
    );
  }
  const port = Number(env.ULTRA_RELAY_PORT || 3897);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid ULTRA_RELAY_PORT');

  const clients = jsonArray(env.ULTRA_RELAY_CLIENTS_JSON, 'ULTRA_RELAY_CLIENTS_JSON');
  const registrationRedirects = jsonArray(
    env.ULTRA_RELAY_DCR_REDIRECT_URIS,
    'ULTRA_RELAY_DCR_REDIRECT_URIS',
  );
  if (
    clients.length > 32 ||
    registrationRedirects.length > 32 ||
    !registrationRedirects.every(isRedirectUri)
  ) {
    throw new Error(
      'Configure up to 32 static clients and 32 exact HTTPS dynamic registration redirects',
    );
  }
  const clientIds = new Set();
  for (const client of clients) {
    if (
      !client ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(client.id) ||
      typeof client.id !== 'string' ||
      typeof client.name !== 'string' ||
      !client.name.trim() ||
      client.name.length > 100 ||
      clientIds.has(client.id) ||
      !STATIC_AUTH_METHODS.includes(client.authMethod) ||
      !Array.isArray(client.redirectUris) ||
      client.redirectUris.length === 0 ||
      client.redirectUris.length > 8 ||
      !client.redirectUris.every(isRedirectUri) ||
      (client.authMethod !== 'none' &&
        (!validSecret(client.secret) ||
          client.secret === ownerSecret ||
          client.secret === deviceSecret))
    ) {
      throw new Error('Invalid static OAuth client configuration');
    }
    clientIds.add(client.id);
  }
  if (!clients.length && !registrationRedirects.length) {
    throw new Error(
      'Configure a static OAuth client or an exact dynamic registration redirect',
    );
  }
  return { origin, port, ownerSecret, deviceSecret, clients, registrationRedirects };
}
