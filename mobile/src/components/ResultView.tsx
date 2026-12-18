import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { FINE_PRINT, type CheckKind, type CheckResult } from '../lib/api';
import { C, SITE, VERDICT_COLOR, VERDICT_LABEL } from '../theme';
import { CARD_H, CARD_W, ShareCard, type CardRef } from './ShareCard';

type Props = { result: CheckResult; kind: CheckKind; photoUri?: string | null };

export function shareText(r: CheckResult) {
  return `Fake or True says: ${VERDICT_LABEL[r.verdict]}${r.confidence ? ` (${r.confidence}%)` : ''}. Check before you share: ${SITE}`;
}

export function ResultView({ result, kind, photoUri }: Props) {
  const col = VERDICT_COLOR[result.verdict];
  const cardRef = useRef<CardRef>(null);
  const [note, setNote] = useState('');

  async function share() {
    setNote('');
    try {
      const uri = await captureRef(cardRef, { format: 'png', width: CARD_W * 3, height: CARD_H * 3, result: 'tmpfile' });
      if (Platform.OS !== 'web' && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: shareText(result), UTI: 'public.png' });
      } else {
        await Clipboard.setStringAsync(shareText(result));
        setNote('Sharing is not available here. Link copied instead.');
      }
    } catch {
      setNote('Could not create the image.');
    }
  }

  async function copy() {
    await Clipboard.setStringAsync(shareText(result));
    setNote('Copied.');
  }

  return (
    <View style={s.box}>
      <View style={s.top}>
        <View style={[s.pill, { backgroundColor: col }]}>
          <Text style={s.pillText}>{VERDICT_LABEL[result.verdict]}</Text>
        </View>
        {result.confidence ? <Text style={s.conf}>Confidence {result.confidence}%</Text> : null}
      </View>
      <View style={s.bar}>
        <View style={[s.fill, { backgroundColor: col, width: `${Math.max(2, result.confidence)}%` }]} />
      </View>
      {result.reasons.map((r, i) => (
        <View key={i} style={s.reason}>
          <View style={[s.dot, { backgroundColor: col }]} />
          <Text style={s.reasonText}>{r}</Text>
        </View>
      ))}
      {result.sources && result.sources.length > 0 ? (
        <View style={{ marginTop: 6 }}>
          <Text style={s.h}>Sources</Text>
          {result.sources.map((src, i) => (
            <Pressable key={i} onPress={() => WebBrowser.openBrowserAsync(src.url)} accessibilityRole="link">
              <Text style={s.link} numberOfLines={2}>
                {(src.publisher ? src.publisher + ': ' : '') + (src.rating || src.title || src.url)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={s.fine}>{FINE_PRINT[kind]}</Text>

      <View style={s.actions}>
        <Pressable style={[s.btn, { backgroundColor: C.text }]} onPress={share} accessibilityRole="button">
          <Text style={[s.btnText, { color: '#fff' }]}>Share result</Text>
        </Pressable>
        <Pressable style={[s.btn, s.alt]} onPress={copy} accessibilityRole="button">
          <Text style={s.btnText}>Copy text</Text>
        </Pressable>
      </View>
      {note ? <Text style={s.note}>{note}</Text> : null}

      {/* Off-screen card used only for the share image */}
      <View style={s.offscreen} pointerEvents="none">
        <ShareCard cardRef={cardRef} result={result} kind={kind} photoUri={photoUri} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { marginTop: 18, backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 18 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pill: { borderRadius: 999, paddingHorizontal: 18, paddingVertical: 7 },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 22, letterSpacing: 0.5 },
  conf: { color: C.muted, fontSize: 14 },
  bar: { height: 8, borderRadius: 4, backgroundColor: C.soft, marginVertical: 16, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  reason: { flexDirection: 'row', marginBottom: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 8, marginRight: 10 },
  reasonText: { flex: 1, color: C.text, fontSize: 15, lineHeight: 22 },
  h: { color: C.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 },
  link: { color: C.true, fontSize: 14, lineHeight: 20, marginBottom: 8, textDecorationLine: 'underline' },
  fine: { color: C.muted, fontSize: 12.5, lineHeight: 18, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  alt: { backgroundColor: C.panel, borderWidth: 1, borderColor: C.line },
  btnText: { fontSize: 15, fontWeight: '600', color: C.text },
  note: { color: C.true, fontSize: 13, marginTop: 10 },
  offscreen: { position: 'absolute', left: -10000, top: 0 },
});
