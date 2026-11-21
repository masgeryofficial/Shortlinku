import { ARTICLE_CATEGORIES } from './articleSeeds';
import { HELP_CATEGORIES } from './helpCenterSeeds';
import { Article, ArticleCategory, HelpArticle, HelpArticleCategory } from '../types';

export function slugifyText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function getArticleCategorySlug(category: string): string {
  return slugifyText(category) || 'berita';
}

export function getArticleUrlSlug(article: Pick<Article, 'id' | 'slug' | 'title'>): string {
  return slugifyText(article.title) || slugifyText(article.slug || '') || article.id;
}

export function getArticleCategoryPath(category: string): string {
  return `/artikel/${encodeURIComponent(getArticleCategorySlug(category))}`;
}

export function getArticlePath(article: Pick<Article, 'id' | 'slug' | 'title'>): string {
  return `/artikel/${encodeURIComponent(getArticleUrlSlug(article))}`;
}

export interface ResolvedArticleRoute {
  mode: 'all' | 'category' | 'article' | 'not-found';
  category?: ArticleCategory;
  article?: Article;
}

export function resolveArticleRouteParam(
  rawParam: string | undefined,
  articles: Article[],
  categories: ArticleCategory[] = ARTICLE_CATEGORIES
): ResolvedArticleRoute {
  const cleaned = decodeURIComponent(String(rawParam || '')).replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.toLowerCase() === 'kategori') {
    return { mode: 'all' };
  }

  let candidate = cleaned;
  if (cleaned.toLowerCase().startsWith('kategori/')) {
    candidate = cleaned.slice('kategori/'.length).replace(/^\/+|\/+$/g, '');
    if (!candidate) return { mode: 'all' };
  }

  const normalized = slugifyText(candidate);
  const matchedCat = categories.find(
    (cat) => getArticleCategorySlug(cat) === normalized || cat.toLowerCase() === candidate.toLowerCase()
  );
  if (matchedCat) {
    return { mode: 'category', category: matchedCat };
  }

  const lowerRaw = candidate.toLowerCase();
  const matchedArticle = articles.find((art) => {
    const titleSlug = slugifyText(art.title);
    const savedSlug = slugifyText(art.slug || '');
    return (
      titleSlug === normalized ||
      String(art.slug || '').toLowerCase() === lowerRaw ||
      (savedSlug && savedSlug === normalized) ||
      art.id.toLowerCase() === lowerRaw
    );
  });

  if (matchedArticle) {
    return {
      mode: 'article',
      category: matchedArticle.category,
      article: matchedArticle,
    };
  }

  return { mode: 'not-found' };
}

export function getHelpCategorySlug(category: string): string {
  return slugifyText(category) || 'tutorial';
}

export function getHelpArticleUrlSlug(article: Pick<HelpArticle, 'id' | 'slug' | 'title'>): string {
  return slugifyText(article.title) || slugifyText(article.slug || '') || article.id;
}

export function getHelpCategoryPath(category: string): string {
  return `/pusat-bantuan/${encodeURIComponent(getHelpCategorySlug(category))}`;
}

export function getHelpArticlePath(article: Pick<HelpArticle, 'id' | 'slug' | 'title'>): string {
  return `/pusat-bantuan/${encodeURIComponent(getHelpArticleUrlSlug(article))}`;
}

export interface ResolvedHelpRoute {
  mode: 'all' | 'category' | 'article' | 'not-found';
  category?: HelpArticleCategory;
  article?: HelpArticle;
}

export function resolveHelpRouteParam(
  rawParam: string | undefined,
  articles: HelpArticle[],
  categories: { id: HelpArticleCategory }[] = HELP_CATEGORIES
): ResolvedHelpRoute {
  const cleaned = decodeURIComponent(String(rawParam || '')).replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.toLowerCase() === 'kategori') {
    return { mode: 'all' };
  }

  let candidate = cleaned;
  if (cleaned.toLowerCase().startsWith('kategori/')) {
    candidate = cleaned.slice('kategori/'.length).replace(/^\/+|\/+$/g, '');
    if (!candidate) return { mode: 'all' };
  }

  const normalized = slugifyText(candidate);
  const matchedCat = categories.find(
    (cat) => getHelpCategorySlug(cat.id) === normalized || cat.id.toLowerCase() === candidate.toLowerCase()
  );
  if (matchedCat) {
    return { mode: 'category', category: matchedCat.id };
  }

  const lowerRaw = candidate.toLowerCase();
  const matchedArticle = articles.find((art) => {
    const titleSlug = slugifyText(art.title);
    const savedSlug = slugifyText(art.slug || '');
    return (
      titleSlug === normalized ||
      String(art.slug || '').toLowerCase() === lowerRaw ||
      (savedSlug && savedSlug === normalized) ||
      art.id.toLowerCase() === lowerRaw
    );
  });

  if (matchedArticle) {
    return {
      mode: 'article',
      category: matchedArticle.category,
      article: matchedArticle,
    };
  }

  return { mode: 'not-found' };
}
