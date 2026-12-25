import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Pressable, Image, ScrollView, Animated, Modal, ActivityIndicator, AppState, useWindowDimensions } from 'react-native';
import { makeSc, ws } from '../utils/responsive';
import { useTheme, useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Colors from '../utils/Colors';
import PrimaryButton from './PrimaryButton';
import RemoteImage from './RemoteImage';
import VolumeSlider from './VolumeSlider';
import { getRandomBasicsTrack } from '../utils/basicsMusicTracks';

// Quiet, looping jazz bed under the narration — muted independently via the
// "Mute Background Music" setting, not tied to sfxMuted (which only covers
// correct/wrong/completion stingers, not ambience).
const MUSIC_MUTED_KEY = 'musicMuted';
const NARRATOR_VOLUME_KEY = 'basicsNarratorVolume';
const MUSIC_VOLUME_KEY = 'basicsMusicVolume';
const DEFAULT_NARRATOR_VOLUME = 1;
const DEFAULT_MUSIC_VOLUME = 0.06;
// Each lesson picks one of the tracks in utils/basicsMusicTracks.js at random,
// so back-to-back lessons don't always hear the same track. loop=true means
// the pick never actually stops mid-lesson, but starting (and re-looping)
// from a random point well before the end keeps it from always sounding the
// same on top of that. Scaled per-track (some run under 100s, others 6+ min).
const MUSIC_START_OFFSET_FRACTION = 0.6;

// How far below the bottom of the viewport a not-yet-revealed segment starts
// fading in as the learner scrolls toward it.
const REVEAL_LOOKAHEAD = ws(140);
// Opacity for a segment that's been scrolled into range but hasn't been
// reached by playback yet — a dim "coming up" preview, not full clarity.
const REVEAL_DIM_OPACITY = 0.32;

// How long to wait for LessonScreen's background download of the narration
// track (see prefetchBasicsVoiceoverAudio) before giving up and streaming the
// remote URL directly. The download starts as soon as the lesson doc loads —
// well before the learner navigates into this screen — so in the common case
// it's already finished and this wait is skipped entirely.
const AUDIO_CACHE_WAIT_MS = 8000;
const AUDIO_CACHE_POLL_MS = 250;
// If playback is supposed to be running but currentTime hasn't moved for this
// long, treat it as stalled (network hiccup while streaming, or a stuck
// buffer) — expo-audio in this app's version surfaces no error/stall event of
// its own, so a stall would otherwise just look like the lesson silently
// stopping, with no indication anything went wrong.
const STALL_THRESHOLD_MS = 5000;
const MAX_AUTO_STALL_RETRIES = 2;
// Show the in-lesson "Loading…" indicator once playback is expected to be
// running but currentTime hasn't moved for this long (or the player reports
// buffering). Long enough to skip the gap between 200ms status ticks, short
// enough that a buffering pause never looks like the app froze.
const WAITING_INDICATOR_MS = 900;
// Cap on how long narration will wait for the music track to finish its
// load + randomized start seek before starting on its own anyway — covers
// the rare case where music wasn't fully prefetched and is loading slowly.
const MUSIC_START_TIMEOUT_MS = 1500;

// Resolves the narration audio source before any player is created: prefers
// the locally-downloaded file (from LessonScreen's prefetch), waiting briefly
// for it if the download is still in flight, and only falls back to the raw
// remote URL if it doesn't show up in time. Returns null while waiting.
function useResolvedAudioSource(audioUrl, audioCacheRef) {
  const [resolved, setResolved] = useState(() => {
    const cached = audioCacheRef?.current?.[audioUrl];
    return cached ? { uri: cached, isStreaming: false } : null;
  });

  useEffect(() => {
    if (resolved) return;
    let cancelled = false;
    const startedAt = Date.now();
    const poll = () => {
      if (cancelled) return;
      const cached = audioCacheRef?.current?.[audioUrl];
      if (cached) {
        setResolved({ uri: cached, isStreaming: false });
        return;
      }
      if (Date.now() - startedAt >= AUDIO_CACHE_WAIT_MS) {
        // Download's taking too long — start streaming instead of leaving
        // the learner stuck on a loading screen indefinitely.
        setResolved({ uri: audioUrl, isStreaming: true });
        return;
      }
      setTimeout(poll, AUDIO_CACHE_POLL_MS);
    };
    poll();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return resolved;
}

function BasicsAudioLoadingOverlay() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
      <ActivityIndicator size="large" color={Colors.primary} />
      <Text style={{ marginTop: ws(12), fontFamily: 'Quicksand-Bold', color: colors.text }}>
        Loading lesson audio…
      </Text>
    </View>
  );
}

// Renders a Basics lesson authored with the voiceover model: one continuous
// audio track plus timed segments, each with an image/text pair, laid out
// top-to-bottom like a page. Kept as its own component (mirroring
// WritingLesson/SpeechLesson) so the 200ms audio-status ticks only
// re-render this small subtree instead of the entire LessonScreen.
//
// This wrapper only decides *which* audio source to hand to the actual
// player (see BasicsVoiceoverLessonPlayer below) — splitting it out means
// useAudioPlayer only ever mounts once the source is final, instead of being
// created against a source that might change (which used to require a
// separate ref-based workaround to avoid swapping the source mid-playback).
export default function BasicsVoiceoverLesson({ voiceoverData, handleNext, audioCacheRef, musicTrack }) {
  const resolvedSource = useResolvedAudioSource(voiceoverData.audioUrl, audioCacheRef);
  if (!resolvedSource) {
    return <BasicsAudioLoadingOverlay />;
  }
  return (
    <BasicsVoiceoverLessonPlayer
      voiceoverData={voiceoverData}
      handleNext={handleNext}
      audioSource={resolvedSource.uri}
      isStreaming={resolvedSource.isStreaming}
      musicTrack={musicTrack || getRandomBasicsTrack()}
      audioCacheRef={audioCacheRef}
    />
  );
}

function BasicsVoiceoverLessonPlayer({ voiceoverData, handleNext, audioSource, isStreaming, musicTrack, audioCacheRef }) {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const sc = makeSc(windowWidth);

  const segments = voiceoverData.segments;

  const player = useAudioPlayer(audioSource, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);

  const musicMaxStartOffset = musicTrack.duration * MUSIC_START_OFFSET_FRACTION;
  // LessonScreen prefetches this track's URL into audioCacheRef alongside the
  // narration audio (see prefetchBasicsVoiceoverAudio) — use that local copy
  // if it landed in time, otherwise stream the remote URL directly (expo-audio
  // handles that fine, same fallback used for narration above).
  const [musicSource] = useState(() => audioCacheRef?.current?.[musicTrack.url] || musicTrack.url);
  const musicPlayer = useAudioPlayer(musicSource);
  const musicStatus = useAudioPlayerStatus(musicPlayer);
  // State (not just a ref) because it also drives the in-lesson mute button —
  // toggling it needs to re-render that button's icon and take effect immediately.
  const [musicMuted, setMusicMuted] = useState(false);
  // Adjustable levels, independent of the mute toggle above — mute silences
  // the music outright, these control how loud each track is while playing.
  const [narratorVolume, setNarratorVolume] = useState(DEFAULT_NARRATOR_VOLUME);
  const [musicVolume, setMusicVolume] = useState(DEFAULT_MUSIC_VOLUME);
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  useEffect(() => {
    AsyncStorage.multiGet([MUSIC_MUTED_KEY, NARRATOR_VOLUME_KEY, MUSIC_VOLUME_KEY]).then((pairs) => {
      const map = Object.fromEntries(pairs);
      if (map[MUSIC_MUTED_KEY] === 'true') setMusicMuted(true);
      if (map[NARRATOR_VOLUME_KEY] != null) {
        const v = parseFloat(map[NARRATOR_VOLUME_KEY]);
        if (!Number.isNaN(v)) setNarratorVolume(v);
      }
      if (map[MUSIC_VOLUME_KEY] != null) {
        const v = parseFloat(map[MUSIC_VOLUME_KEY]);
        if (!Number.isNaN(v)) setMusicVolume(v);
      }
    }).catch(() => {});
  }, []);
  useEffect(() => {
    player.volume = narratorVolume;
  }, [player, narratorVolume]);
  useEffect(() => {
    musicPlayer.loop = true;
    musicPlayer.volume = musicVolume;
  }, [musicPlayer, musicVolume]);
  const handleNarratorVolumeChange = useCallback((v) => setNarratorVolume(v), []);
  const handleNarratorVolumeCommit = useCallback((v) => {
    AsyncStorage.setItem(NARRATOR_VOLUME_KEY, String(v)).catch(() => {});
  }, []);
  const handleMusicVolumeChange = useCallback((v) => setMusicVolume(v), []);
  const handleMusicVolumeCommit = useCallback((v) => {
    AsyncStorage.setItem(MUSIC_VOLUME_KEY, String(v)).catch(() => {});
  }, []);
  const handleResetAudioLevels = useCallback(() => {
    setNarratorVolume(DEFAULT_NARRATOR_VOLUME);
    setMusicVolume(DEFAULT_MUSIC_VOLUME);
    AsyncStorage.multiSet([
      [NARRATOR_VOLUME_KEY, String(DEFAULT_NARRATOR_VOLUME)],
      [MUSIC_VOLUME_KEY, String(DEFAULT_MUSIC_VOLUME)],
    ]).catch(() => {});
  }, []);
  // Randomize the loop's start point once the asset actually finishes loading —
  // seeking any earlier is a silent no-op on iOS (AVFoundation ignores seeks on
  // an AVPlayerItem before it reaches .readyToPlay, without rejecting), which is
  // why an on-mount seek always sounded like it started from 0.
  //
  // `loop = true` just restarts the clip at 0 on every loop-around, so without
  // re-randomizing here, only the first ~120s of a lesson ever varies — the
  // rest of the session hears the same loop verbatim. musicStatus.currentTime
  // resets between updateInterval ticks; a sudden drop is the loop firing, so
  // we treat that as the cue to pick a new random start point.
  const musicSeekedRef = useRef(false);
  const lastMusicTimeRef = useRef(0);
  // Guards the one-time synchronized kickoff of both tracks (see the mount
  // autoplay effect below) so it never fires twice.
  const hasStartedRef = useRef(false);
  // Flips true only once the very first random seek has actually landed.
  // The "mirror" effect below waits on this before ever calling play() — the
  // seek is async, so without this gate, play() (fired the moment the
  // narration starts) would win the race almost every time and audibly start
  // the loop from 0 before it jumps to the random position a beat later,
  // which is what made every lesson sound like it started at the same spot.
  const [musicReady, setMusicReady] = useState(false);
  useEffect(() => {
    if (!musicStatus.isLoaded) return;
    if (!musicSeekedRef.current) {
      musicSeekedRef.current = true;
      musicPlayer.seekTo(Math.random() * musicMaxStartOffset)
        .catch(() => {})
        .finally(() => setMusicReady(true));
    } else if (musicStatus.currentTime < lastMusicTimeRef.current - 1) {
      musicPlayer.seekTo(Math.random() * musicMaxStartOffset).catch(() => {});
    }
    lastMusicTimeRef.current = musicStatus.currentTime;
  }, [musicStatus.isLoaded, musicStatus.currentTime, musicPlayer, musicMaxStartOffset]);
  // Music simply mirrors the narration's play/pause state (and the mute
  // toggle) — covers manual pause/resume, seeks, and focus-regain resume
  // without duplicating logic at each of those call sites. Mount autoplay
  // is handled separately below so both tracks start in the same tick
  // instead of racing each other.
  useEffect(() => {
    if (!musicReady || !hasStartedRef.current) return;
    if (!musicMuted && status.playing) musicPlayer.play();
    else musicPlayer.pause();
  }, [status.playing, musicMuted, musicPlayer, musicReady]);

  const toggleMusicMuted = useCallback(() => {
    setMusicMuted((prev) => {
      const next = !prev;
      AsyncStorage.setItem(MUSIC_MUTED_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const [activeSegmentId, setActiveSegmentId] = useState(segments[0]?.id ?? null);
  // Highest segment index reached so far — monotonically non-decreasing.
  // Kept separate from activeSegmentId so tapping backward to replay an
  // earlier part (which moves activeSegmentId back) doesn't re-lock/dim
  // segments already listened to.
  const [furthestIndex, setFurthestIndex] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [revealedIds, setRevealedIds] = useState(() => new Set());

  const scrollRef = useRef(null);
  const layoutsRef = useRef({}); // segment id -> { y, height } within the ScrollView content
  const viewportHeightRef = useRef(windowHeight); // actual rendered height of the ScrollView itself
  const hasUserPausedRef = useRef(false);
  const opacityValuesRef = useRef({}); // segment id -> Animated.Value
  const opacityTargetsRef = useRef({}); // segment id -> last-set target, to avoid restarting unchanged animations
  // Segment id a manual tap just seeked to, while we wait for status.currentTime
  // (which ticks on its own 200ms timer) to catch up with that seek.
  const pendingSeekIdRef = useRef(null);

  // Stall watchdog: if playback is supposed to be advancing and isn't, nudge
  // it with a re-seek+play a couple of times before surfacing a retry banner.
  const lastProgressRef = useRef({ time: 0, at: Date.now() });
  const [isStalled, setIsStalled] = useState(false);
  const stallRetryCountRef = useRef(0);

  const getOpacityValue = (id, initial) => {
    if (!opacityValuesRef.current[id]) {
      opacityValuesRef.current[id] = new Animated.Value(initial);
    }
    return opacityValuesRef.current[id];
  };

  // Autoplay from the top on mount — seek narration to 0 right away, but
  // hold the actual play() until music has finished loading + its
  // randomized start seek (musicReady) so both tracks start in the same
  // tick instead of narration racing ahead while music is still catching
  // up, which is what produced an audible gap before the music kicked in.
  // A short timeout still lets narration start on its own if music is
  // taking unusually long (e.g. wasn't fully prefetched), rather than
  // holding up the whole lesson.
  useEffect(() => {
    player.seekTo(0).catch(() => {});
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (hasStartedRef.current) return;
    const start = () => {
      if (hasStartedRef.current) return;
      hasStartedRef.current = true;
      lastProgressRef.current = { time: 0, at: Date.now() };
      player.play();
      if (!musicMuted) musicPlayer.play();
    };
    if (musicReady) {
      start();
      return;
    }
    const timer = setTimeout(start, MUSIC_START_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [musicReady, musicMuted, player, musicPlayer]);

  // Track the last time currentTime actually advanced, so the watchdog below
  // can tell "stalled" apart from "just started" or "intentionally paused".
  useEffect(() => {
    if (status.currentTime !== lastProgressRef.current.time) {
      lastProgressRef.current = { time: status.currentTime, at: Date.now() };
      if (isStalled) setIsStalled(false);
      stallRetryCountRef.current = 0;
    }
  }, [status.currentTime, isStalled]);

  // Latest values for the interval below, so it can run on one stable timer
  // instead of being torn down and recreated on every 200ms status tick.
  const statusRef = useRef(status);
  statusRef.current = status;
  const isFinishedRef = useRef(isFinished);
  isFinishedRef.current = isFinished;
  // True while playback is expected to be moving but isn't: still loading,
  // buffering, or stuck. Drives the loading indicator so a pause the learner
  // didn't ask for never looks like the app silently froze.
  const [isWaiting, setIsWaiting] = useState(true);

  // Called whenever we (re)start playback, so the time spent paused before
  // it doesn't count as "no progress" and flash the loading indicator.
  const markPlayIntent = useCallback(() => {
    lastProgressRef.current = { time: statusRef.current.currentTime, at: Date.now() };
  }, []);

  // Driven by intent (started, not user-paused, not finished) rather than
  // status.playing: while buffering, both iOS (AVPlayer waiting state) and
  // Android (ExoPlayer) report playing=false, so a playing-gated check never
  // noticed exactly the pauses it was meant to catch.
  useEffect(() => {
    const interval = setInterval(() => {
      // No background audio: the OS pauses playback while the app is
      // backgrounded, which isn't a stall and shouldn't be "fixed" by play().
      if (AppState.currentState !== 'active') return;
      const st = statusRef.current;
      const expecting = !hasUserPausedRef.current && !isFinishedRef.current;
      const stalledFor = Date.now() - lastProgressRef.current.at;
      const waiting = expecting && (
        !hasStartedRef.current
        || !st.isLoaded
        || st.isBuffering
        || stalledFor >= WAITING_INDICATOR_MS
      );
      setIsWaiting((prev) => (prev === waiting ? prev : waiting));

      if (!expecting || !hasStartedRef.current || stalledFor < STALL_THRESHOLD_MS) return;
      if (stallRetryCountRef.current < MAX_AUTO_STALL_RETRIES) {
        stallRetryCountRef.current += 1;
        lastProgressRef.current = { time: st.currentTime, at: Date.now() };
        player.seekTo(st.currentTime).catch(() => {}).finally(() => player.play());
      } else {
        setIsStalled(true);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [player]);

  // Resume when the lesson screen regains focus, unless the learner paused manually.
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      if (!hasUserPausedRef.current) {
        markPlayIntent();
        player.play();
      }
    });
    return unsubscribe;
  }, [navigation, player, markPlayIntent]);

  // Same when returning to the app from the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      if (!hasStartedRef.current || hasUserPausedRef.current || isFinishedRef.current) return;
      markPlayIntent();
      player.play();
    });
    return () => sub.remove();
  }, [player, markPlayIntent]);

  const handleManualRetry = useCallback(() => {
    stallRetryCountRef.current = 0;
    setIsStalled(false);
    lastProgressRef.current = { time: status.currentTime, at: Date.now() };
    hasUserPausedRef.current = false;
    player.seekTo(status.currentTime).catch(() => {}).finally(() => player.play());
  }, [player, status.currentTime]);

  // Karaoke sync: as the track plays, figure out which segment's [start, end)
  // range the current position falls in, highlight it, and auto-scroll so
  // that segment's center lands in the middle of the viewport — past parts
  // scroll up and out above it, upcoming parts stay below, instead of the
  // active part endlessly marching down toward the bottom.
  useEffect(() => {
    const t = status.currentTime || 0;
    const seg = segments.find((s) => t >= s.start && t < s.end)
      || (t >= segments[segments.length - 1].end ? segments[segments.length - 1] : segments[0]);

    // A manual tap already moved activeSegmentId (and scrolled) ahead of
    // playback; status.currentTime is on its own timer and briefly still
    // reports the pre-seek position. Without this guard, that stale tick
    // would flip activeSegmentId back to the old segment and scroll there,
    // then jump forward again once the seek lands — a visible flicker.
    if (pendingSeekIdRef.current) {
      if (seg.id !== pendingSeekIdRef.current) return;
      pendingSeekIdRef.current = null;
    }

    if (seg && seg.id !== activeSegmentId) {
      setActiveSegmentId(seg.id);
      const segIndex = segments.findIndex((s) => s.id === seg.id);
      if (segIndex >= 0) {
        setFurthestIndex((prev) => Math.max(prev, segIndex));
      }
      const layout = layoutsRef.current[seg.id];
      if (layout) {
        const viewportHeight = viewportHeightRef.current || windowHeight;
        const targetY = layout.y + (layout.height / 2) - (viewportHeight / 2);
        scrollRef.current?.scrollTo({ y: Math.max(0, targetY), animated: true });
      }
    }

    // Only treat the lesson as finished if playback actually reached the
    // last segment — not just because the player reports end-of-stream.
    // Guards against the audio file's real duration coming in short of the
    // last segment's authored `end` time (or any other native-player quirk
    // firing didJustFinish early), which would otherwise enable Continue
    // while later segments are still locked/unheard. Uses the locally
    // computed `seg`, not the `furthestIndex` state, since that state update
    // above hasn't committed yet within this same effect run.
    const isLastSegment = seg.id === segments[segments.length - 1].id;
    if (status.didJustFinish && isLastSegment) {
      setIsFinished(true);
    }
  }, [status.currentTime, status.didJustFinish, segments, activeSegmentId, windowHeight]);

  const revealSegment = useCallback((id) => {
    setRevealedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const checkRevealsAt = useCallback((scrollY) => {
    const viewportHeight = viewportHeightRef.current || windowHeight;
    const revealLine = scrollY + viewportHeight + REVEAL_LOOKAHEAD;
    for (const segment of segments) {
      const layout = layoutsRef.current[segment.id];
      if (layout && layout.y < revealLine) {
        revealSegment(segment.id);
      }
    }
  }, [segments, windowHeight, revealSegment]);

  const handleScroll = useCallback((e) => {
    checkRevealsAt(e.nativeEvent.contentOffset.y);
  }, [checkRevealsAt]);

  // Reveal whatever's already within the initial viewport once layout settles.
  useEffect(() => {
    const t = setTimeout(() => checkRevealsAt(0), 300);
    return () => clearTimeout(t);
  }, [checkRevealsAt]);

  // Animate each segment's opacity only when its target actually changes
  // (tied to furthest-reached progress / reveal set, not the 200ms
  // currentTime ticks) — restarting Animated.timing every tick on unchanged
  // values is what caused the flicker/jank in the previous implementation.
  // Uses furthestIndex, not activeIndex, so replaying an earlier part
  // doesn't dim/lock parts already listened to.
  useEffect(() => {
    segments.forEach((segment, idx) => {
      const reached = idx <= furthestIndex;
      const revealed = reached || revealedIds.has(segment.id);
      const target = reached ? 1 : (revealed ? REVEAL_DIM_OPACITY : 0);
      if (opacityTargetsRef.current[segment.id] === target) return;
      opacityTargetsRef.current[segment.id] = target;
      const value = getOpacityValue(segment.id, reached ? 1 : 0);
      Animated.timing(value, {
        toValue: target,
        duration: 260,
        useNativeDriver: true,
      }).start();
    });
  }, [furthestIndex, revealedIds, segments]);

  const togglePlaying = useCallback(() => {
    // While buffering the player reports playing=false, but the learner sees
    // a spinner meaning "playing, just loading", so a tap should pause.
    if (status.playing || isWaiting) {
      hasUserPausedRef.current = true;
      player.pause();
      return;
    }
    hasUserPausedRef.current = false;
    markPlayIntent();
    if (isFinished) {
      setIsFinished(false);
      player.seekTo(0).catch(() => { }).finally(() => player.play());
      return;
    }
    player.play();
  }, [player, status.playing, isFinished, isWaiting, markPlayIntent]);

  // Tapping a segment seeks the shared track — but only to a part already
  // reached. No skipping ahead of what's been played. Gated on furthestIndex
  // (not activeIndex) so replaying an earlier part doesn't affect what's
  // tappable — furthestIndex only ever moves forward.
  const handleSegmentPress = useCallback((segment, index) => {
    if (index > furthestIndex) return;
    hasUserPausedRef.current = false;
    markPlayIntent();
    setIsFinished(false);
    pendingSeekIdRef.current = segment.id;
    setActiveSegmentId(segment.id);
    // Scroll right away instead of waiting for status.currentTime to catch
    // up with the seek — that lag is what made tapping between segments feel
    // glitchy.
    const layout = layoutsRef.current[segment.id];
    if (layout) {
      const viewportHeight = viewportHeightRef.current || windowHeight;
      const targetY = layout.y + (layout.height / 2) - (viewportHeight / 2);
      scrollRef.current?.scrollTo({ y: Math.max(0, targetY), animated: true });
    }
    player.seekTo(segment.start).catch(() => { }).finally(() => player.play());
  }, [player, furthestIndex, windowHeight, markPlayIntent]);

  // Restarts playback from the very top — progress already unlocked (which
  // segments are tappable) is left alone, only the audio position and scroll
  // reset, so it reads as "replay from the start" rather than "start over".
  const handleRestart = useCallback(() => {
    hasUserPausedRef.current = false;
    markPlayIntent();
    setIsFinished(false);
    const firstId = segments[0]?.id ?? null;
    pendingSeekIdRef.current = firstId;
    setActiveSegmentId(firstId);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    player.seekTo(0).catch(() => { }).finally(() => player.play());
  }, [player, segments, markPlayIntent]);

  return (
    <View style={{ flex: 1 }}>
      {/* Only shown when the local download didn't finish in time and we
          fell back to playing straight off the network — a hint that a
          network hiccup is more likely to affect this lesson than usual. */}
      {isStreaming && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: sc(10),
            left: sc(10),
            zIndex: 10,
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.card,
            borderRadius: ws(12),
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: sc(8),
            paddingVertical: sc(5),
          }}
        >
          <MaterialCommunityIcons name="cloud-download-outline" size={sc(12)} color={colors.text} />
          <Text style={{ marginLeft: ws(4), fontSize: sc(10), fontFamily: 'Quicksand-Bold', color: colors.text }}>
            Streaming
          </Text>
        </View>
      )}

      {/* Floating controls — sit outside the ScrollView so they stay put at
          the top-right corner no matter how far the learner has scrolled. */}
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', top: sc(10), right: sc(10), zIndex: 10, flexDirection: 'row', gap: sc(8) }}
      >
        <Pressable
          onPress={handleRestart}
          style={({ pressed }) => [
            {
              width: sc(40),
              height: sc(40),
              borderRadius: sc(20),
              backgroundColor: colors.card,
              borderWidth: 2,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: ws(2) },
              shadowOpacity: 0.15,
              shadowRadius: ws(4),
              elevation: 4,
            },
            { transform: [{ translateY: pressed ? 2 : 0 }], borderBottomWidth: pressed ? 2 : 4 },
          ]}
        >
          <MaterialCommunityIcons name="restart" size={sc(20)} color={colors.text} />
        </Pressable>
        <Pressable
          onPress={() => setShowAudioSettings(true)}
          style={({ pressed }) => [
            {
              width: sc(40),
              height: sc(40),
              borderRadius: sc(20),
              backgroundColor: colors.card,
              borderWidth: 2,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: ws(2) },
              shadowOpacity: 0.15,
              shadowRadius: ws(4),
              elevation: 4,
            },
            { transform: [{ translateY: pressed ? 2 : 0 }], borderBottomWidth: pressed ? 2 : 4 },
          ]}
        >
          <MaterialCommunityIcons name="tune-vertical" size={sc(20)} color={colors.text} />
        </Pressable>
        <Pressable
          onPress={toggleMusicMuted}
          style={({ pressed }) => [
            {
              width: sc(40),
              height: sc(40),
              borderRadius: sc(20),
              backgroundColor: musicMuted ? colors.card : Colors.primary,
              borderWidth: 2,
              borderColor: musicMuted ? colors.border : Colors.primaryshadow,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: ws(2) },
              shadowOpacity: 0.15,
              shadowRadius: ws(4),
              elevation: 4,
            },
            { transform: [{ translateY: pressed ? 2 : 0 }], borderBottomWidth: pressed ? 2 : 4 },
          ]}
        >
          <MaterialCommunityIcons
            name={musicMuted ? 'music-note-off' : 'music-note'}
            size={sc(20)}
            color={musicMuted ? colors.text : Colors.white}
          />
        </Pressable>
        <Pressable
          onPress={togglePlaying}
          style={({ pressed }) => [
            {
              width: sc(40),
              height: sc(40),
              borderRadius: sc(20),
              backgroundColor: (status.playing || (isWaiting && !isStalled)) ? Colors.primary : colors.card,
              borderWidth: 2,
              borderColor: (status.playing || (isWaiting && !isStalled)) ? Colors.primaryshadow : colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: ws(2) },
              shadowOpacity: 0.15,
              shadowRadius: ws(4),
              elevation: 4,
            },
            { transform: [{ translateY: pressed ? 2 : 0 }], borderBottomWidth: pressed ? 2 : 4 },
          ]}
        >
          {isWaiting && !isStalled ? (
            <ActivityIndicator size="small" color={Colors.white} />
          ) : (
            <MaterialCommunityIcons
              name={status.playing ? 'pause' : 'play'}
              size={sc(20)}
              color={status.playing ? Colors.white : colors.text}
            />
          )}
        </Pressable>
      </View>

      <Modal
        visible={showAudioSettings}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAudioSettings(false)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: sc(24) }}
          onPress={() => setShowAudioSettings(false)}
        >
          <Pressable
            onPress={() => {}}
            style={{
              width: '100%',
              maxWidth: ws(340),
              backgroundColor: colors.card,
              borderRadius: ws(20),
              borderWidth: 2,
              borderColor: colors.border,
              padding: sc(20),
            }}
          >
            <Text style={{ fontFamily: 'Quicksand-Bold', fontSize: sc(18), color: colors.text, marginBottom: sc(16) }}>
              Audio Levels
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: sc(8) }}>
              <Text style={{ fontFamily: 'Quicksand-Bold', fontSize: sc(14), color: colors.text }}>Narrator</Text>
              <Text style={{ fontFamily: 'Quicksand', fontSize: sc(14), color: colors.text }}>
                {Math.round(narratorVolume * 100)}%
              </Text>
            </View>
            <VolumeSlider
              value={narratorVolume}
              onChange={handleNarratorVolumeChange}
              onChangeComplete={handleNarratorVolumeCommit}
              activeColor={Colors.primary}
              trackColor={colors.border}
            />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: sc(20), marginBottom: sc(8) }}>
              <Text style={{ fontFamily: 'Quicksand-Bold', fontSize: sc(14), color: colors.text }}>Background Music</Text>
              <Text style={{ fontFamily: 'Quicksand', fontSize: sc(14), color: colors.text }}>
                {Math.round(musicVolume * 100)}%
              </Text>
            </View>
            <VolumeSlider
              value={musicVolume}
              onChange={handleMusicVolumeChange}
              onChangeComplete={handleMusicVolumeCommit}
              activeColor={Colors.primary}
              trackColor={colors.border}
            />

            <Pressable
              onPress={handleResetAudioLevels}
              style={({ pressed }) => [
                {
                  marginTop: sc(24),
                  backgroundColor: 'transparent',
                  borderRadius: ws(12),
                  borderWidth: 2,
                  borderColor: colors.border,
                  paddingVertical: sc(11),
                  alignItems: 'center',
                  opacity: pressed ? 0.6 : 1,
                },
                { transform: [{ translateY: pressed ? 2 : 0 }], borderBottomWidth: pressed ? 0 : 2 },
              ]}
            >
              <Text style={{ fontFamily: 'Quicksand-Bold', fontSize: sc(14), color: colors.text }}>
                Reset to Default
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setShowAudioSettings(false)}
              style={({ pressed }) => [
                {
                  marginTop: sc(10),
                  backgroundColor: Colors.primary,
                  borderRadius: ws(12),
                  paddingVertical: sc(12),
                  alignItems: 'center',
                  borderBottomWidth: pressed ? 0 : 3,
                  borderBottomColor: Colors.primaryshadow,
                  transform: [{ translateY: pressed ? 2 : 0 }],
                },
              ]}
            >
              <Text style={{ fontFamily: 'Quicksand-Bold', fontSize: sc(15), color: Colors.white }}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: sc(60), paddingBottom: sc(96) }}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={32}
        onLayout={(e) => {
          viewportHeightRef.current = e.nativeEvent.layout.height;
        }}
      >
        {segments.map((segment, index) => {
          const isActive = activeSegmentId === segment.id;
          const reached = index <= furthestIndex;
          return (
            <Animated.View
              key={segment.id}
              style={{ opacity: getOpacityValue(segment.id, reached ? 1 : 0), marginBottom: sc(28) }}
              onLayout={(e) => {
                // Measured here (the direct, stacked ScrollView child) so y is
                // relative to the scroll content itself — measuring the nested
                // TouchableOpacity instead gave y relative to *this* wrapper,
                // i.e. always ~0, which is what broke the scroll math.
                layoutsRef.current[segment.id] = {
                  y: e.nativeEvent.layout.y,
                  height: e.nativeEvent.layout.height,
                };
              }}
            >
              <TouchableOpacity
                activeOpacity={reached ? 0.85 : 1}
                disabled={!reached}
                onPress={() => handleSegmentPress(segment, index)}
              >
                {!!segment.imageUrl && (
                  <RemoteImage
                    uri={segment.imageUrl}
                    color={colors.text}
                    backgroundColor={colors.card}
                    style={{
                      width: '100%',
                      aspectRatio: 4 / 3,
                      borderRadius: ws(16),
                      marginBottom: sc(12),
                      backgroundColor: colors.card,
                    }}
                  />
                )}
                {!!segment.emphasisText && (
                  <Text style={{
                    fontFamily: 'Quicksand-Bold',
                    fontSize: sc(26),
                    lineHeight: sc(32),
                    color: isActive ? Colors.primary : colors.text,
                    marginBottom: sc(6),
                  }}>
                    {segment.emphasisText}
                  </Text>
                )}
                {!!segment.text && (
                  <Text style={{
                    fontFamily: isActive ? 'Quicksand-Bold' : 'Quicksand',
                    fontSize: sc(17),
                    lineHeight: sc(26),
                    color: isActive ? Colors.primary : colors.text,
                    backgroundColor: isActive ? Colors.primary + '12' : 'transparent',
                    borderRadius: ws(10),
                    padding: isActive ? sc(8) : 0,
                  }}>
                    {segment.text}
                  </Text>
                )}
              </TouchableOpacity>
            </Animated.View>
          );
        })}
      </ScrollView>

      {isWaiting && !isStalled && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: sc(96),
            alignSelf: 'center',
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.card,
            borderRadius: ws(20),
            borderWidth: 2,
            borderColor: colors.border,
            paddingHorizontal: sc(16),
            paddingVertical: sc(10),
            gap: sc(8),
            shadowColor: '#000',
            shadowOffset: { width: 0, height: ws(2) },
            shadowOpacity: 0.15,
            shadowRadius: ws(6),
            elevation: 6,
          }}
        >
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={{ fontFamily: 'Quicksand-Bold', fontSize: sc(13), color: colors.text }}>
            Loading lesson…
          </Text>
        </View>
      )}

      {isStalled && (
        <View
          style={{
            position: 'absolute',
            bottom: sc(96),
            left: sc(16),
            right: sc(16),
            backgroundColor: Colors.red,
            borderRadius: ws(14),
            padding: sc(14),
            flexDirection: 'row',
            alignItems: 'center',
            gap: sc(10),
            shadowColor: '#000',
            shadowOffset: { width: 0, height: ws(2) },
            shadowOpacity: 0.2,
            shadowRadius: ws(6),
            elevation: 6,
          }}
        >
          <MaterialCommunityIcons name="wifi-alert" size={sc(20)} color={Colors.white} />
          <Text style={{ flex: 1, color: Colors.white, fontFamily: 'Quicksand-Bold', fontSize: sc(13) }}>
            Playback stalled — check your connection
          </Text>
          <Pressable
            onPress={handleManualRetry}
            style={({ pressed }) => [
              { backgroundColor: Colors.white, borderRadius: ws(10), paddingHorizontal: sc(14), paddingVertical: sc(8) },
              { transform: [{ translateY: pressed ? 2 : 0 }] },
            ]}
          >
            <Text style={{ color: Colors.red, fontFamily: 'Quicksand-Bold', fontSize: sc(13) }}>Retry</Text>
          </Pressable>
        </View>
      )}

      <View style={{ position: 'absolute', bottom: 0, width: '100%' }}>
        <PrimaryButton
          txtc={Colors.white}
          bgc={isFinished ? Colors.primary : Colors.grey}
          borderc={isFinished ? Colors.primaryshadow : Colors.grey}
          message="CONTINUE"
          onprs={handleNext}
          disabled={!isFinished}
          marginHoriz={2}
        />
      </View>
    </View>
  );
}
