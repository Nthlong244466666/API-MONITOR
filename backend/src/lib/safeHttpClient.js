import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { resolvePublicAddresses, validateTargetUrl, UnsafeTargetError } from './ssrfGuard.js';

export const EXECUTION_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 1_048_576;

const FORBIDDEN_HEADERS = new Set([
  'host',
  'connection',
  'proxy-connection',
  'proxy-authorization',
  'proxy-authenticate',
  'transfer-encoding',
  'content-length',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'expect',
  'accept-encoding',
  'via',
  'forwarded',
]);

export function checkedHeaders(input) {
  if (input == null) return { accept: 'application/json, text/plain, */*', 'accept-encoding': 'identity' };
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid request headers');
  const entries = Object.entries(input);
  if (entries.length > 100) throw new Error('Too many request headers');
  const output = { accept: 'application/json, text/plain, */*', 'accept-encoding': 'identity' };
  for (const [name, value] of entries) {
    const lower = name.toLowerCase();
    if (
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/.test(name) ||
      FORBIDDEN_HEADERS.has(lower) ||
      lower.startsWith('proxy-') ||
      lower.startsWith('x-forwarded-') ||
      typeof value !== 'string' ||
      value.length > 8192 ||
      /[\r\n\0]/.test(value)
    ) {
      throw Object.assign(new Error('Unsupported or unsafe request header'), {
        code: 'INVALID_REQUEST_CONFIG',
      });
    }
    output[lower] = value;
  }
  return output;
}

// A short connection budget allows another vetted IP to be tried before the
// global 10s deadline. No retry is permitted once the HTTP connection is ready.
const CONNECT_ATTEMPT_MS = 2_000;
const RETRYABLE_CONNECT_ERRORS = new Set([
  'CONNECT_ATTEMPT_TIMEOUT',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'ENETDOWN',
  'EADDRNOTAVAIL',
  'ECONNRESET',
]);

function connectionError() {
  return Object.assign(new Error('Connection attempt timed out'), { code: 'CONNECT_ATTEMPT_TIMEOUT' });
}

function requestToAddress({ url, method, headers, requestBody, address, deadline, timeoutMs }) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const isHttps = url.protocol === 'https:';
  const client = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    let settled = false;
    let connected = false;
    let responseStarted = false;
    let connectionTimer;
    const cleanup = () => clearTimeout(connectionTimer);
    const rejectOnce = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      // The caller may retry only if the connection was not ready and no
      // response has started. This avoids duplicating submitted POST bodies.
      error.retryBeforeConnected = !connected && !responseStarted;
      reject(error);
    };
    const request = client.request(
      {
        protocol: url.protocol,
        hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers,
        agent: false,
        autoSelectFamily: false,
        signal: deadline,
        timeout: timeoutMs,
        maxHeaderSize: 16_384,
        ...(isHttps && { rejectUnauthorized: true, servername: isIP(hostname) ? '' : hostname }),
        lookup: (_name, _options, callback) => callback(null, address.address, address.family),
      },
      (response) => {
        responseStarted = true;
        cleanup();
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            request.destroy(
              Object.assign(new Error('Response size limit exceeded'), { code: 'RESPONSE_TOO_LARGE' }),
            );
          } else chunks.push(chunk);
        });
        response.on('end', () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({
            statusCode: response.statusCode ?? null,
            responseHeaders: response.headers,
            responseBody: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', rejectOnce);
      },
    );

    request.on('socket', (socket) => {
      const readyEvent = isHttps ? 'secureConnect' : 'connect';
      socket.once(readyEvent, () => {
        connected = true;
        cleanup();
      });
      // The timer covers only connection establishment, not server processing.
      connectionTimer = setTimeout(() => request.destroy(connectionError()), CONNECT_ATTEMPT_MS);
      connectionTimer.unref?.();
    });
    request.on('timeout', () => {
      request.destroy(Object.assign(new Error('Request timed out'), { code: 'TIMEOUT' }));
    });
    request.on('error', rejectOnce);
    request.end(requestBody ?? undefined);
  });
}

export async function safeHttpRequest({
  url: rawUrl,
  method,
  headers,
  body,
  timeoutMs = EXECUTION_TIMEOUT_MS,
}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    throw Object.assign(new Error('Invalid timeout'), { code: 'INVALID_REQUEST_CONFIG' });
  }
  const url = validateTargetUrl(rawUrl);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  // The same AbortSignal limits DNS + every connection attempt + response read.
  const deadline = AbortSignal.timeout(timeoutMs);
  const started = performance.now();
  const addresses = await resolvePublicAddresses(hostname);
  const requestHeaders = checkedHeaders(headers);
  if ((method === 'GET' || method === 'HEAD') && body != null && body.length > 0) {
    throw Object.assign(new Error('GET/HEAD bodies are not supported'), { code: 'INVALID_REQUEST_CONFIG' });
  }
  const requestBody = body == null ? null : Buffer.from(body, 'utf8');
  if (requestBody && requestBody.length > 100_000) {
    throw Object.assign(new Error('Request body exceeds size limit'), { code: 'INVALID_REQUEST_CONFIG' });
  }
  if (requestBody) requestHeaders['content-length'] = String(requestBody.length);

  let lastError;
  for (const address of addresses) {
    if (deadline.aborted) break;
    try {
      const result = await requestToAddress({
        url,
        method,
        headers: requestHeaders,
        requestBody,
        address,
        deadline,
        timeoutMs,
      });
      return { ...result, responseTimeMs: Math.round(performance.now() - started) };
    } catch (error) {
      lastError = error;
      // Never retry a response failure, a TLS validation failure, or a request
      // that may already have reached the destination server.
      if (!error.retryBeforeConnected || !RETRYABLE_CONNECT_ERRORS.has(error.code)) throw error;
    }
  }
  if (deadline.aborted) throw Object.assign(new Error('Request timed out'), { code: 'TIMEOUT' });
  throw lastError ?? Object.assign(new Error('No reachable public address'), { code: 'NETWORK_ERROR' });
}

export { UnsafeTargetError };
