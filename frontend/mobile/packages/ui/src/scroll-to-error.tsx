// Takes a long form to its first problem after Submit. On the web a failed submit focuses the first
// invalid field, which scrolls to it; a phone screen does not move by itself.
//
// A `Field` showing an error marks itself, and so does anything inside an `ErrorAnchor`. The form
// calls `showFirstError()` when Submit finds a problem, and the ScrollView goes to the topmost mark.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { View, type ScrollView } from "react-native";

/** Room left above the field, so it does not sit hard against the edge. */
const GAP = 24;

type Scroller = ComponentRef<typeof ScrollView>;
type Anchor = ComponentRef<typeof View>;

export interface ErrorScroll {
  /** For a frame that attaches it to its own ScrollView, such as `Sheet`. A screen with its own
   *  ScrollView passes its ref to `useScrollToError` instead. */
  scrollRef: RefObject<Scroller | null>;
  /** Call when Submit finds a problem. Safe to call in the same tick as the state that shows it. */
  showFirstError: () => void;
  register: (anchor: Anchor) => () => void;
}

const ErrorScrollContext = createContext<ErrorScroll | null>(null);

function scrollToTopmost(scroller: Scroller | null, anchors: readonly Anchor[]) {
  const content = scroller?.getInnerViewRef();
  if (!scroller || !content || anchors.length === 0) return;
  let top = Number.POSITIVE_INFINITY;
  let waiting = anchors.length;
  const settle = () => {
    waiting -= 1;
    if (waiting === 0 && Number.isFinite(top)) scroller.scrollTo({ y: Math.max(0, top - GAP), animated: true });
  };
  for (const anchor of anchors) {
    anchor.measureLayout(
      content,
      (_x, y) => {
        top = Math.min(top, y);
        settle();
      },
      settle,
    );
  }
}

/** Pass `existingRef` when the ScrollView already has a ref of its own. */
export function useScrollToError(existingRef?: RefObject<Scroller | null>): ErrorScroll {
  const ownRef = useRef<Scroller>(null);
  const scrollRef = existingRef ?? ownRef;
  const anchors = useRef(new Set<Anchor>());
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (request === 0) return;
    // One frame on, so the errors that appeared with this Submit have been laid out.
    const frame = requestAnimationFrame(() => scrollToTopmost(scrollRef.current, [...anchors.current]));
    return () => cancelAnimationFrame(frame);
  }, [request, scrollRef]);

  return useMemo(
    () => ({
      scrollRef,
      showFirstError: () => setRequest((count) => count + 1),
      register: (anchor: Anchor) => {
        anchors.current.add(anchor);
        return () => {
          anchors.current.delete(anchor);
        };
      },
    }),
    [scrollRef],
  );
}

/** Wrap the contents of the form's ScrollView in this. `null` cuts off an outer form's scope. */
export function ErrorScrollScope({ scroll, children }: { scroll: ErrorScroll | null; children: ReactNode }) {
  return <ErrorScrollContext.Provider value={scroll}>{children}</ErrorScrollContext.Provider>;
}

/** `showFirstError` for a form that sits inside a scope but does not own the ScrollView. */
export function useShowFirstError(): () => void {
  const scroll = useContext(ErrorScrollContext);
  return scroll?.showFirstError ?? noScope;
}

function noScope() {}

/**
 * A ref for the View to scroll to while `active` is true. `scroll` is for a form that owns its
 * ScrollView, and so sits above any `ErrorScrollScope` of its own.
 */
export function useErrorAnchor(active: boolean, scroll?: ErrorScroll): RefObject<Anchor | null> {
  const scoped = useContext(ErrorScrollContext);
  const register = (scroll ?? scoped)?.register;
  const ref = useRef<Anchor>(null);
  useEffect(() => {
    if (!active || !register || !ref.current) return;
    return register(ref.current);
  }, [active, register]);
  return ref;
}

/** Marks an error that is not a `Field`'s: a banner, or a control with no `Field` around it. */
export function ErrorAnchor({
  active = true,
  scroll,
  className,
  children,
}: {
  active?: boolean;
  scroll?: ErrorScroll;
  className?: string;
  children: ReactNode;
}) {
  const ref = useErrorAnchor(active, scroll);
  return (
    <View ref={ref} collapsable={false} className={className}>
      {children}
    </View>
  );
}
