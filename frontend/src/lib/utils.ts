export function getBaseUrl(): string {
  let url = process.env.NEXT_PUBLIC_SITE_URL 
    || (process.env.NEXT_PUBLIC_CF_PAGES_URL ? `https://${process.env.NEXT_PUBLIC_CF_PAGES_URL}` : '')
    || (process.env.CF_PAGES_URL ? `https://${process.env.CF_PAGES_URL}` : '')
    || (process.env.NEXT_PUBLIC_VERCEL_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}` : '')
    || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
    || 'http://localhost:3000';
  
  if (url && !url.startsWith('http://') && !url.startsWith('https://')) {
    url = `https://${url}`;
  }
  
  // Strip trailing slashes to prevent double slashes in paths
  url = url.replace(/\/+$/, '');
  
  return url;
}

export function rankSearchResults<
  T extends {
    title?: string;
    slug?: string;
    excerpt?: string;
    category?: string;
    tags?: string[];
    keywords?: string[];
  }
>(articles: T[], query: string): T[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];

  const qSlug = q.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const tokens = q.split(/\s+/).filter(Boolean);

  const scored = articles.map((article) => {
    const title = (article.title || '').toLowerCase();
    const slug = (article.slug || '').toLowerCase();
    const excerpt = (article.excerpt || '').toLowerCase();
    const category = (article.category || '').toLowerCase();
    const tags = (article.tags || []).map((t) => String(t).toLowerCase());
    const keywords = (article.keywords || []).map((k) => String(k).toLowerCase());

    let score = 0;
    if (title === q) score += 2000;
    else if (title.includes(q)) score += 1000;

    if (qSlug && slug === qSlug) score += 900;
    else if (qSlug && slug.includes(qSlug)) score += 700;

    if (tags.some((t) => t === q) || keywords.some((k) => k === q)) score += 600;
    else if (tags.some((t) => t.includes(q)) || keywords.some((k) => k.includes(q))) score += 400;

    if (excerpt.includes(q)) score += 300;
    if (category.includes(q)) score += 250;

    const metaBlob = `${title} ${slug} ${tags.join(' ')} ${keywords.join(' ')} ${excerpt} ${category}`;
    let metaTokenHits = 0;
    let titleTokenHits = 0;
    for (const tok of tokens) {
      if (metaBlob.includes(tok)) metaTokenHits++;
      if (title.includes(tok)) titleTokenHits++;
    }
    if (tokens.length > 1 && metaTokenHits === tokens.length) score += 200;
    score += titleTokenHits * 60 + metaTokenHits * 30;

    return { article, score };
  });

  const hasStrongMatch = scored.some((s) => s.score >= 200);
  const filtered =
    hasStrongMatch && tokens.length > 1 ? scored.filter((s) => s.score >= 120) : scored;

  filtered.sort((a, b) => b.score - a.score);
  return filtered.map((s) => s.article);
}
