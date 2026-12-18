export const C = {
  bg: '#FAF7F2',
  panel: '#FFFFFF',
  soft: '#F3EEE6',
  line: '#E7DFD3',
  text: '#1F1A16',
  muted: '#6B6158',
  fake: '#E4500E',
  true: '#2558E8',
  unclear: '#8C8173',
};

export type Verdict = 'fake' | 'true' | 'unclear';

export const VERDICT_COLOR: Record<Verdict, string> = {
  fake: C.fake,
  true: C.true,
  unclear: C.unclear,
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  fake: 'FAKE',
  true: 'TRUE',
  unclear: 'UNCLEAR',
};

export const SITE = 'https://fakeortrue.app';
