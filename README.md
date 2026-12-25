# Kubaya — code showcase

Kubaya is a beginner Amharic learning app, live on Google Play.
It is built with React Native and Expo.

> **Note:** this repository is a small selection of files from a private app.
> It will not run by itself. Files it imports (Firebase setup, the backend
> config, lesson data, music, images, theme) are left out on purpose.

## Screenshots

<!-- Add screenshots here, for example: ![Ocean screen](docs/ocean.png) -->

| Ocean (cups) | Speaking lesson | Basics lesson | Tracing |
| --- | --- | --- | --- |
| _screenshot_ | _screenshot_ | _screenshot_ | _screenshot_ |

## Demo video

<!-- Paste the link to the demo video here -->
_Demo video link_

## What the main files do

| File | What it does |
| --- | --- |
| `screens/CupsScreen.js` | The ocean. Learners earn cups, and sea animals appear in an animated ocean as they progress, in tiers. Draws waves, animals and labels with Skia and Reanimated. It can also show a friend's ocean. [CHECK: wording of how cups and animals are unlocked] |
| `components/SpeechLesson.js` | Speaking lesson. Records the learner saying an Amharic sentence, sends the recording to the app's speech-to-text server, and checks the result. [CHECK: which speech-to-text service the server uses] |
| `utils/speechMatch.js` | Forgiving check of what the learner said. Amharic has letters that sound the same (ሀ/ሐ/ኀ/ኸ, ሰ/ሠ, አ/ዐ, ጸ/ፀ), so it treats those as equal and allows a small slip, so a correct sentence is not marked wrong. |
| `utils/tracingCheck.js` | Letter tracing check. Draws the Amharic letter off-screen, turns it into a grid of "ink" cells, and scores the learner's finger strokes against it, even while the guide letter is hidden. |
| `components/BasicsVoiceoverLesson.js` | Narrated "Basics" lesson: a voiceover with pictures, quiet background music, and separate volume controls for the narrator and the music. |
| `components/VolumeSlider.js` | Simple drag slider used for those volume controls. |
| `components/RemoteImage.js` | Shows an online image with a loading spinner and an icon if it fails, and loads upcoming images early so they appear fast. |
| `components/PrimaryButton.js` | The app's main button. |
| `utils/responsive.js` | Sizing helpers so layouts designed for a phone also fit iPad and Mac windows. |
| `utils/Colors.js` | The app's colour palette. |
| `utils/formatNumber.js` | Shortens big numbers (1234 → "1.2K"). |

## What was changed for this showcase

- The app's website address in `RemoteImage.js` was replaced with a placeholder.
- Nothing else in the code was changed.

## Credits

- **AI tools:** Claude Code, GitHub Copilot and ChatGPT helped with writing and debugging code. [CHECK: describe how you used each one]
- **Animal pictures:** made with Canva (not included in this repository).
- **Main libraries:** React Native, Expo (expo-audio, expo-asset, expo-linear-gradient,
  @expo/vector-icons), @shopify/react-native-skia, react-native-reanimated,
  react-native-svg, react-native-waves, @shopify/flash-list, React Navigation,
  Firebase (Auth and Firestore), @react-native-async-storage/async-storage.
