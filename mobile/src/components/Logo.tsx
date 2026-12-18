import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { C } from '../theme';

const BARS = [22, 14, 22, 28, 22, 16, 22, 26, 22, 18, 22];

export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200">
      <Defs>
        <ClipPath id="l">
          <Path d="M100 26 A74 74 0 0 0 100 174 Z" />
        </ClipPath>
      </Defs>
      <Circle cx={100} cy={100} r={91} fill="none" stroke={C.text} strokeOpacity={0.14} strokeWidth={5} />
      <Path d="M100 26 A74 74 0 0 1 100 174 Z" fill={C.true} />
      <G clipPath="url(#l)" fill={C.fake}>
        {BARS.map((x, i) => (
          <Rect key={i} x={x} y={26 + i * 14} width={80} height={10} />
        ))}
      </G>
      <Path d="M110 101 L125 117 L153 85" fill="none" stroke="#fff" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function Wordmark({ scale = 1 }: { scale?: number }) {
  return (
    <View style={styles.row}>
      <LogoMark size={34 * scale} />
      <Text style={[styles.f, { fontSize: 24 * scale, marginLeft: 8 * scale }]}>fake</Text>
      <View style={[styles.orBox, { paddingHorizontal: 7 * scale, marginHorizontal: 6 * scale, borderWidth: 1.5 * scale }]}>
        <Text style={[styles.or, { fontSize: 12 * scale }]}>or</Text>
      </View>
      <Text style={[styles.t, { fontSize: 24 * scale }]}>true</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  f: { color: C.fake, fontWeight: '400', letterSpacing: -0.3 },
  orBox: { borderColor: C.line, borderRadius: 999 },
  or: { color: C.text, fontWeight: '500', fontFamily: 'monospace' },
  t: { color: C.true, fontWeight: '700', letterSpacing: -0.3 },
});
