import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebaseConfig';

// Shared fetch-and-cache for the /lessons content collection. Before this,
// LessonsSlider, CupsScreen, and LessonScreen each ran their own
// getDocs(collection(db, 'lessons')) on every app open — at N lessons ×
// thousands of daily users that's the app's single biggest read cost.
// Content changes rarely (only when new lessons ship via the CMS), so a
// TTL cache is safe: new lessons appear within CACHE_TTL_MS at worst.
const CACHE_KEY = 'lessonsCache.v1';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Session-lifetime memory cache + in-flight dedupe: several screens call
// getLessons() near-simultaneously on cold start; only one Firestore fetch
// (or one AsyncStorage read) should ever result.
let memoryCache = null;
let inFlight = null;

export async function getLessons({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    if (memoryCache) return memoryCache;
    try {
      const raw = await AsyncStorage.getItem(CACHE_KEY);
      if (raw) {
        const { lessons, cachedAt } = JSON.parse(raw);
        if (Array.isArray(lessons) && lessons.length > 0 && Date.now() - cachedAt < CACHE_TTL_MS) {
          memoryCache = lessons;
          return lessons;
        }
      }
    } catch {
      // Corrupt cache entry — fall through to a fresh fetch.
    }
  }

  if (!inFlight) {
    inFlight = (async () => {
      try {
        const snapshot = await getDocs(collection(db, 'lessons'));
        const lessons = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        memoryCache = lessons;
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ lessons, cachedAt: Date.now() })).catch(() => {});
        return lessons;
      } finally {
        inFlight = null;
      }
    })();
  }
  return inFlight;
}
