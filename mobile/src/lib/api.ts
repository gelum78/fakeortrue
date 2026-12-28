import { SITE, type Verdict } from '../theme';

export type Source = { publisher?: string; title?: string; url: string; rating?: string };

export type Post = { platform: string; author: string; caption: string; thumbnail: string; url: string; images?: string[] };

export type CheckResult = {
  verdict: Verdict;
  confidence: number;
  reasons: string[];
  sources?: Source[];
  post?: Post;
};

export type CheckKind = 'photo' | 'video' | 'link' | 'news' | 'deep';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const BY_CODE: Record<string, string> = {
  rate_limited: 'Too many checks. Please wait a minute.',
  not_configured: 'This check is not available yet.',
  image_too_large: 'That photo is too large.',
  unsupported_type: 'This file type is not supported.',
  video_too_large: 'That video is too large (max 50 MB).',
  video_too_long: 'That video is too long. Please use one under 1 minute.',
  invalid_url: 'That does not look like a link.',
  unsupported_platform: 'Paste a link from TikTok, Instagram, Facebook, X or YouTube.',
  post_unreadable: 'This platform does not share the details of this post. Save the video or photo and check it in the Video or Photo tab.',
  post_unreachable: 'We could not open that post. Check the link and try again.',
  analysis_error: 'The AI analysis is not available right now. Please try again later.',
};

const TIMEOUT: Record<CheckKind, number> = { photo: 40000, video: 90000, link: 30000, news: 20000, deep: 75000 };
const PATH: Record<CheckKind, string> = {
  photo: '/api/check-image',
  video: '/api/check-video',
  link: '/api/check-link',
  news: '/api/check-news',
  deep: '/api/analyze-claim',
};

export async function postJson<T = any>(path: string, payload: object, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(SITE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client': 'fakeortrue-app' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, 'No connection, or the check took too long. Please try again.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    const code = data && typeof data.error === 'string' ? data.error : '';
    throw new ApiError(res.status, BY_CODE[code] || 'Something went wrong. Please try again.', code);
  }
  return data as T;
}

export async function runCheck(kind: CheckKind, payload: object): Promise<CheckResult> {
  const data = await postJson<any>(PATH[kind], payload, TIMEOUT[kind]);
  if (!data.verdict) throw new ApiError(500, 'Something went wrong. Please try again.');
  return {
    verdict: data.verdict,
    confidence: Number(data.confidence) || 0,
    reasons: Array.isArray(data.reasons) ? data.reasons : [],
    sources: Array.isArray(data.sources)
      ? data.sources.filter((s: Source) => s && /^https?:\/\//.test(String(s.url)))
      : [],
    post: data.post && typeof data.post === 'object' ? data.post : undefined,
  };
}

export const FINE_PRINT: Record<CheckKind, string> = {
  photo: '“True” means no signs of AI generation were found. It does not prove a photo is genuine or unedited.',
  video: '“True” means no signs of AI video generation were found in the sampled frames. It does not prove the video is genuine, unedited or shown in its real context.',
  link: 'Only what the platform shows publicly was checked: the cover image or photos, and the caption. Videos are not downloaded.',
  news: 'Based on published fact-checks only. No result does not mean a claim is true or false.',
  deep: 'AI analysis of web sources. It can make mistakes. Check the sources below before you decide.',
};
