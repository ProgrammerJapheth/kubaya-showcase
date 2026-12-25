import { StyleSheet, View, Text, ActivityIndicator, useWindowDimensions, Platform, Animated, Easing, TouchableOpacity, Pressable, Modal } from 'react-native';
import { makeSc, ws, WIDE_FACTOR } from '../utils/responsive';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import ReAnimated, { useDerivedValue, useSharedValue, useAnimatedProps, useFrameCallback } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { WavePath } from 'react-native-waves/lib/worklets';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient as ExpoLinearGradient } from 'expo-linear-gradient';
import { Asset } from 'expo-asset';
import { FlashList } from '@shopify/flash-list';
import Colors from '../utils/Colors';
import { formatCompactNumber } from '../utils/formatNumber';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Ionicons from '@expo/vector-icons/Ionicons';
import { auth, db } from '../firebaseConfig';
import { doc, onSnapshot, getDoc } from 'firebase/firestore';
import { getLessons } from '../utils/lessonsCache';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import {
  Canvas,
  Group,
  Image as SkiaImage,
  LinearGradient,
  Rect,
  RoundedRect,
  Text as SkiaText,
  useClock,
  useFont,
  useImage,
  vec,
} from '@shopify/react-native-skia';

const CUPS_ASSET_CACHE = {
  loaded: false,
  promise: null,
};

const CUPS_ANIMATION_EPOCH = Date.now();

const SEAGULLS_IMAGE = require('../assets/fish/Seagulls.webp');

const ANIMALS_BY_TIER = {
  tier1: [
    { name: 'Burbot', image: require('../assets/fish/Burbot.webp'), top: 5, left: 70 },
    { name: 'Loch', image: require('../assets/fish/Loch.webp'), top: 50, left: 10 },
    { name: 'Swordfish', image: require('../assets/fish/Swordfish.webp'), top: 60, left: 65 },
    { name: 'Cod', image: require('../assets/fish/Cod.webp'), top: 40, left: 80 },
    { name: 'Goldfish', image: require('../assets/fish/Goldfish.webp'), top: 30, left: 40 },
    { name: 'Sardine', image: require('../assets/fish/Sardine.webp'), top: 3, left: 15 },
  ],
  tier2: [
    { name: 'Clownfish', image: require('../assets/fish/Clownfish.webp'), top: 25, left: 35 },
    { name: 'Shrimp', image: require('../assets/fish/Shrimp.webp'), top: 40, left: 50 },
    { name: 'Bluefish', image: require('../assets/fish/Bluefish.webp'), top: 55, left: 15 },
    { name: 'Catfish', image: require('../assets/fish/Catfish.webp'), top: 30, left: 60 },
    { name: 'Northern Pike', image: require('../assets/fish/Northern Pike.webp'), top: 50, left: 70 },
  ],
  tier3: [
    { name: 'Starfish', image: require('../assets/fish/Starfish.webp'), top: 10, left: 30 },
    { name: 'Crab', image: require('../assets/fish/Crab.webp'), top: 25, left: 45 },
    { name: 'Dolphin', image: require('../assets/fish/Dolphin.webp'), top: 40, left: 25 },
    { name: 'Eel', image: require('../assets/fish/Eel.webp'), top: 50, left: 40 },
    { name: 'Lake Sturgeon', image: require('../assets/fish/Lake Sturgeon.webp'), top: 65, left: 50 },
    { name: 'Redtail Catfish', image: require('../assets/fish/Redtail Catfish.webp'), top: 55, left: 70 },
    { name: 'Turtle', image: require('../assets/fish/Turtle.webp'), top: 70, left: 35 },
  ],
  tier4: [
    { name: 'Blue Whale', image: require('../assets/fish/Blue Whale.webp'), top: 10, left: 10 },
    { name: 'Shark', image: require('../assets/fish/Shark.webp'), top: 15, left: 45 },
    { name: 'Squid', image: require('../assets/fish/Squid.webp'), top: 60, left: 25 },
    { name: 'Gray Whale', image: require('../assets/fish/Gray Whale.webp'), top: 60, left: 70 },
    { name: 'Narwhal', image: require('../assets/fish/Narwhal.webp'), top: 50, left: 50 },
    { name: 'Oranda', image: require('../assets/fish/Oranda.webp'), top: 5, left: 80 },
  ],
  tier5: [
    { name: 'Anglerfish', image: require('../assets/fish/Anglerfish.webp'), top: 15, left: 25 },
    { name: 'Angelshark', image: require('../assets/fish/Angelshark.webp'), top: 40, left: 70 },
    { name: 'Firefish', image: require('../assets/fish/Firefish.webp'), top: 30, left: 50 },
    { name: 'Mandarinfish', image: require('../assets/fish/Mandarinfish.webp'), top: 55, left: 35 },
    { name: 'Orca Whale', image: require('../assets/fish/Orca Whale.webp'), top: 65, left: 10 },
  ],
};

const ANIMAL_IMAGES = Object.values(ANIMALS_BY_TIER).flat().map((animal) => animal.image);
const PRELOAD_IMAGES = [...ANIMAL_IMAGES, SEAGULLS_IMAGE];
const COUNT_KEYS = Object.values(ANIMALS_BY_TIER)
  .flat()
  .map((animal) => animal.name.replace(/\s+/g, '') + 'Count');

const getAnimationElapsed = () => Date.now() - CUPS_ANIMATION_EPOCH;

const getLoopPhase = (durationMs) => {
  if (!durationMs) return 0;
  return (getAnimationElapsed() % durationMs) / durationMs;
};

// Hoisted, memoized subcomponents so they don't remount every render

// Animated wave along the bottom of the header. The react-native-waves
// component this replaces sized itself from the window size at launch and
// drew a full-window-tall SVG, so on other window shapes (iPad, Mac) its fill
// spilled down over the tier boxes. This draws the same wave shape and motion
// inside a fixed band that ends exactly at the bottom of the header, which is
// the top edge of tier 1. It's filled with tier 1's top colour so the wave and
// the tier read as one body of water whose surface is the wave.
const TIER1_TOP_COLOR = '#74b8ff';
const WAVE_BAND_HEIGHT = ws(48);
const WAVE_CREST_Y = ws(3);
const WAVE_DELTA = ws(28);
const AnimatedPath = ReAnimated.createAnimatedComponent(Path);

const OceanWave = React.memo(function OceanWave({ speed, width }) {
  const tick = useSharedValue(0);
  useFrameCallback(() => {
    tick.value = tick.value > 800 ? 0 : tick.value + 0.1;
  });
  const animatedProps = useAnimatedProps(() => ({
    d: WavePath(2, speed, WAVE_DELTA)
      .getPoints(tick.value * Math.PI, width, WAVE_CREST_Y)
      .build(width, WAVE_BAND_HEIGHT),
  }));
  return (
    <Svg width={width} height={WAVE_BAND_HEIGHT}>
      <AnimatedPath animatedProps={animatedProps} fill={TIER1_TOP_COLOR} />
    </Svg>
  );
});

const StaticWave = React.memo(function StaticWave({ speed, enabled, width }) {
  if (!enabled || !width) return null;

  return (
    // Zero-height anchor at the header's bottom edge; the band hangs above it.
    <View style={{ width: '100%', height: 0 }} pointerEvents="none">
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: WAVE_BAND_HEIGHT, overflow: 'hidden' }}>
        <OceanWave speed={speed} width={width} />
      </View>
    </View>
  );
});

const SunRadiance = React.memo(function SunRadiance({ enabled }) {
  const pulse = useRef(new Animated.Value(getLoopPhase(4000))).current;

  useEffect(() => {
    if (!enabled) {
      pulse.stopAnimation();
      pulse.setValue(0.35);
      return undefined;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 2000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 2000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    loop.start();
    return () => loop.stop();
  }, [enabled, pulse]);

  const glowScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1.25],
  });

  const glowOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.25, 0.5],
  });

  const ringScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.8, 1.35],
  });

  const ringOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.2, 0.04],
  });

  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.sunRing,
          {
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.sunGlow,
          {
            opacity: glowOpacity,
            transform: [{ scale: glowScale }],
          },
        ]}
      />
      <View style={styles.sunCore} pointerEvents="none" />
    </>
  );
});

const SeagullsLoop = React.memo(function SeagullsLoop({ enabled }) {
  const { width } = useWindowDimensions();
  const imageWidth = ws(220); // matches styles.seagulls width
  const position = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!enabled) {
      position.stopAnimation();
      return;
    }

    const duration = 14000;
    const phase = getLoopPhase(duration);
    const initialDuration = Math.max(1, Math.round((1 - phase) * duration));
    position.setValue(phase);

    const run = Animated.sequence([
      Animated.timing(position, {
        toValue: 1,
        duration: initialDuration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.loop(
        Animated.timing(position, {
          toValue: 1,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        -1
      ),
    ]);

    run.start();

    return () => {
      run.stop();
    };
  }, [enabled, position]);

  if (!enabled) return null;

  const translateX = position.interpolate({
    inputRange: [0, 1],
    outputRange: [width + imageWidth, -imageWidth],
  });

  return (
    <Animated.Image
      source={SEAGULLS_IMAGE}
      style={[styles.seagulls, { transform: [{ translateX }] }]}
      resizeMode="contain"
      pointerEvents="none"
      fadeDuration={0}
    />
  );
});

const Header = React.memo(function Header({ cupsEarned, tier, creatures, waveSpeed, waveEnabled, seagullsEnabled, title, onBack, windowWidth }) {
  // Scale text down on narrow screens so a stat with many digits (a long-time
  // player can rack up thousands of creatures) never gets clipped.
  const sc = makeSc(windowWidth);
  return (
    <>
      {onBack && (
        <TouchableOpacity onPress={onBack} style={styles.oceanBackButton}>
          <Ionicons name="arrow-back" size={ws(24)} color={Colors.black} />
        </TouchableOpacity>
      )}
      <View style={styles.headerTop}>
        <Text style={[styles.headerTitle, { fontSize: sc(24) }]}>{title}</Text>
        <Text style={[styles.headerSubtitle, { fontSize: sc(18) }]}>As you earn cups, it will deepen and become livelier</Text>
        <View style={styles.statsStrip}>
          <Text style={[styles.statsItem, { fontSize: sc(18) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            Tier {tier}
          </Text>
          <Text style={[styles.statsItem, { fontSize: sc(18) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {formatCompactNumber(cupsEarned)} Cups Earned
          </Text>
          <Text style={[styles.statsItem, { fontSize: sc(18) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {formatCompactNumber(creatures)} Creatures
          </Text>
        </View>
      </View>
      <View style={styles.skySeagullZone}>
        <SunRadiance enabled={seagullsEnabled} />
        <SeagullsLoop enabled={seagullsEnabled} />
      </View>
      <StaticWave speed={waveSpeed} enabled={waveEnabled} width={windowWidth} />
    </>
  );
});

const getSwimX = (fish, elapsedMs, fishSize) => {
  const laneWidth = fish.canvasWidth + fishSize + 30;
  const travel = (elapsedMs * fish.swimSpeed + fish.startOffset) % laneWidth;
  const moved = fish.baseX - travel;
  return moved < -fishSize ? moved + laneWidth : moved;
};

const FishSprite = function FishSprite({
  fish,
  image,
  fishSize,
  selected,
  font,
  count,
  clock,
  clockOffsetMs,
  textColor = "rgba(0,0,0,0.6)",
}) {
  // Destructure only primitive values so Reanimated worklet closures never
  // capture the fish object, which may contain non-serializable native handles.
  const { canvasWidth, swimSpeed, startOffset, baseX, y: baseY, speed, phase, amplitude } = fish;

  const swimX = useDerivedValue(() => {
    'worklet';
    const elapsed = clock.value + clockOffsetMs;
    const laneWidth = canvasWidth + fishSize + 30;
    const travel = (elapsed * swimSpeed + startOffset) % laneWidth;
    const moved = baseX - travel;
    return moved < -fishSize ? moved + laneWidth : moved;
  }, [clock, canvasWidth, swimSpeed, startOffset, baseX, fishSize, clockOffsetMs]);

  const floatY = useDerivedValue(() => {
    'worklet';
    const elapsed = clock.value + clockOffsetMs;
    return baseY + Math.sin(elapsed * speed + phase) * amplitude;
  }, [clock, baseY, speed, phase, amplitude, clockOffsetMs]);

  const countText = `x${count}`;
  const badgeWidth = Math.max(24, countText.length * 7 + 8);
  const badgeX = useDerivedValue(() => {
    'worklet';
    return swimX.value + 60 - badgeWidth;
  }, [swimX, badgeWidth]);
  const badgeY = useDerivedValue(() => {
    'worklet';
    return floatY.value + 40;
  }, [floatY]);
  const estimatedTextWidth = countText.length * 6.2;
  const textX = useDerivedValue(() => {
    'worklet';
    return badgeX.value + (badgeWidth - estimatedTextWidth) / 2;
  }, [badgeX, badgeWidth, estimatedTextWidth]);
  const badgeTextY = useDerivedValue(() => {
    'worklet';
    return badgeY.value + 12;
  }, [badgeY]);
  const selectedLabelWidth = Math.max(60, fish.animal.name.length * 8);
  const selectedLabelX = useDerivedValue(() => {
    'worklet';
    return swimX.value - 5;
  }, [swimX]);
  const selectedLabelY = useDerivedValue(() => {
    'worklet';
    return floatY.value - 20;
  }, [floatY]);
  const selectedTextX = useDerivedValue(() => {
    'worklet';
    return swimX.value;
  }, [swimX]);
  const selectedTextY = useDerivedValue(() => {
    'worklet';
    return floatY.value - 8;
  }, [floatY]);

  if (!image) return null;

  return (
    <Group>
      <SkiaImage
        image={image}
        x={swimX}
        y={floatY}
        width={fishSize}
        height={fishSize}
      />
      <RoundedRect
        x={badgeX}
        y={badgeY}
        width={badgeWidth}
        height={16}
        r={8}
        color="rgba(255,255,255,0.95)"
      />
      {font && (
        <SkiaText
          x={textX}
          y={badgeTextY}
          text={countText}
          font={font}
          color={"black"}
        />
      )}
      {selected && (
        <>
          <RoundedRect
            x={selectedLabelX}
            y={selectedLabelY}
            width={selectedLabelWidth}
            height={16}
            r={6}
            color="rgba(0,0,0,0.6)"
          />
          {font && (
            <SkiaText
              x={selectedTextX}
              y={selectedTextY}
              text={fish.animal.name}
              font={font}
              color="white"
            />
          )}
        </>
      )}
    </Group>
  );
};

const StaticFishSprite = function StaticFishSprite({
  fish,
  image,
  fishSize,
  selected,
  font,
  count,
  elapsedMs,
  textColor = Colors.black,
}) {
  if (!image) return null;
  const swimX = getSwimX(fish, elapsedMs, fishSize);
  const floatY = fish.y + Math.sin(elapsedMs * fish.speed + fish.phase) * fish.amplitude;
  const countText = `x${count}`;
  const badgeWidth = Math.max(24, countText.length * 7 + 8);
  const badgeX = swimX + 60 - badgeWidth;
  const badgeY = floatY + 40;
  const estimatedTextWidth = countText.length * 6.2;
  const textX = badgeX + (badgeWidth - estimatedTextWidth) / 2;
  const badgeTextY = badgeY + 12;
  const selectedLabelWidth = Math.max(60, fish.animal.name.length * 8);
  const selectedLabelX = swimX - 5;
  const selectedLabelY = floatY - 20;
  const selectedTextX = swimX;
  const selectedTextY = floatY - 8;

  return (
    <Group>
      <SkiaImage
        image={image}
        x={swimX}
        y={floatY}
        width={fishSize}
        height={fishSize}
      />
      <RoundedRect
        x={badgeX}
        y={badgeY}
        width={badgeWidth}
        height={16}
        r={8}
        color="rgba(255,255,255,0.95)"
      />
      {font && (
        <SkiaText
          x={textX}
          y={badgeTextY}
          text={countText}
          font={font}
          color={textColor}
        />
      )}
      {selected && (
        <>
          <RoundedRect
            x={selectedLabelX}
            y={selectedLabelY}
            width={selectedLabelWidth}
            height={16}
            r={6}
            color="rgba(0,0,0,0.6)"
          />
          {font && (
            <SkiaText
              x={selectedTextX}
              y={selectedTextY}
              text={fish.animal.name}
              font={font}
              color="white"
            />
          )}
        </>
      )}
    </Group>
  );
};

const TierCanvas = React.memo(function TierCanvas({
  animals,
  counts,
  width,
  height,
  isActive,
  selectedAnimalName,
  onAnimalPress,
  tierTopColor,
  tierBottomColor,
  textColor,
}) {
  const font = useFont(require('../assets/fonts/Quicksand-Bold.ttf'), 11);
  // Fish, their badges and labels are laid out in phone-sized units (the
  // sprites use fixed pixel offsets inside worklets). On iPad/Mac the whole
  // fish layer is drawn scaled by WIDE_FACTOR, so everything grows together;
  // touches are converted back into the same units. On phones FISH_SCALE is 1.
  const fishSize = 60;
  const FISH_SCALE = WIDE_FACTOR;
  const fishAreaWidth = width / FISH_SCALE;
  const fishAreaHeight = height / FISH_SCALE;
  const clock = useClock();
  const clockOffsetMs = useMemo(() => getAnimationElapsed(), []);
  const staticElapsedRef = useRef(getAnimationElapsed());
  useEffect(() => {
    if (!isActive) {
      staticElapsedRef.current = getAnimationElapsed();
    }
  }, [isActive]);

  const staticElapsedMs = staticElapsedRef.current;

  // Asset.loadAsync already completed before TierCanvas mounts, so localUri is guaranteed non-null.
  // Using file URIs is more reliable than Metro module IDs for Skia's image decoder.
  const burbotImage = useImage(Asset.fromModule(require('../assets/fish/Burbot.webp')).localUri);
  const lochImage = useImage(Asset.fromModule(require('../assets/fish/Loch.webp')).localUri);
  const swordfishImage = useImage(Asset.fromModule(require('../assets/fish/Swordfish.webp')).localUri);
  const codImage = useImage(Asset.fromModule(require('../assets/fish/Cod.webp')).localUri);
  const goldfishImage = useImage(Asset.fromModule(require('../assets/fish/Goldfish.webp')).localUri);
  const sardineImage = useImage(Asset.fromModule(require('../assets/fish/Sardine.webp')).localUri);
  const clownfishImage = useImage(Asset.fromModule(require('../assets/fish/Clownfish.webp')).localUri);
  const shrimpImage = useImage(Asset.fromModule(require('../assets/fish/Shrimp.webp')).localUri);
  const bluefishImage = useImage(Asset.fromModule(require('../assets/fish/Bluefish.webp')).localUri);
  const catfishImage = useImage(Asset.fromModule(require('../assets/fish/Catfish.webp')).localUri);
  const northernPikeImage = useImage(Asset.fromModule(require('../assets/fish/Northern Pike.webp')).localUri);
  const starfishImage = useImage(Asset.fromModule(require('../assets/fish/Starfish.webp')).localUri);
  const crabImage = useImage(Asset.fromModule(require('../assets/fish/Crab.webp')).localUri);
  const dolphinImage = useImage(Asset.fromModule(require('../assets/fish/Dolphin.webp')).localUri);
  const eelImage = useImage(Asset.fromModule(require('../assets/fish/Eel.webp')).localUri);
  const lakeSturgeonImage = useImage(Asset.fromModule(require('../assets/fish/Lake Sturgeon.webp')).localUri);
  const redtailCatfishImage = useImage(Asset.fromModule(require('../assets/fish/Redtail Catfish.webp')).localUri);
  const turtleImage = useImage(Asset.fromModule(require('../assets/fish/Turtle.webp')).localUri);
  const blueWhaleImage = useImage(Asset.fromModule(require('../assets/fish/Blue Whale.webp')).localUri);
  const sharkImage = useImage(Asset.fromModule(require('../assets/fish/Shark.webp')).localUri);
  const squidImage = useImage(Asset.fromModule(require('../assets/fish/Squid.webp')).localUri);
  const grayWhaleImage = useImage(Asset.fromModule(require('../assets/fish/Gray Whale.webp')).localUri);
  const narwhalImage = useImage(Asset.fromModule(require('../assets/fish/Narwhal.webp')).localUri);
  const orandaImage = useImage(Asset.fromModule(require('../assets/fish/Oranda.webp')).localUri);
  const anglerfishImage = useImage(Asset.fromModule(require('../assets/fish/Anglerfish.webp')).localUri);
  const angelsharkImage = useImage(Asset.fromModule(require('../assets/fish/Angelshark.webp')).localUri);
  const firefishImage = useImage(Asset.fromModule(require('../assets/fish/Firefish.webp')).localUri);
  const mandarinfishImage = useImage(Asset.fromModule(require('../assets/fish/Mandarinfish.webp')).localUri);
  const orcaWhaleImage = useImage(Asset.fromModule(require('../assets/fish/Orca Whale.webp')).localUri);

  const imageByName = useMemo(() => ({
    'Burbot': burbotImage,
    'Loch': lochImage,
    'Swordfish': swordfishImage,
    'Cod': codImage,
    'Goldfish': goldfishImage,
    'Sardine': sardineImage,
    'Clownfish': clownfishImage,
    'Shrimp': shrimpImage,
    'Bluefish': bluefishImage,
    'Catfish': catfishImage,
    'Northern Pike': northernPikeImage,
    'Starfish': starfishImage,
    'Crab': crabImage,
    'Dolphin': dolphinImage,
    'Eel': eelImage,
    'Lake Sturgeon': lakeSturgeonImage,
    'Redtail Catfish': redtailCatfishImage,
    'Turtle': turtleImage,
    'Blue Whale': blueWhaleImage,
    'Shark': sharkImage,
    'Squid': squidImage,
    'Gray Whale': grayWhaleImage,
    'Narwhal': narwhalImage,
    'Oranda': orandaImage,
    'Anglerfish': anglerfishImage,
    'Angelshark': angelsharkImage,
    'Firefish': firefishImage,
    'Mandarinfish': mandarinfishImage,
    'Orca Whale': orcaWhaleImage,
  }), [
    burbotImage,
    lochImage,
    swordfishImage,
    codImage,
    goldfishImage,
    sardineImage,
    clownfishImage,
    shrimpImage,
    bluefishImage,
    catfishImage,
    northernPikeImage,
    starfishImage,
    crabImage,
    dolphinImage,
    eelImage,
    lakeSturgeonImage,
    redtailCatfishImage,
    turtleImage,
    blueWhaleImage,
    sharkImage,
    squidImage,
    grayWhaleImage,
    narwhalImage,
    orandaImage,
    anglerfishImage,
    angelsharkImage,
    firefishImage,
    mandarinfishImage,
    orcaWhaleImage,
  ]);

  const visibleFish = useMemo(() => {
    return (animals || [])
      .map((animal) => {
        const key = animal.name.replace(/\s+/g, '') + 'Count';
        const count = counts?.[key] || 0;
        if (!count) return null;

        const x = (animal.left / 100) * (fishAreaWidth - fishSize);
        const y = (animal.top / 100) * (fishAreaHeight - fishSize);
        const seed = animal.name.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
        const phase = (seed % 360) * (Math.PI / 180);
        const amplitude = 2 + (seed % 4);
        const speed = 0.0014 + (seed % 5) * 0.00025;
        const swimSpeed = 0.018 + (seed % 6) * 0.004;
        const startOffset = (seed % 1000) * 3;

        return {
          animal,
          key,
          count,
          baseX: x,
          y,
          phase,
          amplitude,
          speed,
          swimSpeed,
          startOffset,
          canvasWidth: fishAreaWidth,
        };
      })
      .filter(Boolean);
  }, [animals, counts, fishAreaWidth, fishAreaHeight]);

  const handleTouch = useCallback((event) => {
    const touch = event?.touches?.[0] ?? event;
    if (typeof touch?.x !== 'number' || typeof touch?.y !== 'number') return;
    const x = touch.x / FISH_SCALE;
    const y = touch.y / FISH_SCALE;

    const elapsedMs = clock.value + clockOffsetMs;

    for (let i = visibleFish.length - 1; i >= 0; i--) {
      const fish = visibleFish[i];
      const swimX = getSwimX(fish, elapsedMs, fishSize);
      const floatY = fish.y + Math.sin(elapsedMs * fish.speed + fish.phase) * fish.amplitude;
      if (
        x >= swimX &&
        x <= swimX + fishSize &&
        y >= floatY &&
        y <= floatY + fishSize
      ) {
        onAnimalPress(fish.animal);
        return;
      }
    }
    onAnimalPress(null);
  }, [visibleFish, onAnimalPress, clock, clockOffsetMs]);

  return (
    <Canvas style={{ width, height }} onTouch={handleTouch}>
      <Rect x={0} y={0} width={width} height={height}>
        <LinearGradient
          start={vec(0, 0)}
          end={vec(0, height)}
          colors={[tierTopColor, tierBottomColor]}
        />
      </Rect>

      <Group transform={[{ scale: FISH_SCALE }]}>
      {isActive
        ? visibleFish.map((fish) => (
            <FishSprite
              key={fish.key}
              fish={fish}
              image={imageByName[fish.animal.name] ?? null}
              fishSize={fishSize}
              selected={selectedAnimalName === fish.animal.name}
              font={font}
              count={fish.count}
              clock={clock}
              clockOffsetMs={clockOffsetMs}
              textColor={textColor}
            />
          ))
        : visibleFish.map((fish) => (
            <StaticFishSprite
              key={fish.key}
              fish={fish}
              image={imageByName[fish.animal.name] ?? null}
              fishSize={fishSize}
              selected={selectedAnimalName === fish.animal.name}
              font={font}
              count={fish.count}
              elapsedMs={staticElapsedMs}
              textColor={textColor}
            />
          ))}
      </Group>
    </Canvas>
  );
});

const TierSection = React.memo(function TierSection({
  level,
  color,
  bottomColor,
  unlocked,
  isActive,
  list,
  counts,
  selectedAnimalName,
  onAnimalPress,
  width,
  height,
  textColor,
}) {
  return (
    <View style={styles.tierContainer}>
      {!unlocked ? (
        <ExpoLinearGradient
          colors={[color, bottomColor]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.lockedTier}
        >
          <MaterialCommunityIcons name="lock" size={ws(28)} color={"#ffffff"} />
          <Text style={styles.tierLockedText}>{`TIER ${level}`}</Text>
        </ExpoLinearGradient>
      ) : (
        <TierCanvas
          animals={list}
          counts={counts}
          width={width}
          height={height}
          selectedAnimalName={selectedAnimalName}
          onAnimalPress={onAnimalPress}
          tierTopColor={color}
          tierBottomColor={bottomColor}
          isActive={isActive}
          textColor={textColor}
        />
      )}
    </View>
  );
}, (prev, next) => {
  if (
    prev.level !== next.level ||
    prev.color !== next.color ||
    prev.bottomColor !== next.bottomColor ||
    prev.unlocked !== next.unlocked ||
    prev.isActive !== next.isActive ||
    prev.onAnimalPress !== next.onAnimalPress ||
    prev.list !== next.list ||
    prev.width !== next.width ||
    prev.height !== next.height
  ) {
    return false;
  }

  const names = (next.list || []).map((animal) => animal.name);
  if (prev.selectedAnimalName !== next.selectedAnimalName) {
    const prevAffectsThisTier = !!prev.selectedAnimalName && names.includes(prev.selectedAnimalName);
    const nextAffectsThisTier = !!next.selectedAnimalName && names.includes(next.selectedAnimalName);
    if (prevAffectsThisTier || nextAffectsThisTier) return false;
  }

  for (let i = 0; i < names.length; i++) {
    const key = names[i].replace(/\s+/g, '') + 'Count';
    if ((prev.counts?.[key] || 0) !== (next.counts?.[key] || 0)) return false;
  }

  return true;
});

const TierSeparator = React.memo(function TierSeparator({ fromColor, toColor, depthLabel }) {
  const dashes = useMemo(() => Array.from({ length: 30 }, (_, idx) => idx), []);
  return (
    <ExpoLinearGradient
      pointerEvents="none"
      colors={[fromColor, toColor]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={styles.tierSeparatorGradient}
    >
      <View style={styles.tierSeparatorRow}>
        <View style={styles.tierSeparatorDashTrack}>
          {dashes.map((dash) => (
            <View key={dash} style={styles.tierSeparatorDash} />
          ))}
        </View>
        <Text style={styles.depthLabel}>{depthLabel}</Text>
      </View>
    </ExpoLinearGradient>
  );
});

export default function CupsScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const viewUserId = route.params?.userId;
  const currentUserUid = auth.currentUser?.uid;
  const targetUserId = viewUserId || currentUserUid;
  const isOwnOcean = !viewUserId || viewUserId === currentUserUid;

  const [cups, setCups] = useState(0);
  const [cupsEarned, setCupsEarned] = useState(0);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [imagesLoading, setImagesLoading] = useState(true);
  const [selectedAnimalName, setSelectedAnimalName] = useState(null);
  const [perTier, setPerTier] = useState(0);
  const [tierUnlockModalVisible, setTierUnlockModalVisible] = useState(false);
  const [unlockedTierLevel, setUnlockedTierLevel] = useState(0);
  const [targetUserName, setTargetUserName] = useState(null);
  const prevTierRef = useRef(null);
  const { width: windowWidth } = useWindowDimensions();
  const isFocused = useIsFocused();
  const WAVE_ENABLED = Platform.OS !== 'android' && isFocused;
  const WAVE_SPEED = 7;
  // Must match styles.tierContainer / tierSeparatorGradient heights.
  const TIER_ROW_HEIGHT = ws(200);
  const TIER_SEPARATOR_HEIGHT = ws(16);
  const TIER_ITEM_HEIGHT = TIER_ROW_HEIGHT + TIER_SEPARATOR_HEIGHT;
  const TIER_WIDTH = windowWidth;
  const imagesLoadedRef = useRef(CUPS_ASSET_CACHE.loaded);

  // Efficient animal count calculation
  const creaturesCount = useMemo(() => {
    if (!counts) return 0;
    return Object.values(counts).reduce((total, v) => total + (v || 0), 0);
  }, [counts]);

  const handleAnimalPress = useCallback((animal) => {
    if (!animal) {
      setSelectedAnimalName(null);
      return;
    }
    setSelectedAnimalName((prev) => (prev === animal.name ? null : animal.name));
  }, []);

  const tier = useMemo(() => {
    if (!perTier) return 1;
    if (cupsEarned >= perTier * 4) return 5;
    if (cupsEarned >= perTier * 3) return 4;
    if (cupsEarned >= perTier * 2) return 3;
    if (cupsEarned >= perTier) return 2;
    return 1;
  }, [cupsEarned, perTier]);

  // Detect tier changes and show unlock popup (own ocean only)
  useEffect(() => {
    if (!isOwnOcean || loading || !perTier) return;
    if (prevTierRef.current === null) {
      prevTierRef.current = tier;
      return;
    }
    if (tier > prevTierRef.current) {
      setUnlockedTierLevel(tier);
      setTierUnlockModalVisible(true);
    }
    prevTierRef.current = tier;
  }, [tier, loading, perTier, isOwnOcean]);

  // A tier is also unlocked if the user already has creatures in it,
  // so creatures earned in a tier are never hidden by a recalculated threshold.
  const hasTierCreatures = useCallback((level) =>
    (ANIMALS_BY_TIER[`tier${level}`] || []).some(
      (animal) => (counts[animal.name.replace(/\s+/g, '') + 'Count'] || 0) > 0
    ),
  [counts]);

  const tiers = useMemo(() => ([
    { level: 1, color: TIER1_TOP_COLOR, bottomColor: '#669fdd', unlocked: true },
    { level: 2, color: '#669fdd', bottomColor: '#5a8cc5', unlocked: !perTier || cupsEarned >= perTier       || hasTierCreatures(2) },
    { level: 3, color: '#5a8cc5', bottomColor: '#4f7aad', unlocked: !perTier || cupsEarned >= perTier * 2  || hasTierCreatures(3) },
    { level: 4, color: '#4f7aad', bottomColor: '#456996', unlocked: !perTier || cupsEarned >= perTier * 3  || hasTierCreatures(4) },
    { level: 5, color: '#456996', bottomColor: '#38597e', unlocked: !perTier || cupsEarned >= perTier * 4  || hasTierCreatures(5) },
  ]), [cupsEarned, perTier, hasTierCreatures]);

  const tierItems = useMemo(() => {
    return tiers.map((item, index) => ({
      ...item,
      list: ANIMALS_BY_TIER[`tier${item.level}`],
      depthLabel: `${item.level * 100}m`,
      separatorToColor: tiers[index + 1]?.color,
      showSeparator: index < tiers.length - 1,
    }));
  }, [tiers]);

  // Fetch total cups from all lessons to calculate tier thresholds
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const lessons = await getLessons();
        const totalCups = lessons.reduce((sum, l) => sum + (l.cups || 0), 0);
        if (!cancelled) {
          const calculated = Math.round(totalCups / 5);
          setPerTier(calculated);
        }
      } catch (e) {
        console.warn('Failed to fetch lesson cups for tiers:', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);


  useEffect(() => {
    let cancelled = false;

    if (imagesLoadedRef.current || CUPS_ASSET_CACHE.loaded) {
      imagesLoadedRef.current = true;
      setImagesLoading(false);
      return undefined;
    }

    setImagesLoading(true);

    if (!CUPS_ASSET_CACHE.promise) {
      CUPS_ASSET_CACHE.promise = Asset.loadAsync(PRELOAD_IMAGES)
        .then(() => {
          CUPS_ASSET_CACHE.loaded = true;
        })
        .finally(() => {
          CUPS_ASSET_CACHE.promise = null;
        });
    }

    CUPS_ASSET_CACHE.promise
      .then(() => {
        if (cancelled) return;
        imagesLoadedRef.current = true;
        setImagesLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setImagesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!targetUserId) {
      setLoading(false);
      return undefined;
    }

    const userDocRef = doc(db, 'users', targetUserId);
    setLoading(true);

    if (isOwnOcean) {
      const unsubscribe = onSnapshot(
        userDocRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            const nextCups = data.cups || 0;
            const nextCupsEarned = data.cupsEarned || 0;
            setCups((prev) => (prev === nextCups ? prev : nextCups));
            setCupsEarned((prev) => (prev === nextCupsEarned ? prev : nextCupsEarned));

            const nextCounts = {};
            for (let i = 0; i < COUNT_KEYS.length; i++) {
              const key = COUNT_KEYS[i];
              nextCounts[key] = data[key] || 0;
            }

            setCounts((prev) => {
              if (Object.keys(prev).length !== COUNT_KEYS.length) return nextCounts;
              for (let i = 0; i < COUNT_KEYS.length; i++) {
                const key = COUNT_KEYS[i];
                if (prev[key] !== nextCounts[key]) return nextCounts;
              }
              return prev;
            });
            setLoading(false);
          } else {
            setCounts({});
            setLoading(false);
          }
        },
        (err) => {
          console.warn('[CupsScreen] snapshot error:', err?.code);
          setLoading(false);
        }
      );
      return () => unsubscribe();
    } else {
      getDoc(userDocRef)
        .then((docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            setCups(data.cups || 0);
            setCupsEarned(data.cupsEarned || 0);
            setTargetUserName(data.name || null);
            const nextCounts = {};
            for (let i = 0; i < COUNT_KEYS.length; i++) {
              nextCounts[COUNT_KEYS[i]] = data[COUNT_KEYS[i]] || 0;
            }
            setCounts(nextCounts);
          } else {
            setCounts({});
          }
          setLoading(false);
        })
        .catch((err) => {
          console.warn('[CupsScreen] fetch error:', err?.code);
          setLoading(false);
        });
      return undefined;
    }
  }, [targetUserId, isOwnOcean]);

  const listHeader = useMemo(() => (
    <Header
      cupsEarned={cupsEarned}
      tier={tier}
      creatures={creaturesCount}
      waveSpeed={WAVE_SPEED}
      waveEnabled={WAVE_ENABLED}
      seagullsEnabled={isFocused}
      title={isOwnOcean ? '~ Welcome to Your Ocean ~' : `~ ${targetUserName ? `${targetUserName}'s` : "User's"} Ocean ~`}
      onBack={isOwnOcean ? null : () => navigation.goBack()}
      windowWidth={windowWidth}
    />
  ), [cupsEarned, tier, creaturesCount, WAVE_ENABLED, WAVE_SPEED, isFocused, isOwnOcean, targetUserName, navigation, windowWidth]);

  const renderTierItem = useCallback(({ item }) => {
    const isTierActive = isFocused;

    return (
      <View>
        <TierSection
          level={item.level}
          color={item.color}
          bottomColor={item.bottomColor}
          unlocked={item.unlocked}
          isActive={isTierActive}
          list={item.list}
          counts={counts}
          selectedAnimalName={selectedAnimalName}
          onAnimalPress={handleAnimalPress}
          width={TIER_WIDTH}
          height={TIER_ROW_HEIGHT}
          textColor={Colors.black}
        />
        {item.showSeparator && (
          <TierSeparator
            fromColor={item.bottomColor}
            toColor={item.separatorToColor}
            depthLabel={item.depthLabel}
          />
        )}
      </View>
    );
  }, [counts, handleAnimalPress, isFocused, selectedAnimalName, TIER_ROW_HEIGHT, TIER_WIDTH]);

  const keyExtractor = useCallback((item) => String(item.level), []);

  if (loading || imagesLoading) {
    return (
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: Colors.white }}>
        <ActivityIndicator size={"large"} color={Colors.primary} />
        <Text style={{ fontFamily: "Quicksand", fontSize: ws(16), textAlign: "center", marginTop: ws(20), color: Colors.black }}>Loading...</Text>
      </SafeAreaView>
    );
  }

  return (
    <ExpoLinearGradient
      colors={['#dff3ff', '#b7dfff', '#84bff5', '#5b98db']}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={{ flex: 1 }}
    >
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: 'transparent' }}>
        <FlashList
          data={tierItems}
          renderItem={renderTierItem}
          keyExtractor={keyExtractor}
          estimatedItemSize={TIER_ITEM_HEIGHT}
          ListHeaderComponent={listHeader}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews
          drawDistance={TIER_ITEM_HEIGHT * 2}
        />

        <Modal
          visible={tierUnlockModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setTierUnlockModalVisible(false)}
        >
          <View style={styles.tierModalOverlay}>
            <View style={styles.tierModalContent}>
              <MaterialCommunityIcons name="lock-open-variant" size={ws(48)} color={Colors.primary} />
              <Text style={styles.tierModalTitle}>Tier {unlockedTierLevel} Unlocked!</Text>
              <Text style={styles.tierModalSubtitle}>Your ocean is getting deeper. New creatures await!</Text>
              <Pressable
                style={({ pressed }) => [
                  styles.tierModalButton,
                  {
                    borderBottomWidth: pressed ? 2 : 3,
                    transform: [{ translateY: pressed ? 2 : 0 }],
                  },
                ]}
                onPress={() => setTierUnlockModalVisible(false)}
              >
                <Text style={styles.tierModalButtonText}>AWESOME</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
      </ExpoLinearGradient>
  );
}

const styles = StyleSheet.create({
  oceanBackButton: {
    position: 'absolute',
    top: ws(12),
    left: ws(12),
    zIndex: 10,
    width: ws(40),
    height: ws(40),
    borderRadius: ws(20),
    backgroundColor: 'rgba(255,255,255,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: "Quicksand-Bold",
    textAlign: "center",
    color: Colors.black,
    marginTop: ws(40),
  },
  headerSubtitle: {
    fontFamily: "Quicksand",
    textAlign: "center",
    color: Colors.black,
    marginTop: ws(20),
  },
  headerTop: {
    paddingTop: ws(10),
  },
  statsStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: ws(15),
    marginTop: ws(40),
    borderBottomWidth: 2,
    borderBottomColor: Colors.black,
    borderStyle: "dashed",
    paddingBottom: ws(15),
    borderTopWidth: 2,
    borderTopColor: Colors.black,
    paddingTop: ws(10),
    paddingHorizontal: ws(12),
  },
  skySeagullZone: {
    height: ws(120),
    width: '100%',
    justifyContent: 'center',
    position: 'relative',
  },
  sunGlow: {
    position: 'absolute',
    top: ws(6),
    right: ws(28),
    width: ws(82),
    height: ws(82),
    borderRadius: ws(41),
    backgroundColor: 'rgba(255, 235, 150, 0.35)',
  },
  sunRing: {
    position: 'absolute',
    top: ws(-2),
    right: ws(20),
    width: ws(98),
    height: ws(98),
    borderRadius: ws(49),
    backgroundColor: 'rgba(255, 225, 128, 0.18)',
  },
  sunCore: {
    position: 'absolute',
    top: ws(20),
    right: ws(42),
    width: ws(54),
    height: ws(54),
    borderRadius: ws(27),
    backgroundColor: '#ffe08a',
  },
  statsItem: {
    fontFamily: "Quicksand-Bold",
    fontSize: ws(18),
    textAlign: "center",
    color: Colors.black,
    maxWidth: '32%',
    flexShrink: 1,
  },
  tierContainer: {
    width: "100%",
    height: ws(200),
    position: "relative",
  },
  lockedTier: {
    width: "100%",
    height: "100%",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: '#3a4a6b', // solid fallback color to prevent white streaks
    overflow: 'hidden',
  },
  tierLockedText: {
    fontFamily: "Quicksand-Bold",
    color: "#ffffff",
    fontSize: ws(28),
    marginLeft: ws(5),
  },
  tierSeparatorGradient: {
    height: ws(16),
    width: '100%',
  },
  tierSeparatorRow: {
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: ws(10),
  },
  tierSeparatorDashTrack: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginRight: ws(10),
  },
  tierSeparatorDash: {
    width: ws(8),
    height: ws(1),
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  depthLabel: {
    fontFamily: 'Quicksand-Bold',
    fontSize: ws(11),
    lineHeight: ws(14),
    color: 'rgba(255, 255, 255, 0.8)',
    minWidth: ws(34),
    textAlign: 'right',
    textAlignVertical: 'center',
  },
  seagulls: {
    position: 'absolute',
    top: ws(18),
    width: ws(220),
    height: ws(120),
    opacity: 0.55,
    zIndex: 2,
  },
  tierModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tierModalContent: {
    backgroundColor: '#fff',
    borderRadius: ws(20),
    padding: ws(30),
    alignItems: 'center',
    width: '80%',
    maxWidth: ws(420), // capped on iPad/Mac only
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  tierModalTitle: {
    fontFamily: 'Quicksand-Bold',
    fontSize: ws(24),
    color: Colors.black,
    marginTop: ws(12),
    textAlign: 'center',
  },
  tierModalSubtitle: {
    fontFamily: 'Quicksand',
    fontSize: ws(16),
    color: Colors.black,
    marginTop: ws(8),
    textAlign: 'center',
  },
  tierModalButton: {
    backgroundColor: Colors.primary,
    borderRadius: ws(10),
    paddingHorizontal: ws(30),
    paddingVertical: ws(12),
    marginTop: ws(20),
    borderBottomWidth: 3,
    borderBottomColor: Colors.primaryshadow || '#2563eb',
  },
  tierModalButtonText: {
    fontFamily: 'Quicksand-Bold',
    fontSize: ws(16),
    color: '#fff',
  },
});