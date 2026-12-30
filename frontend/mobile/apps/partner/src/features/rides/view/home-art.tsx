// The captain Home's top picture, drawn as in the approved preview (Partner-Captain-Premium-V3.html):
// a city at dawn while off duty, a street plan with the captain's ping while on duty. Both are
// illustrations, not a live map (owner default, 2026-12-28): Home shows no real place.
import { COLOR_TOKENS, PALETTE } from "@vsolve/mobile-ui";
import { Navigation } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";

const SKY_TOP = PALETTE.warm[0];
const SUN = PALETTE.signal[200];
const FAR = PALETTE.signal[100];
const MID = PALETTE.warm[300];
const NEAR = PALETTE.warm[400];
const MONUMENT = PALETTE.signal[300];
const TREE = COLOR_TOKENS.successLine;
const GROUND = PALETTE.warm[100];

/** Light windows on a tower, in rows of three. */
function windows(width: number, height: number) {
  const rows = Math.max(0, Math.floor((height - 6) / 6));
  return Array.from({ length: rows * 3 }, (_, index) => (
    <Rect
      key={index}
      x={4 + (index % 3) * (width / 4)}
      y={6 + Math.floor(index / 3) * 6}
      width={3}
      height={2}
      fill={PALETTE.warm[0]}
      opacity={0.5}
    />
  ));
}

function Tower({ x, height, width = 21, fill }: { x: number; height: number; width?: number; fill: string }) {
  return (
    <G x={x} y={146 - height}>
      <Rect width={width} height={height} rx={1} fill={fill} />
      <Rect x={width * 0.68} width={width * 0.32} height={height} fill={PALETTE.warm[700]} opacity={0.12} />
      {windows(width, height)}
    </G>
  );
}

function Minaret({ x }: { x: number }) {
  return (
    <G x={x}>
      <Path d="M0 94V55H7V94M-1 55Q-2 51 3.5 47Q9 51 8 55Z" fill={MONUMENT} />
      <Path d="M-1 55H8M-1 61H8M-1 70H8M-1 81H8M3.5 49V43" stroke={PALETTE.signal[400]} strokeWidth={1.4} />
    </G>
  );
}

const FAR_BLOCKS = Array.from({ length: 24 }, (_, index) => ({ x: 17 * index, height: 15 + ((index * index * 7) % 39) }));
const TREES = [0, 18, 65, 83, 102, 185, 197, 211, 307, 333, 344, 376, 391];

/** Off duty: Hyderabad's skyline at dawn, fading to white on the left under the words. */
export function Skyline() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 390 184" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={SKY_TOP} />
          <Stop offset="0.78" stopColor={PALETTE.signal[100]} />
          <Stop offset="1" stopColor={PALETTE.signal[50]} />
        </LinearGradient>
        <LinearGradient id="dawn" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={SKY_TOP} stopOpacity={1} />
          <Stop offset="0.34" stopColor={SKY_TOP} stopOpacity={0.87} />
          <Stop offset="0.68" stopColor={SKY_TOP} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width={390} height={184} fill="url(#sky)" />
      <Circle cx={289} cy={73} r={51} fill={SUN} />
      <G fill={PALETTE.warm[0]} opacity={0.85}>
        <Path d="M169 52q5-8 16-6q9-16 26-5q14-3 16 6l13 5Z" />
        <Path d="M315 39q6-6 14-5q7-12 18-5q11-7 18 4q10-2 14 6Z" />
        <Path d="M207 71q5-4 13-4q8-9 16-1q10 0 16 5Z" />
      </G>
      <G fill={FAR}>
        {FAR_BLOCKS.map((block) => (
          <Rect key={block.x} x={block.x} y={145 - block.height} width={16 + (block.x % 3)} height={block.height} rx={1} />
        ))}
      </G>
      <Tower x={130} height={34} fill={MID} />
      <Tower x={155} height={48} fill={MID} />
      <Tower x={199} height={62} width={23} fill={MID} />
      <Tower x={220} height={52} fill={MID} />
      <Tower x={310} height={50} fill={MID} />
      <Tower x={369} height={76} width={27} fill={MID} />
      <G x={81} y={2}>
        <Minaret x={243} />
        <Minaret x={278} />
        <Path d="M243 80H285V140H276V110Q276 97 264 91Q252 97 252 110V140H243Z" fill={MONUMENT} />
        <Path d="M242 84H286" stroke={PALETTE.signal[100]} strokeWidth={2} />
      </G>
      <Tower x={175} height={38} fill={NEAR} />
      <Tower x={239} height={48} fill={NEAR} />
      <Tower x={356} height={40} fill={NEAR} />
      <Tower x={385} height={51} fill={NEAR} />
      <G stroke={PALETTE.signal[300]} fill="none">
        <Path d="M0 142L210 126M159 130V80" strokeWidth={3} />
        <Path d="M92 136L159 82L209 126M107 134L159 89L200 127M121 133L159 95L190 128M135 132L159 101L180 129M147 131L159 109L171 130" />
      </G>
      <G fill={TREE}>
        {TREES.map((x, index) => (
          <Circle key={x} cx={x} cy={144} r={10 + (index % 4) * 3} />
        ))}
      </G>
      <Path d="M0 145H390V184H0Z" fill={GROUND} />
      <Path d="M0 149H390M0 155H390M0 181H390" stroke={PALETTE.warm[0]} strokeWidth={2} />
      <Path d="M0 169H390" stroke={PALETTE.warm[0]} strokeWidth={3} strokeDasharray="36 17" />
      <Rect width={390} height={184} fill="url(#dawn)" />
    </Svg>
  );
}

const ROADS =
  "M-10 205L122 156L180 137L205 119L253 133L330 170L430 185M-30 57L47 96L82 104L167 111L206 120L330 153L430 131M93 -80L85 40Q81 60 104 63L191 74L262 75L314 78L410 89M60 290L80 177L66 142L80 103L87 51M340 -20L322 78Q314 94 331 127L371 240M115 300L164 226L219 115L290 45L320 -30M175 -14L165 108L132 149L120 172L102 265";
const MAIN_ROAD =
  "M-20 256Q51 218 136 212Q190 207 248 177Q288 155 318 156L400 145M20 -10Q37 67 108 64Q175 66 215 27L244 -10";

/** On duty: a street plan, white towards the words on the left, with the captain's ping. */
export function StreetPlan() {
  return (
    <View className="absolute inset-0">
      <Svg width="100%" height="100%" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="veil" x1="0" y1="0" x2="1" y2="0.08">
            <Stop offset="0" stopColor={PALETTE.warm[0]} stopOpacity={1} />
            <Stop offset="0.38" stopColor={PALETTE.warm[0]} stopOpacity={0.85} />
            <Stop offset="0.77" stopColor={PALETTE.warm[0]} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width={400} height={240} fill={PALETTE.warm[100]} />
        <Path
          d="M85 54L332 72L347 164L215 128L163 110L77 104Z M-2 0H90L80 103L0 77Z M105 240L154 191L217 123L400 185V240Z"
          fill={PALETTE.warm[50]}
        />
        <Path
          d="M0 120Q26 104 48 128L38 159L-5 173M229 155L263 168L249 199L212 181ZM122 15L156 23L152 49L111 44ZM350 76L369 44L400 57V80Z"
          fill={COLOR_TOKENS.successSurface}
        />
        <Path
          d="M400 206Q377 203 360 179T329 159Q316 154 304 176T310 214L334 242H400ZM-10 38L26 46Q55 43 46 26L29 0H-10"
          fill={PALETTE.navy[100]}
        />
        <G fill="none" strokeLinejoin="round" strokeLinecap="round">
          <Path d={ROADS} stroke={PALETTE.warm[200]} strokeWidth={9} />
          <Path d={ROADS} stroke={PALETTE.warm[0]} strokeWidth={7} />
          <Path d={MAIN_ROAD} stroke={PALETTE.signal[200]} strokeWidth={8} />
          <Path d={MAIN_ROAD} stroke={PALETTE.signal[50]} strokeWidth={5.5} />
        </G>
        <Rect width={400} height={240} fill="url(#veil)" />
      </Svg>
      <Ping />
    </View>
  );
}

/** The captain's place on the plan, with a slow ring going out from it; the ring stays still for anyone who asked for less motion. */
function Ping() {
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled || reduced) return;
      loop = Animated.loop(
        Animated.timing(pulse, { toValue: 1, duration: 2200, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [pulse]);
  return (
    <View className="absolute left-[73%] top-1/2 -ml-6 -mt-6 h-12 w-12 items-center justify-center" pointerEvents="none">
      <Animated.View
        className="absolute h-24 w-24 rounded-full bg-navy-500/20"
        style={{
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.2] }) }],
        }}
      />
      <View className="absolute h-20 w-20 rounded-full bg-navy-500/10" />
      <View className="h-11 w-11 items-center justify-center rounded-full border-[3px] border-white bg-navy-700 shadow-md">
        <Navigation size={18} color={PALETTE.warm[0]} fill={PALETTE.warm[0]} />
      </View>
    </View>
  );
}
