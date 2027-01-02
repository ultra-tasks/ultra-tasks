import { IS_TAURI, tauriDesktop } from './tauri-desktop';

interface ResponseHead {
  status: number;
  url: string;
  redirected: boolean;
  headers: [string, string][];
}

/** These answers have no body, and `Response` refuses one. */
const STATUS_WITHOUT_BODY = new Set([204, 205, 304]);
const LENGTH_BYTES = 4;

/** Both directions use one block of bytes: the length of the JSON head, the head, the body. */
const joinFrame = (head: unknown, body: Uint8Array): Uint8Array => {
  const headBytes = new TextEncoder().encode(JSON.stringify(head));
  const frame = new Uint8Array(LENGTH_BYTES + headBytes.length + body.length);
  new DataView(frame.buffer).setUint32(0, headBytes.length, true);
  frame.set(headBytes, LENGTH_BYTES);
  frame.set(body, LENGTH_BYTES + headBytes.length);
  return frame;
};

const splitFrame = (
  frame: Uint8Array<ArrayBuffer>,
): [ResponseHead, Uint8Array<ArrayBuffer>] => {
  const bodyStart = LENGTH_BYTES + new DataView(frame.buffer).getUint32(0, true);
  const head = new TextDecoder().decode(frame.subarray(LENGTH_BYTES, bodyStart));
  return [JSON.parse(head) as ResponseHead, frame.subarray(bodyStart)];
};

const rejectOnAbort = (signal: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    const abort = (): void => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });

export interface TauriFetchInit extends RequestInit {
  /** Accept a certificate that no authority confirms. Only if the person chose it. */
  isAllowSelfSigned?: boolean;
}

/**
 * `fetch` through the desktop host (see src-tauri/src/web_requests.rs), for services that refuse
 * requests from a web page. It sends no cookies and no origin. The host asks the person before it
 * reaches a server on this computer or the local network.
 */
export const tauriFetch = async (
  input: RequestInfo | URL,
  init?: TauriFetchInit,
): Promise<Response> => {
  // Checks and completes the request like the browser would, such as the type of a form.
  const request = new Request(input, init);
  const head = {
    method: request.method,
    url: request.url,
    headers: [...request.headers],
    redirect: request.redirect === 'follow' ? 'follow' : 'error',
    allowSelfSigned: init?.isAllowSelfSigned === true,
  };
  const body = new Uint8Array(await request.arrayBuffer());
  request.signal.throwIfAborted();
  const answer = tauriDesktop
    .webRequest(joinFrame(head, body))
    .catch((reason: unknown) => {
      // `fetch` reports every failed connection this way.
      throw new TypeError(
        reason === 'local-server-denied'
          ? 'Access to this local server was not allowed'
          : 'Failed to fetch',
      );
    });
  const frame = await Promise.race([answer, rejectOnAbort(request.signal)]);
  const [responseHead, responseBody] = splitFrame(new Uint8Array(frame));
  const response = new Response(
    STATUS_WITHOUT_BODY.has(responseHead.status) ? null : responseBody,
    { status: responseHead.status, headers: responseHead.headers },
  );
  // A constructed response has neither.
  Object.defineProperties(response, {
    url: { value: responseHead.url },
    redirected: { value: responseHead.redirected },
  });
  return response;
};

/** `fetch` for services outside the app, which have no web page in mind. */
export const serviceFetch = (input: string, init?: TauriFetchInit): Promise<Response> =>
  IS_TAURI ? tauriFetch(input, init) : fetch(input, init);
