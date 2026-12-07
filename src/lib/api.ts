export class PreviewSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PreviewSessionError';
  }
}

export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const res = await fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';

  if (
    res.url.includes('__cookie_check') ||
    rawText.includes('<title>Cookie check</title>') ||
    rawText.includes('_aistudio-iframe.js')
  ) {
    throw new PreviewSessionError(
      'Preview session verification is required before live API calls can run. Click Reload Preview to refresh your session.'
    );
  }

  if (
    rawText.trimStart().startsWith('<') ||
    (!contentType.includes('application/json') &&
      !rawText.trimStart().startsWith('{') &&
      !rawText.trimStart().startsWith('['))
  ) {
    const titleMatch = rawText.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
    const htmlTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
    const detail = htmlTitle ? ` (${htmlTitle})` : '';
    throw new Error(
      `Live backend returned an unexpected HTML response${detail} (HTTP ${res.status}). Click Reload Preview or Retry.`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(`Unable to parse response from server (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string };
    throw new Error(errObj?.error || `Request failed with status ${res.status}.`);
  }

  return parsed as T;
}
