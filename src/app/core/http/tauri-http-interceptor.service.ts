import { Injectable } from '@angular/core';
import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandler,
  HttpHeaders,
  HttpInterceptor,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Observable } from 'rxjs';
import { tauriFetch } from '../platform/tauri-fetch';

/** Some servers put this in front of JSON, and Angular removes it too. */
const XSSI_PREFIX = /^\)\]\}',?\n/;

const isOtherServer = (url: string): boolean => {
  const { protocol, origin } = new URL(url, location.href);
  return /^https?:$/.test(protocol) && origin !== location.origin;
};

const decodeText = (body: ArrayBuffer, contentType: string | null): string => {
  const charset = /charset="?([^";\s]+)/i.exec(contentType ?? '')?.[1];
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    // The server named a charset that does not exist.
    return new TextDecoder().decode(body);
  }
};

/**
 * In the Tauri app, sends requests to other servers through the desktop host. Without it, a
 * service has to accept requests from a web page, which most calendars and issue trackers do not.
 */
@Injectable()
export class TauriHttpInterceptorService implements HttpInterceptor {
  intercept(
    req: HttpRequest<unknown>,
    next: HttpHandler,
  ): Observable<HttpEvent<unknown>> {
    if (!isOtherServer(req.urlWithParams)) return next.handle(req);
    return new Observable((observer) => {
      const abort = new AbortController();
      this._send(req, abort.signal).then(
        (response) => {
          observer.next(response);
          observer.complete();
        },
        (error: unknown) => observer.error(error),
      );
      return () => abort.abort();
    });
  }

  private async _send(
    req: HttpRequest<unknown>,
    signal: AbortSignal,
  ): Promise<HttpResponse<unknown>> {
    const url = req.urlWithParams;
    const headers = new Headers();
    for (const name of req.headers.keys()) {
      for (const value of req.headers.getAll(name) ?? []) headers.append(name, value);
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json, text/plain, */*');
    }
    const contentType = req.detectContentTypeHeader();
    if (contentType && !headers.has('Content-Type')) {
      headers.set('Content-Type', contentType);
    }

    let response: Response;
    let content: ArrayBuffer;
    try {
      response = await tauriFetch(url, {
        method: req.method,
        headers,
        body: req.serializeBody() as BodyInit | null,
        signal,
      });
      content = await response.arrayBuffer();
    } catch (error) {
      throw new HttpErrorResponse({ error, status: 0, statusText: 'Unknown Error', url });
    }

    const meta = {
      headers: new HttpHeaders(response.headers),
      status: response.status,
      statusText: response.statusText,
      url: response.url,
    };
    if (!response.ok) {
      const text = decodeText(content, response.headers.get('Content-Type'));
      let error: unknown = text;
      if (req.responseType === 'json') {
        try {
          error = JSON.parse(text.replace(XSSI_PREFIX, ''));
        } catch {
          // Servers often explain an error in plain text or HTML.
        }
      }
      throw new HttpErrorResponse({ ...meta, error });
    }
    try {
      return new HttpResponse({ ...meta, body: this._parse(req, response, content) });
    } catch (error) {
      throw new HttpErrorResponse({
        ...meta,
        error: {
          error,
          text: decodeText(content, response.headers.get('Content-Type')),
        },
      });
    }
  }

  private _parse(
    req: HttpRequest<unknown>,
    response: Response,
    content: ArrayBuffer,
  ): unknown {
    const contentType = response.headers.get('Content-Type');
    switch (req.responseType) {
      case 'arraybuffer':
        return content;
      case 'blob':
        return new Blob([content], { type: contentType ?? '' });
      case 'text':
        return decodeText(content, contentType);
      default: {
        const text = decodeText(content, contentType).replace(XSSI_PREFIX, '');
        return text ? (JSON.parse(text) as unknown) : null;
      }
    }
  }
}
