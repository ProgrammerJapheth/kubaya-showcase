import { Dimensions, Platform } from 'react-native';

// Kubaya's sizes are designed against a 390x844 phone.
const BASE_WIDTH = 390;
const BASE_HEIGHT = 844;

// Windows wider than this are treated as tablet/laptop windows (iPad, or a
// Mac running the iPad app). Every phone is narrower, so phones always take
// the phone path below and look exactly as before.
export const WIDE_BREAKPOINT = 600;

export const isWideWindow = (width) => width > WIDE_BREAKPOINT;

// Size multiplier for a window.
// - Phones: shrink on narrow phones, never grow (unchanged behaviour).
// - Wide windows: grow with the window, limited by height so a short, wide
//   laptop window doesn't blow content up past the screen, and capped at 2x.
export function getScale(width, height = Dimensions.get('window').height) {
  if (!width) return 1;
  if (!isWideWindow(width)) return Math.min(1, width / BASE_WIDTH);
  return Math.min(2, Math.max(1, Math.min(width / BASE_WIDTH, height / BASE_HEIGHT)));
}

// Returns the `sc(n)` helper screens use to size things: sc(24) is 24 on a
// standard phone and scales with the window everywhere else.
export function makeSc(width, height) {
  const factor = wideAwareScale(width, height);
  return (n) => Math.round(n * factor);
}

// For sizes that were fixed (not shrunk on small phones): exactly n on every
// phone, scaled up only on wide windows.
export function makeWideSc(width, height) {
  const factor = isWideWindow(width) ? wideAwareScale(width, height) : 1;
  return (n) => Math.round(n * factor);
}

// App-wide size factor, fixed at startup. The app is portrait-locked, so on
// iPad and Mac it runs in a fixed iPad-shaped window; the factor is computed
// once from that window. On every phone it is exactly 1.
const startupWindow = Dimensions.get('window');
export const WIDE_FACTOR = isWideWindow(startupWindow.width)
  ? getScale(startupWindow.width, startupWindow.height)
  : 1;

// ws(n): a fixed design size (font, spacing, icon, radius) scaled for
// iPad/Mac windows. Returns n untouched on phones, so phone layouts are
// byte-for-byte what they were.
export function ws(n) {
  return WIDE_FACTOR === 1 ? n : Math.round(n * WIDE_FACTOR);
}

// A phone-shaped, centred content column for wide windows.
//
// Every size in the app is a 390pt-phone size run through ws()/sc(), which
// grows it by the window factor (about 1.4x in an iPad-shaped window). The
// window itself, though, is about 2.1x a phone's width. Anything laid out
// full-width therefore gets far more room than its contents grew into: a
// list row puts the name and the value at opposite edges with a lake between
// them, and flex:1 cells turn into wide, short boxes.
//
// A faithful scaled-up phone is exactly BASE_WIDTH * factor wide, so that is
// the default cap - the layout keeps its phone proportions and sits centred.
// Pass a larger `max` (in phone design points) for content that genuinely
// wants more room. Phones return null, so their layout is untouched.
// Call it with the live width on a screen that already tracks it (one sized
// with makeSc(width)); call it with no arguments on a screen sized only with
// ws(), which is itself fixed at the startup window, so the two agree.
export function phoneColumn(width, max = BASE_WIDTH) {
  const wide = width == null ? WIDE_FACTOR !== 1 : isWideWindow(width);
  return wide ? { width: '100%', maxWidth: ws(max), alignSelf: 'center' } : null;
}

// Widest the app's content gets on iPad/Mac, in phone design points (scaled
// by ws()). An iPad-shaped or ordinary Mac window is narrower than this, so
// content there fills the window edge to edge; only a very wide window (a
// maximised landscape Mac window) gets side margins, so rows don't spread
// across the whole screen.
const WIDE_CONTENT_MAX = 700;

// The content column for most screens on iPad/Mac: fills the window's width
// (up to WIDE_CONTENT_MAX), centred. Use phoneColumn() instead where a
// phone-shaped layout matters (square canvases, fixed grids). Phones return
// null, so their layout is untouched.
export function contentColumn(width) {
  const wide = width == null ? WIDE_FACTOR !== 1 : isWideWindow(width);
  return wide ? { width: '100%', maxWidth: ws(WIDE_CONTENT_MAX), alignSelf: 'center' } : null;
}

// iPad, or a Mac running the iPad app (it reports the iPad idiom even in a
// small window).
export const IS_TABLET_OR_MAC =
  Platform.OS === 'ios' &&
  (Platform.isPad || ['pad', 'mac'].includes(Platform.constants?.interfaceIdiom));

// Bottom tab bar height. Phones: 120pt, which includes the home-indicator
// area. iPad/Mac have little or none, so 120pt (170pt once scaled) was far
// too tall there; they get a compact bar.
export const TAB_BAR_HEIGHT = IS_TABLET_OR_MAC || WIDE_FACTOR > 1 ? ws(78) : ws(120);

// On wide windows, sc() uses the same startup factor as ws() so text and the
// containers sized with ws() always scale together (even if a Mac window is
// resized, nothing grows out of its box). Phones keep the live width-based value.
function wideAwareScale(width, height) {
  if (isWideWindow(width) && WIDE_FACTOR !== 1) return WIDE_FACTOR;
  return getScale(width, height);
}
