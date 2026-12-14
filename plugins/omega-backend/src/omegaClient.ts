import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';

/** The largest response body read from omega, in bytes. */
const RESPONSE_BYTES_MAX = 8 * 1024 * 1024;

/** The longest error message from omega carried into a Backstage error. */
const ERROR_MESSAGE_LENGTH_MAX = 300;

/**
 * Files holding the TLS material the backend presents to omega. They are read
 * on every request, so a client SVID rotated on disk (omega issues X.509-SVIDs
 * for 30 minutes by default) is picked up without a restart.
 */
export type OmegaTlsFiles = {
  caFile?: string;
  certFile?: string;
  keyFile?: string;
};

export type OmegaClientOptions = {
  baseUrl: string;
  tls: OmegaTlsFiles;
  timeoutMs: number;
};

/** omega answered with a status other than 200. */
export class OmegaResponseError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(path: string, status: number, detail: string) {
    super(
      `omega answered ${status} for GET ${path}${detail ? `: ${detail}` : ''}`,
    );
    this.name = 'OmegaResponseError';
    this.status = status;
    this.path = path;
  }
}

/** Reads omega's control-plane API with the backend's own credentials. */
export class OmegaClient {
  private readonly base: URL;
  private readonly options: OmegaClientOptions;

  constructor(options: OmegaClientOptions) {
    const base = new URL(options.baseUrl);
    if (base.protocol !== 'https:' && base.protocol !== 'http:') {
      throw new Error(
        `omega.baseUrl must be http or https, got ${base.protocol}`,
      );
    }
    const hasCert = options.tls.certFile !== undefined;
    if (hasCert !== (options.tls.keyFile !== undefined)) {
      throw new Error(
        'omega.tls.certFile and omega.tls.keyFile must be set together',
      );
    }
    if (base.protocol === 'http:' && (hasCert || options.tls.caFile)) {
      throw new Error('omega.tls is set but omega.baseUrl is not https');
    }
    this.base = base;
    this.options = options;
  }

  /** GETs `path` (with its query) relative to the base URL and parses JSON. */
  async getJson<T>(path: string): Promise<T> {
    const url = new URL(path.replace(/^\//, ''), this.withTrailingSlash());
    const body = await this.get(url, path);
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new Error(`omega returned a body that is not JSON for GET ${path}`);
    }
  }

  private withTrailingSlash(): URL {
    const base = new URL(this.base.toString());
    if (!base.pathname.endsWith('/')) {
      base.pathname += '/';
    }
    return base;
  }

  private async tlsOptions(): Promise<https.RequestOptions> {
    const { caFile, certFile, keyFile } = this.options.tls;
    const [ca, cert, key] = await Promise.all([
      caFile ? readFile(caFile) : undefined,
      certFile ? readFile(certFile) : undefined,
      keyFile ? readFile(keyFile) : undefined,
    ]);
    return { ca, cert, key };
  }

  private async get(url: URL, path: string): Promise<string> {
    const secure = url.protocol === 'https:';
    const tls = secure ? await this.tlsOptions() : {};
    const transport = secure ? https : http;
    return new Promise((resolve, reject) => {
      const request = transport.request(
        url,
        {
          ...tls,
          method: 'GET',
          headers: { accept: 'application/json' },
          timeout: this.options.timeoutMs,
        },
        response => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > RESPONSE_BYTES_MAX) {
              request.destroy(
                new Error(
                  `omega's response to GET ${path} is over ${RESPONSE_BYTES_MAX} bytes`,
                ),
              );
              return;
            }
            chunks.push(chunk);
          });
          response.on('error', reject);
          response.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            if (response.statusCode !== 200) {
              reject(
                new OmegaResponseError(
                  path,
                  response.statusCode ?? 0,
                  errorDetail(body),
                ),
              );
              return;
            }
            resolve(body);
          });
        },
      );
      request.on('timeout', () => {
        request.destroy(
          new Error(
            `omega did not answer GET ${path} within ${this.options.timeoutMs} ms`,
          ),
        );
      });
      request.on('error', reject);
      request.end();
    });
  }
}

/** omega reports errors as `{"error": "..."}`; keep that message, bounded. */
function errorDetail(body: string): string {
  let message = body;
  try {
    const parsed = JSON.parse(body);
    if (parsed && typeof parsed.error === 'string') {
      message = parsed.error;
    }
  } catch {
    // Not JSON: keep the raw body.
  }
  return message.trim().slice(0, ERROR_MESSAGE_LENGTH_MAX);
}
