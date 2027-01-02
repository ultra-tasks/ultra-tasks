import { tauriDesktop } from './tauri-desktop';
import { tauriFetch } from './tauri-fetch';

const answerFrame = (head: object, body = ''): ArrayBuffer => {
  const headBytes = new TextEncoder().encode(JSON.stringify(head));
  const bodyBytes = new TextEncoder().encode(body);
  const frame = new Uint8Array(4 + headBytes.length + bodyBytes.length);
  new DataView(frame.buffer).setUint32(0, headBytes.length, true);
  frame.set(headBytes, 4);
  frame.set(bodyBytes, 4 + headBytes.length);
  return frame.buffer;
};

const ok = { status: 200, url: 'https://cal.test/a', redirected: false, headers: [] };

describe('tauriFetch', () => {
  let webRequest: jasmine.Spy<typeof tauriDesktop.webRequest>;

  const sent = (): { head: Record<string, unknown>; body: string } => {
    const frame = webRequest.calls.mostRecent().args[0];
    const length = new DataView(frame.buffer).getUint32(0, true);
    const text = new TextDecoder();
    return {
      head: JSON.parse(text.decode(frame.subarray(4, 4 + length))),
      body: text.decode(frame.subarray(4 + length)),
    };
  };

  beforeEach(() => {
    webRequest = spyOn(tauriDesktop, 'webRequest').and.resolveTo(
      answerFrame(ok, 'hello'),
    );
  });

  it('sends the method, headers and body, and returns the answer', async () => {
    webRequest.and.resolveTo(
      answerFrame(
        {
          status: 207,
          url: 'https://dav.test/b',
          redirected: true,
          headers: [['ETag', '"1"']],
        },
        'grüße',
      ),
    );

    const response = await tauriFetch('https://dav.test/a', {
      method: 'PROPFIND',
      headers: { Depth: '1' },
      body: 'übung',
    });

    const { head, body } = sent();
    expect(head['method']).toBe('PROPFIND');
    expect(head['url']).toBe('https://dav.test/a');
    expect(head['headers']).toContain(['depth', '1']);
    expect(head['redirect']).toBe('follow');
    expect(head['allowSelfSigned']).toBe(false);
    expect(body).toBe('übung');
    expect(response.status).toBe(207);
    expect(response.headers.get('etag')).toBe('"1"');
    expect(response.url).toBe('https://dav.test/b');
    expect(response.redirected).toBe(true);
    expect(await response.text()).toBe('grüße');
  });

  it('passes on the redirect rule and the choice for a self-signed certificate', async () => {
    await tauriFetch('https://jira.test/', {
      redirect: 'error',
      isAllowSelfSigned: true,
    });

    expect(sent().head['redirect']).toBe('error');
    expect(sent().head['allowSelfSigned']).toBe(true);
  });

  it('accepts an answer that has no body', async () => {
    webRequest.and.resolveTo(answerFrame({ ...ok, status: 204 }));

    expect((await tauriFetch('https://dav.test/a')).status).toBe(204);
  });

  it('reports a failed connection like fetch does', async () => {
    webRequest.and.rejectWith('failed');

    await expectAsync(tauriFetch('https://cal.test/a')).toBeRejectedWithError(
      TypeError,
      'Failed to fetch',
    );
  });

  it('rejects as soon as it is aborted', async () => {
    webRequest.and.returnValue(new Promise(() => undefined));
    const abort = new AbortController();
    const request = tauriFetch('https://cal.test/a', { signal: abort.signal });
    setTimeout(() => abort.abort());

    await expectAsync(request).toBeRejectedWith(
      jasmine.objectContaining({ name: 'AbortError' }),
    );
  });
});
