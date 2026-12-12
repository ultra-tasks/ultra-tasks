import { randomUUID } from 'node:crypto';

export const REQUEST_HEADERS = [
  'accept',
  'content-type',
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
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_PENDING = 8;

export function pickHeaders(headers, names) {
  const result = {};
  for (const name of names) {
    const value = headers[name];
    if (
      typeof value === 'string' &&
      value.length <= 2048 &&
      !/[^\x20-\x7e]/.test(value)
    ) {
      result[name] = value;
    }
  }
  return result;
}

export function parseDesktopReply(data) {
  const response = data?.response;
  if (
    !data ||
    typeof data.id !== 'string' ||
    !response ||
    !Number.isInteger(response.status) ||
    response.status < 200 ||
    response.status >= 600 ||
    (response.status >= 300 && response.status < 400) ||
    !response.headers ||
    typeof response.headers !== 'object' ||
    Array.isArray(response.headers) ||
    typeof response.body !== 'string' ||
    Buffer.byteLength(response.body) > MAX_RESPONSE_BYTES
  )
    return undefined;

  return {
    id: data.id,
    response: {
      status: response.status,
      headers: pickHeaders(response.headers, RESPONSE_HEADERS),
      body: response.body,
    },
  };
}

export function createDeviceTransport({ waitMs = 55_000, pollMs = 20_000 } = {}) {
  const pending = new Map();
  let waitingPoll;

  const finish = (job, outcome) => {
    if (!pending.delete(job.id)) return;
    clearTimeout(job.timeout);
    job.resolve(outcome);
  };

  const next = () => {
    for (const job of pending.values()) {
      if (job.delivered) continue;
      if (!job.isAuthorized()) {
        finish(job, { unauthorized: true });
        continue;
      }
      job.delivered = true;
      return { id: job.id, request: job.request };
    }
    return undefined;
  };

  const finishPoll = (job) => {
    if (!waitingPoll) return;
    const { resolve, timeout } = waitingPoll;
    waitingPoll = undefined;
    clearTimeout(timeout);
    resolve(job);
  };

  return {
    send(request, isAuthorized, owner) {
      if (owner.destroyed) return Promise.resolve({ disconnected: true });
      if (pending.size >= MAX_PENDING) return Promise.resolve({ busy: true });
      return new Promise((resolve) => {
        const job = {
          id: randomUUID(),
          request,
          isAuthorized,
          resolve,
          delivered: false,
        };
        pending.set(job.id, job);
        job.timeout = setTimeout(() => finish(job, { timeout: true }), waitMs);
        owner.once('close', () => finish(job, { disconnected: true }));
        if (waitingPoll) {
          const queued = next();
          if (queued) finishPoll(queued);
        }
      });
    },

    poll(owner) {
      if (waitingPoll) return Promise.resolve({ busy: true });
      const queued = next();
      if (queued) return Promise.resolve(queued);
      return new Promise((resolve) => {
        const poll = { resolve, timeout: setTimeout(() => finishPoll(), pollMs) };
        waitingPoll = poll;
        owner.once('close', () => {
          if (waitingPoll === poll) finishPoll();
        });
      });
    },

    reply({ id, response }) {
      const job = pending.get(id);
      if (!job?.delivered) return false;
      finish(job, job.isAuthorized() ? { response } : { unauthorized: true });
      return true;
    },

    cancelUnauthorized() {
      for (const job of pending.values()) {
        if (!job.isAuthorized()) finish(job, { unauthorized: true });
      }
    },

    close() {
      finishPoll();
      for (const job of pending.values()) finish(job, { disconnected: true });
    },
  };
}
