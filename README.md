# Kubaya — code showcase

Kubaya is a beginner Amharic learning app, live on Google Play.
It is built with React Native and Expo.

- Website: https://kubayalearning.com
- Google Play: https://play.google.com/store/apps/details?id=com.japhethhirpa.kubayaapp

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
| `screens/CupsScreen.js` | The ocean. Each lesson earns cups and gives a random sea animal from the learner's current level. There are 5 levels, and a new one opens every 1,000 cups. Draws the waves, animals and labels with Skia and Reanimated. It can also show a friend's ocean. |
| `components/SpeechLesson.js` | Speaking lesson. Records the learner saying an Amharic sentence, sends the recording to the app's server, which uses Google Cloud Speech-to-Text, and checks the result. |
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

- **AI tools:** GitHub Copilot and ChatGPT helped me code in 2025 and early 2026,
  including the ocean animation. From June 2026 I used Claude Code for new
  features, bug fixes, security review, and the speech and tracing code.
  I designed the app, tested it, checked AI changes and decided what went live.
- **Animal pictures:** made with Canva (not included in this repository).
- **Main libraries:** React Native, Expo (expo-audio, expo-asset, expo-linear-gradient,
  @expo/vector-icons), @shopify/react-native-skia, react-native-reanimated,
  react-native-svg, react-native-waves, @shopify/flash-list, React Navigation,
  Firebase (Auth and Firestore), @react-native-async-storage/async-storage.
