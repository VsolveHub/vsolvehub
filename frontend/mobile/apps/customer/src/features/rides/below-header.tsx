// Keeps a Rides page below its header on every iPhone. On iOS 26 the native header is glass and the
// page is laid out under it; the navigation library is meant to inset the content, but where the
// native side in use does not (seen in Expo Go: the summary's icon and the trip map sat behind the
// header), the page started at the top of the screen. This measures where the page really starts
// and pads it by whatever the header still covers, so it is right whichever native version runs.
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Platform, View } from "react-native";

/** How much of the page the header covers: its height less where the page starts. Never below 0. */
export function headerOverlap(headerHeight: number, pageTop: number): number {
  return Math.max(0, Math.round(headerHeight - pageTop));
}

export function BelowHeader({ children }: { children: ReactNode }) {
  const headerHeight = useHeaderHeight();
  const page = useRef<ComponentRef<typeof View>>(null);
  // Where the page starts on the screen. Its padding never moves its own top, so one measure holds.
  const [pageTop, setPageTop] = useState<number | null>(null);
  const measure = () => {
    if (Platform.OS !== "ios") return;
    page.current?.measureInWindow((_x: number, y: number) => setPageTop(y));
  };
  const overlap = Platform.OS === "ios" && headerHeight > 0 && pageTop !== null ? headerOverlap(headerHeight, pageTop) : 0;
  return (
    <View ref={page} onLayout={measure} style={{ flex: 1, paddingTop: overlap }}>
      {children}
    </View>
  );
}
