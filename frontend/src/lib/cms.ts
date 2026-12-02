import { sanityClient } from './sanity';
import type { Article, Category } from './types';
import { getBaseUrl, rankSearchResults } from './utils';

// Lightweight projection for lists (Home, Directory, Search, Core Subjects)
// Omitting htmlContent and body saves >95% bandwidth (reduces payload from ~5MB to ~70KB)
const articleListProjection = `
  _id,
  title,
  slug,
  excerpt,
  contentType,
  author,
  tags,
  keywords,
  mainImage{asset->{url}, alt},
  category->{title, slug},
  publishedAt,
  _createdAt,
  _updatedAt
`;

// Full projection only needed when reading a single article page
const articleDetailProjection = `
  _id,
  title,
  slug,
  excerpt,
  contentType,
  htmlContent,
  body,
  author,
  tags,
  keywords,
  mainImage{asset->{url}, alt},
  category->{title, slug},
  publishedAt,
  _createdAt,
  _updatedAt
`;

const mapCategory = (doc: any): Category => ({
  id: doc._id,
  name: doc.title,
  slug: doc.slug?.current || doc.title.toLowerCase().replace(/\s+/g, '-'),
  description: doc.description || '',
  createdAt: doc._createdAt,
});

const parseKeywords = (keywordsInput: any): string[] => {
  if (!keywordsInput) return [];
  if (Array.isArray(keywordsInput)) {
    return keywordsInput.map((k: any) => String(k).trim()).filter(Boolean);
  }
  if (typeof keywordsInput === 'string') {
    return keywordsInput
      .split(/[\n,]+/)
      .map((k) => k.trim())
      .filter(Boolean);
  }
  return [];
};

const cleanArticleTitle = (title: string): string => {
  if (!title) return '';
  return title
    .replace(/\s*Alternative:\s*$/i, '')
    .replace(/Chapter 2:Mastering/i, 'Chapter 2: Mastering')
    .replace(/\s{2,}/g, ' ')
    .trim();
};

const cleanArticleExcerpt = (excerpt: string | undefined, slug: string, title: string): string => {
  if (slug === 'project-1' || /scam\s*gurad/i.test(excerpt || '')) {
    return 'An AI-powered digital trust and fraud prevention platform built with Google Gemini to identify social engineering scams and deceptive payment requests in real time.';
  }
  if (!excerpt || excerpt.trim().length === 0) {
    return `In-depth technical breakdown and implementation walkthrough for ${cleanArticleTitle(title)}.`;
  }
  return excerpt.trim();
};

const mapArticle = (doc: any): Article => {
  const slug = doc.slug?.current || doc._id;
  const title = cleanArticleTitle(doc.title);
  return {
    id: doc._id,
    title,
    slug,
    excerpt: cleanArticleExcerpt(doc.excerpt, slug, title),
    content: doc.body || '',
    contentType: doc.contentType || 'richText',
    htmlContent: doc.htmlContent || '',
    category: doc.category?.title || 'General News',
    author: doc.author || 'Editorial',
    coverImage: doc.mainImage?.asset?.url || '',
    tags: doc.tags || [],
    keywords: parseKeywords(doc.keywords),
    published: true,
    views: 0,
    createdAt: doc.publishedAt || doc._createdAt,
    updatedAt: doc._updatedAt,
  };
};

const contentApi = async <T>(params: Record<string, string>): Promise<T | null> => {
  const query = new URLSearchParams(params).toString();
  
  // Resolve relative URLs for Node.js server-side execution (e.g., during sitemap creation)
  const isServer = typeof window === 'undefined';
  const baseUrl = isServer ? getBaseUrl() : '';

  try {
    const response = await fetch(`${baseUrl}/api/content?${query}`);
    if (!response.ok) {
      return null;
    }

    return (await response.json()) as T;
  } catch (error) {
    console.error('Content API request failed:', error);
    return null;
  }
};

export const contentSource = {
  isSanityConfigured: !!sanityClient,
  
  async getArticles(): Promise<Article[]> {
    if (typeof window === 'undefined' && sanityClient) {
      try {
        const docs = await sanityClient.fetch<any[]>(
          `*[_type == "post"] | order(publishedAt desc) {${articleListProjection}}`
        );
        return docs.map(mapArticle);
      } catch (error) {
        console.error('Server-side getArticles failed:', error);
      }
    }
    return (await contentApi<Article[]>({ resource: 'articles' })) || [];
  },

  async getArticlesByCategory(category: string): Promise<Article[]> {
    if (typeof window === 'undefined' && sanityClient) {
      try {
        const docs = await sanityClient.fetch<any[]>(
          `*[_type == "post" && (
            category->slug.current == $category ||
            lower(category->title) match lower($category) ||
            $category in tags
          )] | order(publishedAt desc) {${articleListProjection}}`,
          { category }
        );
        return docs.map(mapArticle);
      } catch (error) {
        console.error('Server-side getArticlesByCategory failed:', error);
      }
    }
    return (await contentApi<Article[]>({ resource: 'articles', category })) || [];
  },

  async getArticleBySlug(slug: string): Promise<Article | null> {
    if (typeof window === 'undefined' && sanityClient) {
      try {
        const doc = await sanityClient.fetch<any | null>(
          `*[_type == "post" && slug.current == $slug][0] {${articleDetailProjection}}`,
          { slug }
        );
        return doc ? mapArticle(doc) : null;
      } catch (error) {
        console.error('Server-side getArticleBySlug failed:', error);
      }
    }
    return (await contentApi<Article | null>({ resource: 'article', slug })) || null;
  },

  async getCategories(): Promise<Category[]> {
    if (typeof window === 'undefined' && sanityClient) {
      try {
        const docs = await sanityClient.fetch<any[]>(
          `*[_type == "category"] | order(title asc) {_id, title, slug, description, _createdAt}`
        );
        return docs.map(mapCategory);
      } catch (error) {
        console.error('Server-side getCategories failed:', error);
      }
    }
    return (await contentApi<Category[]>({ resource: 'categories' })) || [];
  },

  async searchArticles(query: string): Promise<Article[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    if (typeof window === 'undefined' && sanityClient) {
      try {
        const docs = await sanityClient.fetch<any[]>(
          `*[_type == "post" && (
            title match $searchTerm ||
            slug.current match $searchTerm ||
            excerpt match $searchTerm ||
            pt::text(body) match $searchTerm ||
            htmlContent match $searchTerm ||
            category->title match $searchTerm ||
            tags[] match $searchTerm
          )] | order(publishedAt desc) {${articleListProjection}}`,
          { searchTerm: `*${trimmed}*` }
        );
        return rankSearchResults(docs.map(mapArticle), trimmed);
      } catch (error) {
        console.error('Server-side searchArticles failed:', error);
      }
    }
    return (await contentApi<Article[]>({ resource: 'search', q: trimmed })) || [];
  },
};