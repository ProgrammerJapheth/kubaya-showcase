import React, { useEffect, useRef, useState } from "react";
import {
    View,
    Text,
    TouchableOpacity,
    Pressable,
    ActivityIndicator,
    Animated,
    useWindowDimensions,
} from "react-native";
import { makeSc, ws } from '../utils/responsive';
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "@react-navigation/native";
import {
    useAudioRecorder,
    AudioModule,
    setAudioModeAsync,
    useAudioRecorderState,
    useAudioPlayer,
    useAudioPlayerStatus,
    IOSOutputFormat,
    AudioQuality,
} from "expo-audio";
import * as FileSystemLegacy from "expo-file-system/legacy";
import { SvgXml } from "react-native-svg";
import Colors from "../utils/Colors";
import PrimaryButton from "./PrimaryButton";
import { SPEECH_API_URL, backendAuthHeaders } from "../utils/backendConfig";


const RECORDING_OPTIONS = {
    android: {
        extension: ".m4a",
        outputFormat: "mpeg4",
        audioEncoder: "aac",
        audioSource: "voice_recognition",
        sampleRate: 16000,
        numberOfChannels: 1,
        bitRate: 256000,
    },
    ios: {
        extension: ".m4a",
        // Must be the 4-character code 'aac ' (trailing space). With "aac",
        // iOS can't create the recorder, expo-audio falls back to an empty one
        // with no file URL, and reading its state crashes the app as soon as
        // the speaking lesson opens.
        outputFormat: IOSOutputFormat.MPEG4AAC,
        audioQuality: AudioQuality.MAX,
        sampleRate: 16000,
        numberOfChannels: 1,
        // iOS's AAC encoder rejects bitrates this high for 16 kHz mono;
        // 32 kbps is in range and plenty for speech.
        bitRate: 32000,
        linearPCMBitDepth: 16,
        linearPCMIsBigEndian: false,
        linearPCMIsFloat: false,
    },
    web: {},
    isMeteringEnabled: false,
};

const SpeechLesson = ({ sentence, onPlay, soundActive, disabled, onResult, avatarUri, translation, phonetic, speechCorrect, onContinue, skipped, onSkip }) => {
    const { colors } = useTheme();
    const { width: windowWidth } = useWindowDimensions();
    const sc = makeSc(windowWidth);

    const audioRecorder = useAudioRecorder(RECORDING_OPTIONS);
    const recorderState = useAudioRecorderState(audioRecorder);

    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);
    const [transcript, setTranscript] = useState("");
    const [initError, setInitError] = useState(null);
    const [recordingUri, setRecordingUri] = useState(null);

    const player = useAudioPlayer(recordingUri);
    const playerStatus = useAudioPlayerStatus(player);
    const micPulse = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        let isMounted = true;
        (async () => {
            try {
                const status = await AudioModule.requestRecordingPermissionsAsync();
                if (!status.granted) {
                    if (isMounted) setInitError("Microphone permission denied. Please enable it in Settings.");
                    return;
                }
                await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false });
            } catch (e) {
                if (isMounted) setInitError("Audio setup failed: " + (e?.message || "Unknown error"));
            }
        })();
        return () => { isMounted = false; };
    }, []);

    // Leaving the slide mid-recording (skip, continue, exit) must hand the
    // audio session back to playback: on iOS a session left in record mode
    // plays every later sound in the app noticeably quieter.
    const recorderRef = useRef(audioRecorder);
    recorderRef.current = audioRecorder;
    useEffect(() => () => {
        try { if (recorderRef.current?.isRecording) recorderRef.current.stop().catch(() => {}); } catch {}
        setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false }).catch(() => {});
    }, []);

    useEffect(() => {
        let anim;
        if (recorderState.isRecording) {
            anim = Animated.loop(
                Animated.sequence([
                    Animated.timing(micPulse, { toValue: 1.22, duration: 500, useNativeDriver: true }),
                    Animated.timing(micPulse, { toValue: 1, duration: 500, useNativeDriver: true }),
                ])
            );
            anim.start();
        } else {
            micPulse.setValue(1);
        }
        return () => anim?.stop();
    }, [recorderState.isRecording]);

    const record = async () => {
        try {
            setError(null);
            setTranscript("");
            setRecordingUri(null);
            if (recorderState.isRecording) await audioRecorder.stop();
            if (recorderState.isPrepared) await audioRecorder.release();
            await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true, shouldRouteThroughEarpiece: false });
            await new Promise(res => setTimeout(res, 300));
            await audioRecorder.prepareToRecordAsync();
            audioRecorder.record();
        } catch (e) {
            setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false }).catch(() => {});
            setError("Failed to start recording: " + e.message);
        }
    };

    const stopRecording = async () => {
        try {
            await audioRecorder.stop();
            await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false });
            let uri = null;
            let attempts = 0;
            while (!uri && attempts < 15) {
                uri = audioRecorder.uri;
                if (!uri) await new Promise(res => setTimeout(res, 200));
                attempts++;
            }
            if (!uri) { setError("Recording not saved. Please try again."); return; }
            setRecordingUri(uri);
        } catch (e) {
            setError("Failed to stop recording: " + e.message);
        }
    };

    const playRecording = async () => {
        if (!recordingUri || playerStatus.playing) return;
        try {
            await player.seekTo(0);
            player.play();
        } catch (e) {
            setError("Playback error: " + e.message);
        }
    };

    const checkSpeech = async () => {
        if (!recordingUri) { setError("No recording found. Please record first."); return; }
        try {
            setIsLoading(true);
            setError(null);
            setTranscript("");
            let base64 = null;
            let attempts = 0;
            while (attempts < 10 && !base64) {
                try {
                    base64 = await FileSystemLegacy.readAsStringAsync(recordingUri, {
                        encoding: FileSystemLegacy.EncodingType.Base64,
                    });
                } catch {
                    await new Promise(res => setTimeout(res, 300));
                }
                attempts++;
            }
            if (!base64) { setError("Could not read audio file. Please try again."); return; }
            const res = await fetch(SPEECH_API_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...(await backendAuthHeaders()) },
                body: JSON.stringify({ audio: base64, languageCode: "am-ET", alternativeLanguageCodes: ["en-US"], sentence: sentence || "" }),
            });
            const contentType = res.headers.get("content-type") || "";
            const text = await res.text();
            if (!res.ok || !contentType.includes("application/json")) {
                setError(`Server error (${res.status}). Please try again.`);
                return;
            }
            let data;
            try { data = JSON.parse(text); } catch { setError("Unexpected server response."); return; }
            if (data.error) { setError(data.error); return; }
            if (data.transcript && data.transcript.trim()) {
                setTranscript(data.transcript);
                onResult?.(data.transcript);
            } else {
                setError("No speech detected. Speak clearly and try again.");
                onResult?.("");
            }
        } catch (err) {
            setError(err.message || "Processing failed. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    if (initError) {
        return (
            <View style={{ alignItems: "center", paddingTop: ws(32) }}>
                <MaterialCommunityIcons name="microphone-off" size={ws(44)} color={Colors.red} style={{ marginBottom: ws(12) }} />
                <Text style={{ fontFamily: "Quicksand-Bold", color: Colors.red, textAlign: "center", marginBottom: ws(6), fontSize: ws(15) }}>
                    {initError}
                </Text>
                <Text style={{ fontFamily: "Quicksand", color: colors.text, textAlign: "center", opacity: 0.65 }}>
                    Please restart the app or check your permissions.
                </Text>
            </View>
        );
    }

    const isPlaying = playerStatus.playing;
    const isRecording = recorderState.isRecording;
    const hasFeedback = speechCorrect === true || (speechCorrect === false && transcript !== "");

    const avatarSize = sc(72);

    return (
        <View style={{ flex: 1 }}>
            {/* Badge header */}
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: sc(14) }}>
                <View style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: ws(6),
                    backgroundColor: Colors.primary + "18",
                    borderRadius: ws(20),
                    paddingHorizontal: ws(12),
                    paddingVertical: ws(5),
                    borderWidth: 1,
                    borderColor: Colors.primary + "45",
                }}>
                    <MaterialCommunityIcons name="microphone" size={ws(14)} color={Colors.primary} />
                    <Text style={{ fontFamily: "Quicksand-Bold", fontSize: sc(12), color: Colors.primary }}>Speaking</Text>
                </View>
            </View>

            {/* Question card: avatar + sentence + replay */}
            <View style={{
                backgroundColor: colors.card,
                borderRadius: ws(18),
                borderWidth: 2,
                borderBottomWidth: 5,
                borderColor: colors.border,
                padding: sc(16),
                marginBottom: sc(14),
                marginHorizontal: ws(2),
                flexDirection: "row",
                alignItems: "center",
                gap: sc(14),
            }}>
                {avatarUri && (
                    <View style={{
                        width: avatarSize,
                        height: avatarSize,
                        borderRadius: avatarSize / 2,
                        overflow: "hidden",
                        borderWidth: 2,
                        borderColor: colors.border,
                        backgroundColor: colors.background,
                        flexShrink: 0,
                        alignItems: "center",
                        justifyContent: "center",
                    }}>
                        <SvgXml xml={avatarUri} width={avatarSize * 1.15} height={avatarSize * 1.15} />
                    </View>
                )}
                <View style={{ flex: 1, gap: sc(8) }}>
                    <Text style={{
                        fontFamily: "Quicksand-Bold",
                        fontSize: sc(20),
                        color: soundActive ? Colors.primary : colors.text,
                        lineHeight: sc(28),
                    }}>
                        {sentence}
                    </Text>
                    {phonetic ? (
                        <Text style={{ fontFamily: "Quicksand", fontSize: sc(13), color: Colors.blue, opacity: 0.8 }}>
                            /{phonetic}/
                        </Text>
                    ) : null}
                    <Pressable
                        onPress={() => onPlay?.()}
                        style={({ pressed }) => [{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: sc(8),
                            alignSelf: "flex-start",
                            backgroundColor: soundActive ? Colors.primary + "18" : colors.background,
                            borderRadius: ws(30),
                            paddingVertical: sc(6),
                            paddingHorizontal: sc(10),
                            borderWidth: 1,
                            borderColor: soundActive ? Colors.primary + "55" : colors.border,
                            borderBottomWidth: pressed ? 0 : 1,
                            transform: [{ translateY: pressed ? 2 : 0 }],
                        }]}
                    >
                        <View style={{
                            width: sc(30),
                            height: sc(30),
                            borderRadius: sc(15),
                            backgroundColor: soundActive ? Colors.primary : Colors.primary + "18",
                            alignItems: "center",
                            justifyContent: "center",
                        }}>
                            <MaterialCommunityIcons
                                name={soundActive ? "pause" : "volume-high"}
                                size={sc(15)}
                                color={soundActive ? Colors.pureWhite : Colors.primary}
                            />
                        </View>
                        <Text style={{
                            fontFamily: "Quicksand-Bold",
                            fontSize: sc(12),
                            color: soundActive ? Colors.primary : colors.text,
                            opacity: soundActive ? 1 : 0.55,
                        }}>
                            {soundActive ? "Playing..." : "Tap to replay"}
                        </Text>
                    </Pressable>
                </View>
            </View>

            {/* Mic interaction card */}
            {!skipped && (
            <View style={{
                borderWidth: 2,
                borderColor: isRecording ? Colors.red + "55" : colors.border,
                borderRadius: ws(16),
                backgroundColor: isRecording ? Colors.red + "08" : colors.card,
                padding: sc(16),
                marginHorizontal: ws(2),
                marginBottom: sc(12),
                alignItems: "center",
                gap: sc(10),
            }}>
                <Animated.View style={{ transform: [{ scale: micPulse }] }}>
                    <Pressable
                        onPress={isRecording ? stopRecording : record}
                        disabled={isLoading || disabled}
                        style={({ pressed }) => [{
                            width: sc(96),
                            height: sc(96),
                            borderRadius: sc(48),
                            backgroundColor: isRecording ? Colors.red : Colors.primary,
                            alignItems: "center",
                            justifyContent: "center",
                            borderWidth: 4,
                            borderColor: isRecording ? Colors.red + "55" : Colors.primary + "55",
                            borderBottomWidth: pressed ? 2 : 4,
                            transform: [{ translateY: pressed ? 2 : 0 }],
                        }]}
                    >
                        <MaterialCommunityIcons
                            name={isRecording ? "stop" : "microphone"}
                            size={sc(42)}
                            color={Colors.pureWhite}
                        />
                    </Pressable>
                </Animated.View>

                <Text style={{
                    fontFamily: "Quicksand",
                    fontSize: sc(13),
                    color: isRecording ? Colors.red : colors.text,
                    opacity: isRecording ? 1 : 0.6,
                    textAlign: "center",
                }}>
                    {isRecording
                        ? "Recording… tap to stop"
                        : recordingUri
                            ? "Recording ready — replay or check"
                            : "Tap the mic to start speaking"}
                </Text>

                {recordingUri && !isRecording && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: sc(10) }}>
                        <Pressable
                            onPress={playRecording}
                            disabled={isPlaying}
                            style={({ pressed }) => [{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: ws(6),
                                paddingHorizontal: sc(16),
                                paddingVertical: sc(9),
                                borderRadius: ws(22),
                                borderWidth: 2,
                                borderColor: Colors.primary,
                                opacity: isPlaying ? 0.55 : 1,
                                borderBottomWidth: pressed ? 1 : 2,
                                transform: [{ translateY: pressed ? 2 : 0 }],
                            }]}
                        >
                            <MaterialCommunityIcons name="play-circle-outline" size={sc(18)} color={Colors.primary} />
                            <Text style={{ fontFamily: "Quicksand", fontSize: sc(13), color: Colors.primary }}>
                                {isPlaying ? "Playing…" : "Replay"}
                            </Text>
                        </Pressable>
                        <Pressable
                            onPress={checkSpeech}
                            disabled={isLoading || speechCorrect === true}
                            style={({ pressed }) => [{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: ws(6),
                                backgroundColor: Colors.primary,
                                paddingHorizontal: sc(20),
                                paddingVertical: sc(9),
                                borderRadius: ws(22),
                                opacity: (isLoading || speechCorrect === true) ? 0.5 : 1,
                                transform: [{ translateY: pressed ? 2 : 0 }],
                            }]}
                        >
                            {isLoading
                                ? <ActivityIndicator size="small" color={Colors.pureWhite} />
                                : <MaterialCommunityIcons name="check" size={sc(18)} color={Colors.pureWhite} />
                            }
                            <Text style={{ fontFamily: "Quicksand-Bold", color: Colors.pureWhite, fontSize: sc(13) }}>
                                {isLoading ? "Checking…" : "Check"}
                            </Text>
                        </Pressable>
                    </View>
                )}

                {transcript !== "" && !isRecording && (
                    <View style={{
                        borderRadius: ws(14),
                        borderWidth: 1,
                        borderColor: Colors.primary + "30",
                        backgroundColor: Colors.primary + "10",
                        paddingHorizontal: sc(16),
                        paddingVertical: sc(10),
                        alignItems: "center",
                        width: "100%",
                    }}>
                        <Text style={{ fontFamily: "Quicksand", fontSize: sc(12), color: colors.text, opacity: 0.55, marginBottom: ws(3) }}>
                            You said:
                        </Text>
                        <Text style={{ fontFamily: "Quicksand-Bold", fontSize: sc(18), color: Colors.primary, textAlign: "center" }}>
                            {transcript}
                        </Text>
                    </View>
                )}

                {error && (
                    <View style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: ws(7),
                        borderRadius: ws(12),
                        borderWidth: 1,
                        borderColor: Colors.red + "35",
                        backgroundColor: Colors.red + "12",
                        paddingHorizontal: sc(12),
                        paddingVertical: sc(9),
                        width: "100%",
                    }}>
                        <MaterialCommunityIcons name="alert-circle-outline" size={sc(15)} color={Colors.red} />
                        <Text style={{ fontFamily: "Quicksand", fontSize: sc(13), color: Colors.red, flex: 1 }}>{error}</Text>
                    </View>
                )}
            </View>
            )}

            {/* Skip option */}
            {speechCorrect !== true && !skipped && (
                <TouchableOpacity
                    onPress={onSkip}
                    disabled={isLoading || isRecording}
                    style={{ alignSelf: "center", marginBottom: sc(12), opacity: (isLoading || isRecording) ? 0.4 : 0.7 }}
                >
                    <Text style={{ fontFamily: "Quicksand-Bold", fontSize: sc(13), color: colors.text, textDecorationLine: "underline" }}>
                        Skip · no cups for this one
                    </Text>
                </TouchableOpacity>
            )}

            {/* Skipped card */}
            {skipped && (
                <View style={{
                    marginHorizontal: ws(2),
                    marginBottom: sc(10),
                    borderRadius: ws(14),
                    borderWidth: 2,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    paddingVertical: sc(10),
                    paddingHorizontal: sc(14),
                    flexDirection: "row",
                    alignItems: "center",
                    gap: sc(10),
                }}>
                    <MaterialCommunityIcons name="debug-step-over" size={sc(22)} color={colors.text} style={{ opacity: 0.6 }} />
                    <Text style={{
                        fontFamily: "Quicksand-Bold",
                        fontSize: sc(14),
                        color: colors.text,
                        opacity: 0.6,
                    }}>
                        Skipped — no cups earned
                    </Text>
                </View>
            )}

            {/* Feedback card */}
            {hasFeedback && !skipped && (
                <View style={{
                    marginHorizontal: ws(2),
                    marginBottom: sc(10),
                    borderRadius: ws(14),
                    borderWidth: 2,
                    borderColor: speechCorrect ? Colors.green : Colors.red,
                    backgroundColor: speechCorrect ? Colors.green + "15" : Colors.red + "15",
                    paddingVertical: sc(10),
                    paddingHorizontal: sc(14),
                    flexDirection: "row",
                    alignItems: "center",
                    gap: sc(10),
                }}>
                    <MaterialCommunityIcons
                        name={speechCorrect ? "check-circle" : "close-circle"}
                        size={sc(22)}
                        color={speechCorrect ? Colors.green : Colors.red}
                    />
                    <Text style={{
                        fontFamily: "Quicksand-Bold",
                        fontSize: sc(14),
                        color: speechCorrect ? Colors.green : Colors.red,
                    }}>
                        {speechCorrect ? "Correct!" : "Not quite — try again!"}
                    </Text>
                </View>
            )}

            <View style={{ height: ws(88) }} />

            {/* Bottom area */}
            <View style={{ position: "absolute", bottom: 0, width: "100%" }}>
                {speechCorrect === true && translation ? (
                    <>
                        {/* Divider bleeds to the true screen edges independently of the
                            box below — the box itself stays matched to the Continue
                            button's width so its rounded corners never expose a stray edge. */}
                        <View style={{ height: ws(2), backgroundColor: colors.border, marginHorizontal: ws(-16) }} />
                        <View style={{
                            backgroundColor: colors.card,
                            borderTopLeftRadius: ws(14),
                            borderTopRightRadius: ws(14),
                            paddingTop: sc(14),
                            paddingHorizontal: sc(14),
                            paddingBottom: ws(52),
                            marginBottom: ws(-40),
                            marginHorizontal: ws(2),
                            gap: ws(4),
                        }}>
                            <Text style={{ fontFamily: "Quicksand-Bold", fontSize: sc(12), color: colors.text, opacity: 0.55 }}>
                                Translation
                            </Text>
                            <Text style={{ fontFamily: "Quicksand", fontSize: sc(15), color: colors.text }} numberOfLines={3}>
                                {translation}
                            </Text>
                        </View>
                    </>
                ) : null}
                <PrimaryButton
                    txtc={Colors.white}
                    bgc={(speechCorrect || skipped) ? Colors.primary : Colors.grey}
                    borderc={(speechCorrect || skipped) ? Colors.primaryshadow : Colors.grey}
                    message="CONTINUE"
                    onprs={onContinue}
                    disabled={!speechCorrect && !skipped}
                    marginHoriz={2}
                />
            </View>
        </View>
    );
};

export default SpeechLesson;
