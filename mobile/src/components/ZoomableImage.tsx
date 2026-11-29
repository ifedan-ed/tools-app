// A picture that zooms with the fingers, for the full-screen viewer
// (ImageViewer, for a figure): pinch between 1x and 4x (8x on the stage "+"
// opens), drag it about when zoomed, double-tap for 2.5x where tapped and
// again for 1x; in the browser build a mouse wheel zooms about the pointer.
// A single tap at 1x is the viewer's own tap (it closes). JavaScript only
// (PanResponder and Animated, no native module), so it ships in an
// over-the-air update and is the same on iPhone, Android and the browser
// build; the arithmetic is lib/zoom.ts.
import { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Platform, StyleSheet, View, type GestureResponderEvent, type ViewStyle } from "react-native";
import { Image } from "expo-image";

import { DOUBLE_TAP_MS, MAX_SCALE, TAP_SLOP, doubleTap, drag, fitIn, pinch, settle, wheel, type Point, type Size, type View2 } from "@/lib/zoom";

// A double tap in the browser build would otherwise select the page (userSelect is a web-only View style).
const NO_SELECT = (Platform.OS === "web" ? { userSelect: "none" } : {}) as ViewStyle;
// The settling animations run on the UI thread on a phone, so a busy JS
// thread (a long answer streaming in) cannot make them stutter; the browser
// build has no native driver and would only warn.
const NATIVE = Platform.OS !== "web";

/** The gesture's state and handlers, made once per picture. */
function makeZoomer(setZoomed: (zoomed: boolean) => void, max: number) {
  const z = {
    size: { width: 0, height: 0 } as Size,
    view: { scale: 1, x: 0, y: 0 } as View2,
    anim: { scale: new Animated.Value(1), x: new Animated.Value(0), y: new Animated.Value(0) },
    onTap: () => {},
    pan: null as unknown as ReturnType<typeof PanResponder.create>,
    setTap(fn: () => void) { z.onTap = fn; },
    natural: null as Size | null,
    layout(width: number, height: number) { z.size = { width, height, fit: z.natural ? fitIn({ width, height }, z.natural) : undefined }; },
    /** The picture's own size, once loaded, so a drag stops at its edges rather than the box's (lib/zoom.ts clampOffset). */
    loaded(width: number, height: number) { z.natural = { width, height }; z.layout(z.size.width, z.size.height); },
    wheel: (_at: Point, _deltaY: number) => {},
  };
  const show = (v: View2, animated = false) => {
    z.view = v;
    setZoomed(v.scale > 1);
    if (!animated) {
      z.anim.scale.setValue(v.scale); z.anim.x.setValue(v.x); z.anim.y.setValue(v.y);
      return;
    }
    Animated.parallel([
      Animated.timing(z.anim.scale, { toValue: v.scale, duration: 180, useNativeDriver: NATIVE }),
      Animated.timing(z.anim.x, { toValue: v.x, duration: 180, useNativeDriver: NATIVE }),
      Animated.timing(z.anim.y, { toValue: v.y, duration: 180, useNativeDriver: NATIVE }),
    ]).start();
  };
  // Points relative to the picture's centre.
  const rel = (t: { pageX: number; pageY: number }, origin: Point): Point => ({ x: t.pageX - origin.x, y: t.pageY - origin.y });
  let origin: Point = { x: 0, y: 0 };
  let start: View2 = z.view;
  let fingers: [Point, Point] | null = null;
  let pinched = false;
  let lastTap = 0;
  let single: ReturnType<typeof setTimeout> | null = null;
  let panFrom = { dx: 0, dy: 0 };
  const touches = (e: GestureResponderEvent) => e.nativeEvent.touches || [];
  z.pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const n = e.nativeEvent;
      // The picture's centre on screen, from where the touch fell on it.
      origin = { x: n.pageX - n.locationX + z.size.width / 2, y: n.pageY - n.locationY + z.size.height / 2 };
      start = z.view;
      fingers = null;
      pinched = false;
      panFrom = { dx: 0, dy: 0 };
    },
    onPanResponderMove: (e, g) => {
      const t = touches(e);
      if (t.length >= 2) {
        const now: [Point, Point] = [rel(t[0], origin), rel(t[1], origin)];
        if (!fingers) { fingers = now; start = z.view; }
        pinched = true;
        show(pinch(start, fingers[0], fingers[1], now[0], now[1], z.size, max));
        return;
      }
      if (fingers) {
        // A finger lifted mid-pinch: the other one drags on from here.
        fingers = null;
        start = z.view;
        panFrom = { dx: g.dx, dy: g.dy };
      }
      show(drag(start, g.dx - panFrom.dx, g.dy - panFrom.dy, z.size));
    },
    onPanResponderRelease: (e, g) => {
      const settled = settle(z.view);
      if (settled !== z.view) show(settled, true);
      if (pinched || Math.abs(g.dx) > TAP_SLOP || Math.abs(g.dy) > TAP_SLOP) return;
      const now = Date.now();
      if (now - lastTap < DOUBLE_TAP_MS) {
        lastTap = 0;
        if (single) { clearTimeout(single); single = null; }
        const n = e.nativeEvent;
        show(doubleTap(z.view, { x: n.pageX - origin.x, y: n.pageY - origin.y }, z.size), true);
        return;
      }
      lastTap = now;
      single = setTimeout(() => {
        single = null;
        if (z.view.scale <= 1) z.onTap();
      }, DOUBLE_TAP_MS);
    },
  });
  /** A wheel turned over the picture (browser build), at `at`, relative to the picture's centre. */
  z.wheel = (at: Point, deltaY: number) => show(wheel(z.view, at, deltaY, z.size, max));
  return z;
}

export function ZoomableImage({ uri, headers, label, onTap, max = MAX_SCALE, testID = "zoomable-image" }: {
  uri: string;
  /** The server's own picture needs this phone's session (a generated image). */
  headers?: Record<string, string>;
  label?: string;
  /** A single tap at 1x; none on the stage, where a stray tap must not close it. */
  onTap?: () => void;
  /** How far it zooms (MAX_SCALE; STAGE_MAX_SCALE on the stage). */
  max?: number;
  testID?: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  const [z] = useState(() => makeZoomer(setZoomed, max));
  useEffect(() => { z.setTap(onTap || (() => {})); });

  // The browser build's wheel: on the element itself, not through React,
  // because only a listener that is not passive may stop the page scrolling
  // behind the viewer while the picture zooms.
  const box = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = box.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // A line-mode wheel (Firefox) reports lines, not pixels.
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      z.wheel({ x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) }, dy);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [z]);

  return (
    <View
      ref={box}
      style={[StyleSheet.absoluteFill, NO_SELECT]}
      onLayout={(e) => z.layout(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
      {...z.pan.panHandlers}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      accessibilityHint="Pinch or double-tap to zoom"
      testID={testID}
      // Whether it is zoomed in (said by a screen reader; read by the browser tests).
      aria-valuetext={zoomed ? "Zoomed in" : "Fit to screen"}
    >
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ translateX: z.anim.x }, { translateY: z.anim.y }, { scale: z.anim.scale }] }]}>
        <Image source={{ uri, headers }} style={{ width: "100%", height: "100%" }} contentFit="contain"
          onLoad={(e) => z.loaded(e.source.width, e.source.height)} />
      </Animated.View>
    </View>
  );
}
