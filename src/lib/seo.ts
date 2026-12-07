export interface PageSeoConfig {
  title: string;
  description: string;
  path?: string;
  type?: 'website' | 'article';
  jsonLd?: Record<string, unknown>;
}

function upsertMeta(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function applyPageSeo({
  title,
  description,
  path,
  type = 'website',
  jsonLd,
}: PageSeoConfig) {
  if (typeof document === 'undefined') return;
  document.title = title;

  const cleanDesc = description.slice(0, 160);
  const canonicalHref = `${window.location.origin}${path ?? window.location.pathname}`;

  upsertMeta('meta[name="description"]', 'name', 'description', cleanDesc);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', cleanDesc);
  upsertMeta('meta[property="og:type"]', 'property', 'og:type', type);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalHref);
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', cleanDesc);

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = canonicalHref;

  if (jsonLd) {
    let script = document.head.querySelector<HTMLScriptElement>(
      'script[data-cinepulse-dynamic-ld="true"]'
    );
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.cinepulseDynamicLd = 'true';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(jsonLd);
  }
}
