// Animated brand logo: the same 4-second loop as on fakeortrue.app
// (glitching "fake" half, scanning beam, check drawn in, "or" pill flipping to blue, "true" underline).
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { C } from '../theme';

const DURATION = 4000;
const AnimatedRect = Animated.createAnimatedComponent(Rect);
const AnimatedPath = Animated.createAnimatedComponent(Path);

type Frames = [number, number][]; // [percent, value]

/** CSS steps(1,end): each value holds until the next keyframe. */
function steps(t: Animated.Value, frames: Frames) {
  const input: number[] = [];
  const output: number[] = [];
  frames.forEach(([p, v], i) => {
    const next = i < frames.length - 1 ? frames[i + 1][0] : 100;
    input.push(p / 100, Math.max(p / 100, next / 100 - 0.0001));
    output.push(v, v);
  });
  return t.interpolate({ inputRange: input, outputRange: output });
}

/** Linear keyframes (percent → value). */
function keys(t: Animated.Value, frames: Frames) {
  return t.interpolate({ inputRange: frames.map((f) => f[0] / 100), outputRange: frames.map((f) => f[1]) });
}

const JIT: Frames[] = [
  [[0, 0], [3, -14], [5, 9], [7, -4], [9, 0], [18, 12], [20, -8], [22, 0], [33, -16], [35, 6], [37, 0], [60, -15], [62, 11], [64, 0], [74, 10], [76, -12], [78, 0]],
  [[0, 0], [4, 12], [6, -10], [8, 0], [24, 15], [26, -5], [28, 0], [40, -11], [42, 8], [44, 0], [66, 14], [68, -9], [70, 0], [80, -13], [82, 0]],
  [[0, 0], [2, -9], [4, 0], [11, 13], [13, -7], [15, 0], [27, -12], [29, 10], [31, 0], [58, -14], [60, 4], [62, 0], [73, -15], [75, 0]],
];
const BAR_PATTERN = [0, 1, 2, 0, 2, 1, 0, 2, 1, 0, 2];
const CHECK_LEN = 64.5; // length of the check path below

function useLoop() {
  const [t] = useState(() => new Animated.Value(0));
  const [still, setStill] = useState(false);
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (!alive) return;
        if (reduce) {
          setStill(true);
          t.setValue(0.7); // check drawn, pill blue: the "settled" frame
          return;
        }
        loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: DURATION, easing: Easing.linear, useNativeDriver: false }));
        loop.start();
      });
    return () => {
      alive = false;
      loop?.stop();
    };
  }, [t]);
  return { t, still };
}

export function AnimatedMark({ size = 40 }: { size?: number }) {
  const { t } = useLoop();
  return <MarkBody size={size} time={t} />;
}

function MarkBody({ size, time }: { size: number; time: Animated.Value }) {
  const jit = JIT.map((f) => steps(time, f));
  const beamX = keys(time, [[0, 98.5 - 78], [40, 98.5 + 78], [100, 98.5 + 78]]);
  const beamO = keys(time, [[0, 0], [6, 1], [40, 1], [46, 0], [100, 0]]);
  const dash = keys(time, [[0, CHECK_LEN], [42, CHECK_LEN], [56, 0], [100, 0]]);
  const checkO = keys(time, [[0, 1], [88, 1], [97, 0], [100, 0]]);
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200">
      <Defs>
        <ClipPath id="aL">
          <Path d="M100 26 A74 74 0 0 0 100 174 Z" />
        </ClipPath>
        <ClipPath id="aC">
          <Circle cx={100} cy={100} r={74} />
        </ClipPath>
      </Defs>
      <Circle cx={100} cy={100} r={91} fill="none" stroke={C.text} strokeOpacity={0.12} strokeWidth={4} />
      <Path d="M100 26 A74 74 0 0 1 100 174 Z" fill={C.true} />
      <G clipPath="url(#aL)">
        {BAR_PATTERN.map((k, i) => (
          <AnimatedRect key={i} x={Animated.add(jit[k], 22)} y={26 + i * 14} width={80} height={10} fill={C.fake} />
        ))}
      </G>
      <G clipPath="url(#aC)">
        <AnimatedRect x={beamX} y={20} width={3} height={160} rx={1.5} fill="#fff" opacity={beamO} />
      </G>
      <AnimatedPath
        d="M110 101 L125 117 L153 85"
        fill="none"
        stroke="#fff"
        strokeWidth={11}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={[CHECK_LEN, CHECK_LEN]}
        strokeDashoffset={dash}
        opacity={checkO}
      />
    </Svg>
  );
}

export function AnimatedWordmark({ fontSize = 26, markSize }: { fontSize?: number; markSize?: number }) {
  const { t } = useLoop();
  const F = fontSize;
  const pf = Math.max(10, F * 0.42); // "or" pill text size
  const glitchX = steps(t, [[0, 0], [3, -6], [5, 5], [7, -3], [9, 0], [18, 6], [20, -4], [22, 0], [60, -5], [62, 6], [64, 0], [74, -6], [76, 0]]);
  const glitchY = steps(t, [[0, 0], [3, 2], [5, -2], [7, 1], [9, 0], [20, -1], [22, 0], [60, 1], [62, -2], [64, 0]]);
  const skew = steps(t, [[0, 0], [3, -14], [5, 10], [7, 0], [18, -8], [20, 0], [60, -10], [62, 0], [74, 12], [76, 0]]).interpolate({
    inputRange: [-90, 90],
    outputRange: ['-90deg', '90deg'],
  });
  const ghostBlue = steps(t, [[0, 0], [3, 7], [5, -6], [7, 0], [18, -7], [20, 0], [60, 6], [62, 0], [74, 5], [76, 0]]);
  const ghostBlueO = steps(t, [[0, 0], [3, 1], [7, 0], [18, 1], [20, 0], [60, 1], [62, 0], [74, 1], [76, 0]]);
  const ghostWarmO = steps(t, [[0, 0], [3, 1], [5, 0], [60, 1], [62, 0]]);
  const pillColor = t.interpolate({
    inputRange: [0, 0.38, 0.52, 0.9, 1],
    outputRange: [C.fake, C.fake, C.true, C.true, C.fake],
  });
  const knobX = keys(t, [[0, 0], [38, 0], [52, 1.15 * pf], [90, 1.15 * pf], [100, 0]]);
  const uline = t.interpolate({ inputRange: [0, 0.44, 0.58, 1], outputRange: ['0%', '0%', '100%', '100%'] });
  const ulineO = keys(t, [[0, 1], [88, 1], [97, 0], [100, 0]]);
  const fakeStyle = { fontSize: F, lineHeight: F * 1.2 };

  return (
    <View style={st.row} accessible accessibilityRole="header" accessibilityLabel="Fake or True">
      <MarkBody size={markSize ?? F * 1.45} time={t} />
      <View style={{ marginLeft: F * 0.32 }}>
        <Animated.Text style={[st.ghost, fakeStyle, { color: C.true, opacity: ghostBlueO, transform: [{ translateX: ghostBlue }] }]}>
          fake
        </Animated.Text>
        <Animated.Text style={[st.ghost, fakeStyle, { color: '#F0A27E', opacity: ghostWarmO, transform: [{ translateX: -5 }] }]}>
          fake
        </Animated.Text>
        <Animated.Text
          style={[st.fake, fakeStyle, { transform: [{ translateX: glitchX }, { translateY: glitchY }, { skewX: skew }] }]}
        >
          fake
        </Animated.Text>
      </View>
      <Animated.View
        style={[
          st.pill,
          {
            marginHorizontal: F * 0.2,
            width: 3.23 * pf,
            height: 2.08 * pf,
            borderRadius: 1.04 * pf,
            borderWidth: Math.max(1.2, 0.115 * pf),
            borderColor: pillColor,
          },
        ]}
      >
        <Text style={[st.or, { fontSize: pf, lineHeight: pf * 1.2 }]}>or</Text>
        <Animated.View
          style={[
            st.knob,
            {
              left: 0.46 * pf,
              bottom: -0.42 * pf,
              width: pf,
              height: Math.max(2, 0.23 * pf),
              borderRadius: 0.12 * pf,
              backgroundColor: pillColor,
              transform: [{ translateX: knobX }],
            },
          ]}
        />
      </Animated.View>
      <View>
        <Text style={[st.true, { fontSize: F, lineHeight: F * 1.2 }]}>true</Text>
        <Animated.View
          style={[st.uline, { bottom: -0.05 * F, height: Math.max(2, 0.062 * F), width: uline, opacity: ulineO }]}
        />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  fake: { color: C.fake, fontWeight: '400', letterSpacing: -0.5 },
  ghost: { position: 'absolute', left: 0, top: 0, fontWeight: '400', letterSpacing: -0.5 },
  pill: { alignItems: 'center', justifyContent: 'center' },
  or: { color: C.text, fontFamily: 'monospace', fontWeight: '500' },
  knob: { position: 'absolute' },
  true: { color: C.true, fontWeight: '700', letterSpacing: -0.5 },
  uline: { position: 'absolute', left: 1, backgroundColor: C.true, borderRadius: 2 },
});
