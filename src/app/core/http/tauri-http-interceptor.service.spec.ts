import { TestBed } from '@angular/core/testing';
import {
  HTTP_INTERCEPTORS,
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptorsFromDi,
  withXhr,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { tauriDesktop } from '../platform/tauri-desktop';
import { TauriHttpInterceptorService } from './tauri-http-interceptor.service';

interface Answer {
  status?: number;
  headers?: [string, string][];
  body?: BlobPart;
}

describe('TauriHttpInterceptorService', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let webRequest: jasmine.Spy<typeof tauriDesktop.webRequest>;

  const answer = async ({
    status = 200,
    headers = [],
    body = '',
  }: Answer): Promise<void> => {
    const url = 'https://tracker.test/final';
    const head = new TextEncoder().encode(
      JSON.stringify({ status, url, redirected: false, headers }),
    );
    const length = new DataView(new ArrayBuffer(4));
    length.setUint32(0, head.length, true);
    webRequest.and.resolveTo(await new Blob([length.buffer, head, body]).arrayBuffer());
  };

  const sentHead = (): { method: string; url: string; headers: [string, string][] } => {
    const frame = webRequest.calls.mostRecent().args[0];
    const end = 4 + new DataView(frame.buffer).getUint32(0, true);
    return JSON.parse(new TextDecoder().decode(frame.subarray(4, end)));
  };

  beforeEach(() => {
    webRequest = spyOn(tauriDesktop, 'webRequest');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        {
          provide: HTTP_INTERCEPTORS,
          useClass: TauriHttpInterceptorService,
          multi: true,
        },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it("leaves the app's own files to the web view", () => {
    http.get('/assets/i18n/en.json').subscribe();

    httpMock.expectOne('/assets/i18n/en.json').flush({});
    expect(webRequest).not.toHaveBeenCalled();
  });

  it('sends JSON to another server and reads the JSON answer', async () => {
    await answer({ body: '{"id":1}' });

    const result = await firstValueFrom(
      http.post('https://tracker.test/issue', { a: 1 }, { params: { q: 'x y' } }),
    );

    expect(result).toEqual({ id: 1 });
    const head = sentHead();
    expect(head.method).toBe('POST');
    expect(head.url).toBe('https://tracker.test/issue?q=x%20y');
    expect(head.headers).toContain(['content-type', 'application/json']);
  });

  it('decodes text in the charset that the server names', async () => {
    await answer({
      headers: [['Content-Type', 'text/calendar; charset=ISO-8859-1']],
      body: new Uint8Array([0xfc]),
    });

    const text = await firstValueFrom(
      http.get('https://cal.test/a.ics', { responseType: 'text' }),
    );

    expect(text).toBe('ü');
  });

  it('reports an error answer with its status and JSON body', async () => {
    await answer({ status: 401, body: '{"message":"no"}' });

    const error: HttpErrorResponse = await firstValueFrom(
      http.get('https://tracker.test/me'),
    ).catch((e) => e);

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(401);
    expect(error.error).toEqual({ message: 'no' });
  });

  it('reports a failed connection as status 0', async () => {
    webRequest.and.rejectWith('failed');

    const error: HttpErrorResponse = await firstValueFrom(
      http.get('https://tracker.test/me'),
    ).catch((e) => e);

    expect(error.status).toBe(0);
  });
});
