import { SITE, type Verdict } from '../theme';

export type Source = { publisher?: string; title?: string; url: string; rating?: string };

export type CheckResult = {
  verdict: Verdict;
  confidence: number;
  reasons: string[];
  sources?: Source[];
};

export type CheckKind = 'photo' | 'news' | 'deep';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MESSAGES: Record<number, string> = {
  413: 'That photo is too large.',
  415: 'Please choose a JPG, PNG or WebP photo.',
  429: 'Too many checks. Please wait a minute.',
  503: 'This check is not available yet.',
};

const TIMEOUT: Record<CheckKind, number> = { photo: 40000, news: 20000, deep: 75000 };
const PATH: Record<CheckKind, string> = {
  photo: '/api/check-image',
  news: '/api/check-news',
  deep: '/api/analyze-claim',
};

export async function runCheck(kind: CheckKind, payload: object): Promise<CheckResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT[kind]);
  let res: Response;
  try {
    res = await fetch(SITE + PATH[kind], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client': 'fakeortrue-app' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.verdict) {
    throw new ApiError(res.status, MESSAGES[res.status] || 'Something went wrong. Please try again.');
  }
  return {
    verdict: data.verdict,
    confidence: Number(data.confidence) || 0,
    reasons: Array.isArray(data.reasons) ? data.reasons : [],
    sources: Array.isArray(data.sources)
      ? data.sources.filter((s: Source) => s && /^https?:\/\//.test(String(s.url)))
      : [],
  };
}

export const FINE_PRINT: Record<CheckKind, string> = {
  photo: '“True” means no signs of AI generation were found. It does not prove a photo is genuine or unedited.',
  news: 'Based on published fact-checks only. No result does not mean a claim is true or false.',
  deep: 'AI analysis of web sources. It can make mistakes. Check the sources below before you decide.',
};
