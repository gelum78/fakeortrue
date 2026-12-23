import type { ComponentRef, Ref } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { CheckKind, CheckResult } from '../lib/api';
import { C, VERDICT_COLOR, VERDICT_LABEL } from '../theme';
import { Wordmark } from './Logo';
import { QrCode } from './QrCode';

// Drawn at 360x450 and captured at 1080x1350 (3x), the same format as the web card.
const FOOT: Record<CheckKind, string> = {
  photo: 'AI check of a photo. “True” = no signs of AI found.',
  video: 'AI check of a video. “True” = no signs of AI found.',
  link: 'AI check of the post’s cover image.',
  news: 'Check based on published fact-checks.',
  deep: 'AI analysis of web sources.',
};

export const CARD_W = 360;
export const CARD_H = 450;

export type CardRef = ComponentRef<typeof View>;
type Props = { result: CheckResult; kind: CheckKind; photoUri?: string | null; cardRef: Ref<CardRef> };

export function ShareCard({ result, kind, photoUri, cardRef }: Props) {
  const col = VERDICT_COLOR[result.verdict];
  const reasons = result.reasons.slice(0, photoUri ? 2 : 3);
  return (
    <View ref={cardRef} collapsable={false} style={s.card}>
      <Wordmark scale={0.8} />
      <View style={s.panel}>
        {photoUri ? <Image source={{ uri: photoUri }} style={s.photo} resizeMode="cover" /> : null}
        <View style={s.top}>
          <View style={[s.pill, { backgroundColor: col }]}>
            <Text style={s.pillText}>{VERDICT_LABEL[result.verdict]}</Text>
          </View>
          {result.confidence ? (
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.pct}>{result.confidence}%</Text>
              <Text style={s.small}>confidence</Text>
            </View>
          ) : null}
        </View>
        <View style={s.bar}>
          <View style={[s.fill, { backgroundColor: col, width: `${Math.max(2, result.confidence)}%` }]} />
        </View>
        {reasons.map((r, i) => (
          <View key={i} style={s.reason}>
            <View style={[s.dot, { backgroundColor: col }]} />
            <Text style={s.reasonText} numberOfLines={3}>{r}</Text>
          </View>
        ))}
        <Text style={[s.small, { marginTop: 'auto' }]}>
          {FOOT[kind]}
        </Text>
      </View>
      <View style={s.foot}>
        <View style={{ flex: 1 }}>
          <Text style={s.tag}>Check before you share.</Text>
          <Text style={s.url}>fakeortrue.app</Text>
          <Text style={s.get}>Free checks for photos, videos and news</Text>
        </View>
        <View style={s.qr}>
          <QrCode size={62} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { width: CARD_W, height: CARD_H, backgroundColor: C.bg, padding: 20, alignItems: 'stretch' },
  panel: { flex: 1, marginTop: 14, backgroundColor: C.panel, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 16 },
  photo: { height: 96, borderRadius: 8, marginBottom: 12, backgroundColor: C.soft },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 },
  pillText: { color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: 0.5 },
  pct: { color: C.text, fontSize: 22, fontWeight: '700' },
  small: { color: C.muted, fontSize: 10 },
  bar: { height: 6, borderRadius: 3, backgroundColor: C.soft, marginVertical: 14, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  reason: { flexDirection: 'row', marginBottom: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 6, marginRight: 8 },
  reasonText: { flex: 1, color: C.text, fontSize: 12.5, lineHeight: 17 },
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 12 },
  tag: { color: C.text, fontSize: 15, fontWeight: '700' },
  url: { color: C.fake, fontSize: 14, fontWeight: '700', marginTop: 2 },
  get: { color: C.muted, fontSize: 10, marginTop: 3 },
  qr: { borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: C.line },
});
