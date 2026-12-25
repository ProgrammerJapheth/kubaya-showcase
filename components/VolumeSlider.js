import React, { useCallback, useRef } from 'react';
import { View, PanResponder, StyleSheet } from 'react-native';
import { ws } from '../utils/responsive';

const TRACK_HEIGHT = ws(6);
const THUMB_SIZE = ws(20);

// No native slider library is installed in this project (adding one would
// need a native rebuild), so this is a small self-contained PanResponder
// drag control instead of @react-native-community/slider.
export default function VolumeSlider({ value, onChange, onChangeComplete, activeColor, trackColor }) {
  const trackRef = useRef(null);
  const trackLayoutRef = useRef({ x: 0, width: 1 });
  const valueRef = useRef(value);
  valueRef.current = value;

  const updateFromPageX = useCallback((pageX) => {
    const { x, width } = trackLayoutRef.current;
    const next = Math.min(Math.max((pageX - x) / width, 0), 1);
    onChange(next);
  }, [onChange]);

  const measureTrack = useCallback(() => {
    trackRef.current?.measureInWindow((x, _y, width) => {
      trackLayoutRef.current = { x, width };
    });
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => updateFromPageX(e.nativeEvent.pageX),
      onPanResponderMove: (e) => updateFromPageX(e.nativeEvent.pageX),
      onPanResponderRelease: () => onChangeComplete?.(valueRef.current),
      onPanResponderTerminate: () => onChangeComplete?.(valueRef.current),
    })
  ).current;

  return (
    <View
      ref={trackRef}
      onLayout={measureTrack}
      hitSlop={{ top: ws(14), bottom: ws(14) }}
      style={[styles.track, { backgroundColor: trackColor }]}
      {...panResponder.panHandlers}
    >
      <View style={[styles.fill, { width: `${value * 100}%`, backgroundColor: activeColor }]} />
      <View
        pointerEvents="none"
        style={[
          styles.thumb,
          { backgroundColor: activeColor, left: `${value * 100}%`, marginLeft: -THUMB_SIZE / 2 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    width: '100%',
  },
  fill: {
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    position: 'absolute',
    left: 0,
    top: 0,
  },
  thumb: {
    position: 'absolute',
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    top: (TRACK_HEIGHT - THUMB_SIZE) / 2,
  },
});
