import React, { useRef, useState, useEffect } from 'react';
import { View, StyleSheet, Text, TouchableOpacity, Pressable, useWindowDimensions, Platform } from 'react-native';
import { makeSc, ws, isWideWindow, phoneColumn } from '../utils/responsive';
import { SketchCanvas } from '@sourcetoad/react-native-sketch-canvas';
import Colors from '../utils/Colors';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import PagerView from 'react-native-pager-view';
import { useNavigation, useTheme } from '@react-navigation/native';
import { useTTSPlayer } from '../utils/tts';
import PremiumAccessWall from '../components/PremiumAccessWall';
import usePremiumAccess from '../utils/usePremiumAccess';
import PrimaryButton from '../components/PrimaryButton';
import { buildLetterMask, scoreTracing } from '../utils/tracingCheck';

// Round "3D" button. The raised edge is a second circle behind the face, so
// the border stays an even 2px: a thicker bottom border on a circle leaves
// gaps on iOS, and changing it on press made the bottom edge vanish.
// A Mac running the iPad app reports itself as an iPad ("pad" idiom), even
// when its window is small. Tracing with a mouse/trackpad there swiped the
// pager, so swiping is off on every iPad-class device. Phones keep swiping.
const NO_SWIPE_DEVICE =
  Platform.OS === 'ios' &&
  (Platform.isPad || ['pad', 'mac'].includes(Platform.constants?.interfaceIdiom));

const CIRCLE_DEPTH = 4;
const CircleButton = ({ size, colors, onPress, children }) => (
  <Pressable onPress={onPress} style={{ width: size, height: size + CIRCLE_DEPTH }}>
    {({ pressed }) => (
      <>
        <View style={{ position: 'absolute', left: 0, top: CIRCLE_DEPTH, width: size, height: size, borderRadius: size / 2, backgroundColor: colors.border }} />
        <View
          style={[
            styles.circleFace,
            {
              top: pressed ? CIRCLE_DEPTH / 2 : 0,
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          {children}
        </View>
      </>
    )}
  </Pressable>
);

const TracingScreen = ({ route }) => {
  const { width: winWidth } = useWindowDimensions();
  const sc = makeSc(winWidth);
  const usePager = !NO_SWIPE_DEVICE && !isWideWindow(winWidth);
  const { letters } = route.params;
  const [currentPage, setCurrentPage] = useState(0);
  const pagerRef = useRef(null);
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [letterVisible, setLetterVisible] = useState(true);
  const [canvasKey, setCanvasKey] = useState(0);
  const [canvasSize, setCanvasSize] = useState(null);
  const [checkResult, setCheckResult] = useState(null);
  const [, setStrokeTick] = useState(0);
  const strokesRef = useRef({}); // pageIndex -> array of strokes ({x,y}[])

  const extractAmharicText = (text) =>
    text.match(/[\u1200-\u137F\s]+/g)?.join('').trim() || '';
  const normalizeText = (text) => text.trim().replace(/\s+/g, ' ');

  const { playTTS, replay, prefetchTTS } = useTTSPlayer();
  const [lastKey, setLastKey] = useState(null);
  const { loading, isPremium } = usePremiumAccess();

  const playLetterSound = (letter) => {
    const key = normalizeText(extractAmharicText(letter));
    if (!key) return;
    if (lastKey === key) {
      replay();
    } else {
      playTTS(key);
      setLastKey(key);
    }
  };

  // Prefetch first and remaining letters on mount, then play first
  useEffect(() => {
    if (!(letters && letters.length > 0)) return;
    const first = normalizeText(extractAmharicText(letters[0]));
    let isCancelled = false;
    (async () => {
      try {
        if (first) {
          await prefetchTTS(first);
        }
      } catch {}
      if (!isCancelled) {
        playLetterSound(letters[0]);
      }
      try {
        const rest = Array.from(new Set(
          letters.slice(1)
            .map(l => normalizeText(extractAmharicText(l)))
            .filter(Boolean)
        ));
        await Promise.all(rest.map(t => prefetchTTS(t).catch(() => {})));
      } catch {}
    })();
    return () => { isCancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResetCanvas = () => {
    setCanvasKey(k => k + 1); // remounts every canvas, so drop all recorded strokes
    strokesRef.current = {};
    setCheckResult(null);
    setStrokeTick(t => t + 1);
  };

  const handleStrokeEnd = (pageIndex, strokePath) => {
    const raw = strokePath?.path?.data || strokePath?.data || [];
    const points = raw
      .map((s) => {
        const [x, y] = String(s).split(',').map(Number);
        return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
      })
      .filter(Boolean);
    if (!points.length) return;
    if (!strokesRef.current[pageIndex]) strokesRef.current[pageIndex] = [];
    strokesRef.current[pageIndex].push(points);
    setStrokeTick(t => t + 1);
  };

  // The guide letter has to fit inside the dashed box. A fixed 260pt letter
  // was wider than the box on a phone (box width is the screen minus padding),
  // so wide fidel were clipped and you only saw the middle of them. Fit the
  // size to the measured box instead; the mask below uses the same number so
  // checking a trace stays in step with what is drawn.
  const letterFontSize = canvasSize
    ? Math.max(
        sc(72),
        Math.min(sc(260), Math.floor(Math.min(canvasSize.width * 0.62, canvasSize.height * 0.52)))
      )
    : sc(160);

  const handleCheck = () => {
    if (!canvasSize) return;
    const strokes = strokesRef.current[currentPage] || [];
    if (!strokes.length) return;
    const mask = buildLetterMask(letters[currentPage], canvasSize.width, canvasSize.height, letterFontSize);
    const result = scoreTracing(strokes, mask, sc(18));
    setCheckResult(result || { supported: false });
  };

  const goToPage = (page) => {
    const target = Math.max(0, Math.min(page, letters.length - 1));
    if (target === currentPage) return;
    if (usePager) {
      if (!pagerRef.current) return;
      pagerRef.current.setPage(target);
      setCurrentPage(target);
      return;
    }
    // Single-page mode: the canvas remounts, so start this letter fresh.
    strokesRef.current[target] = [];
    setCurrentPage(target);
    setCheckResult(null);
    if (letters[target]) playLetterSound(letters[target]);
  };

  const handleNextPage = () => goToPage(currentPage + 1);

  const goBack = () => navigation.goBack();

  // Mac/iPad: turn off swipe-back too, so a sideways drag while tracing
  // can't leave the screen. Use the back arrow instead.
  useEffect(() => {
    if (!usePager) navigation.setOptions({ gestureEnabled: false, fullScreenGestureEnabled: false });
  }, [usePager, navigation]);

  const isLastPage = currentPage >= letters.length - 1;
  const progress = letters.length > 0 ? (currentPage + 1) / letters.length : 0;
  const hasStrokes = (strokesRef.current[currentPage] || []).length > 0;

  const renderPage = (letter, index) => (
    <View key={index} style={[styles.pageWrapper, { width: winWidth }]}>
      {/* Dashed canvas card, matching the writing-lesson drawing area */}
      <View
        style={[styles.canvasCard, phoneColumn(winWidth), { borderColor: colors.border, backgroundColor: colors.card }]}
        onLayout={(e) => {
          const { width: lw, height: lh } = e.nativeEvent.layout;
          setCanvasSize((prev) =>
            prev && prev.width === lw && prev.height === lh ? prev : { width: lw, height: lh }
          );
        }}
      >
        {letterVisible && (
          <Text style={[styles.bigLetter, { fontSize: letterFontSize, color: colors.text + '33' }]}>{letter}</Text>
        )}
        <SketchCanvas
          key={`${canvasKey}-${index}`}
          style={{ width: '100%', height: '100%' }}
          strokeColor={colors.text}
          strokeWidth={sc(18)}
          onStrokeEnd={(p) => handleStrokeEnd(index, p)}
        />
      </View>

      {/* Controls row: listen, show/hide guide, clear */}
      <View style={[styles.controlsRow, phoneColumn(winWidth), { gap: sc(18) }]}>
        <CircleButton size={sc(56)} colors={colors} onPress={() => playLetterSound(letter)}>
          <MaterialCommunityIcons name="volume-high" size={sc(28)} color={Colors.primary} />
        </CircleButton>
        <CircleButton size={sc(56)} colors={colors} onPress={() => setLetterVisible(v => !v)}>
          <MaterialCommunityIcons name={letterVisible ? 'eye-off' : 'eye'} size={sc(28)} color={colors.text} />
        </CircleButton>
        <CircleButton size={sc(56)} colors={colors} onPress={handleResetCanvas}>
          <MaterialCommunityIcons name="restart" size={sc(28)} color={Colors.red} />
        </CircleButton>
      </View>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView edges={["top", "left", "right"]} style={[styles.container, styles.loadingContainer, { backgroundColor: colors.background }]}>
        <Text style={[styles.loadingText, { color: colors.text }]}>Loading...</Text>
      </SafeAreaView>
    );
  }

  // BETA: premium wall temporarily disabled for beta testing
  // if (!isPremium) {
  //   return (
  //     <PremiumAccessWall
  //       title="Tracing Is Premium"
  //       message="Tracing lessons are available only with an active Kubaya Premium subscription."
  //     />
  //   );
  // }

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top row: back arrow + progress bar (same pattern as LessonScreen) */}
      <View style={styles.topBarWrapper}>
        <View style={[styles.topBarRow, phoneColumn(winWidth, 351)]}>
          <TouchableOpacity onPress={goBack} style={styles.iconContainer}>
            <Ionicons name="arrow-back" size={ws(28)} color={colors.text} />
          </TouchableOpacity>
          <View style={[styles.progressTrack, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={{ height: '100%', width: `${progress * 100}%`, backgroundColor: Colors.primary, borderRadius: ws(20) }} />
          </View>
        </View>
      </View>

      {/* Lesson type badge + counter */}
      <View style={[styles.typeBadgeRow, phoneColumn(winWidth)]}>
        <View style={[styles.typeBadge, { borderColor: Colors.primary + '60', backgroundColor: Colors.primary + '18' }]}>
          <MaterialCommunityIcons name="pencil-outline" size={ws(16)} color={Colors.primary} />
          <Text style={[styles.typeBadgeText, { color: Colors.primary }]}>Tracing</Text>
        </View>
        <View style={styles.counterRow}>
          <TouchableOpacity
            onPress={() => goToPage(currentPage - 1)}
            disabled={currentPage === 0}
            accessibilityLabel="Previous letter"
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={ws(22)} color={colors.text + (currentPage === 0 ? '33' : '99')} />
          </TouchableOpacity>
          <Text style={[styles.counterText, { color: colors.text + '99' }]}>{currentPage + 1} / {letters.length}</Text>
          <TouchableOpacity
            onPress={() => goToPage(currentPage + 1)}
            disabled={isLastPage}
            accessibilityLabel="Next letter"
            hitSlop={8}
          >
            <Ionicons name="chevron-forward" size={ws(22)} color={colors.text + (isLastPage ? '33' : '99')} />
          </TouchableOpacity>
        </View>
      </View>

      {usePager ? (
        <PagerView
          ref={pagerRef}
          style={{ flex: 1 }}
          initialPage={0}
          onPageSelected={(e) => {
            const pos = e.nativeEvent.position;
            setCurrentPage(pos);
            setCheckResult(null);
            const letter = letters[pos];
            if (letter) playLetterSound(letter);
          }}
        >
          {letters.map((letter, index) => renderPage(letter, index))}
        </PagerView>
      ) : (
        // Mac/iPad: no pager at all, so nothing can swipe while tracing.
        // Only the current letter is shown; arrows / NEXT change letters.
        <View style={{ flex: 1 }}>{renderPage(letters[currentPage], currentPage)}</View>
      )}

      {/* Bottom action button: CHECK first, then NEXT/DONE — same flow as lessons.
          The feedback card floats above the button so the canvas never reflows. */}
      <View style={[styles.bottomButtonWrapper, phoneColumn(winWidth)]}>
        {checkResult && (
          <View style={styles.feedbackOverlay} pointerEvents="box-none">
            <View
              pointerEvents="auto"
              style={[
                styles.feedbackCard,
                {
                  backgroundColor: colors.card,
                  borderColor:
                    checkResult.supported === false
                      ? Colors.yellow
                      : checkResult.passed
                        ? Colors.green
                        : Colors.red,
                },
              ]}
            >
              <Text style={[styles.feedbackTitle, { color: colors.text, fontSize: sc(16) }]}>
                {checkResult.supported === false
                  ? "Couldn't check this letter on this device"
                  : checkResult.passed
                    ? '🎉 Nice tracing!'
                    : '✏️ Almost there!'}
              </Text>
              {checkResult.supported !== false && (
                <Text style={[styles.feedbackDetail, { color: colors.text + 'B3', fontSize: sc(13) }]}>
                  {Math.round(checkResult.accuracy * 100)}% inside the lines · {Math.round(checkResult.coverage * 100)}% of the letter traced
                  {!checkResult.passed ? ' — tap ↺ to try again' : ''}
                </Text>
              )}
            </View>
          </View>
        )}
        {!checkResult ? (
          <PrimaryButton
            message="CHECK"
            bgc={hasStrokes ? Colors.primary : Colors.grey}
            borderc={hasStrokes ? Colors.primaryshadow : Colors.greyshadow}
            txtc={hasStrokes ? Colors.pureWhite : Colors.darkgrey}
            disabled={!hasStrokes}
            onprs={handleCheck}
          />
        ) : (
          <PrimaryButton
            message={isLastPage ? 'DONE' : 'NEXT'}
            bgc={Colors.green}
            borderc={Colors.greenshadow}
            txtc={Colors.pureWhite}
            onprs={isLastPage ? goBack : handleNextPage}
          />
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: ws(16), fontFamily: 'Quicksand' },
  topBarWrapper: {
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: ws(15),
  },
  topBarRow: {
    width: '90%',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: ws(10),
  },
  iconContainer: {
    width: ws(40),
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: ws(30),
    flex: 1,
    borderRadius: ws(20),
    borderWidth: 2,
    overflow: 'hidden',
  },
  typeBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ws(20),
    marginTop: ws(16),
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ws(6),
    paddingHorizontal: ws(14),
    paddingVertical: ws(6),
    borderRadius: ws(20),
    borderWidth: 1,
  },
  typeBadgeText: {
    fontFamily: 'Quicksand-Bold',
    fontSize: ws(13),
  },
  counterText: {
    fontFamily: 'Quicksand-Bold',
    fontSize: ws(15),
  },
  pageWrapper: {
    flex: 1,
    paddingHorizontal: ws(16),
    paddingTop: ws(14),
  },
  canvasCard: {
    flex: 1,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: ws(20),
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  bigLetter: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: ws(14),
  },
  circleFace: {
    position: 'absolute',
    left: 0,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ws(8),
  },
  bottomButtonWrapper: {
    paddingBottom: ws(16),
  },
  feedbackOverlay: {
    position: 'absolute',
    bottom: '100%',
    left: 0,
    right: 0,
    marginBottom: ws(4),
  },
  feedbackCard: {
    marginHorizontal: ws(20),
    borderRadius: ws(14),
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: ws(12),
    alignItems: 'center',
  },
  feedbackTitle: {
    fontFamily: 'Quicksand-Bold',
  },
  feedbackDetail: {
    fontFamily: 'Quicksand',
    marginTop: ws(4),
    textAlign: 'center',
  },
});

export default TracingScreen;
