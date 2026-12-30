// D1's road at sunset, drawn as the V3 preview draws it, in the theme's colours.
import { PALETTE, Text } from "@vsolve/mobile-ui";
import { View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

const TREES = [
  [379, 121, 1],
  [392, 120, 1.5],
  [407, 106, 1.9],
  [360, 132, 0.75],
  [249, 133, 0.6],
  [232, 134, 0.85],
] as const;

export function Hero({ caption, title }: { caption: string; title: string }) {
  return (
    <View className="-mx-4 -mt-4 h-[170px] overflow-hidden bg-navy-700 p-5">
      <View className="absolute inset-0" pointerEvents="none">
        <Svg width="100%" height="100%" viewBox="0 0 420 208" preserveAspectRatio="xMaxYMid slice">
          <Defs>
            <LinearGradient id="sky" x1="0" y1="0" x2="1" y2="0.6">
              <Stop offset="0" stopColor={PALETTE.navy[900]} />
              <Stop offset="0.6" stopColor={PALETTE.navy[700]} />
              <Stop offset="1" stopColor={PALETTE.navy[300]} />
            </LinearGradient>
            <LinearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={PALETTE.signal[200]} />
              <Stop offset="1" stopColor={PALETTE.signal[500]} />
            </LinearGradient>
          </Defs>
          <Rect width="420" height="208" fill="url(#sky)" />
          <Circle cx="342" cy="78" r="42" fill="url(#sun)" />
          <Path d="M100 150L242 73Q250 68 255 74L280 86L304 76L349 101L420 52V208H0" fill={PALETTE.navy[400]} />
          <Path d="M0 102L100 126L218 98L259 112L325 84L382 106L420 87V208H0" fill={PALETTE.navy[600]} />
          <Path d="M0 110Q134 121 253 128T420 76V208H0" fill={PALETTE.navy[800]} />
          <Path d="M164 187Q160 147 279 133T319 113Q393 124 307 139T272 184" fill={PALETTE.warm[200]} />
          <Path d="M208 182Q182 151 294 135T323 114" stroke={PALETTE.signal[500]} strokeWidth="2" strokeDasharray="10 7" fill="none" />
          <Path d="M420 83Q395 130 317 145L246 181H420M0 130L185 147L0 184" fill={PALETTE.navy[900]} />
          {TREES.map(([x, y, scale]) => (
            <Path
              key={x}
              transform={`translate(${x} ${y}) scale(${scale})`}
              d="M0 0V-6H-9L-4-16H-7L-3-24H-5L0-38L5-24H3L7-16H4L9-6H1V0"
              fill={PALETTE.navy[900]}
            />
          ))}
          <Path d="M278 43q6-2 10 3q1-5 8-7M264 35q4-1 7 2q1-4 6-5" stroke={PALETTE.warm[50]} fill="none" strokeLinecap="round" />
        </Svg>
      </View>
      <Text className="text-xs font-extrabold tracking-widest text-navy-100">{caption}</Text>
      <Text accessibilityRole="header" className="mt-1.5 max-w-[70%] text-2xl font-extrabold leading-8 tracking-[-1.1px] text-white">
        {title}
      </Text>
    </View>
  );
}
