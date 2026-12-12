import { SKIP_THRESHOLD } from "./playback.js";

// Built with `vite --mode demo`: every API call is answered in the browser with
// sample data, so the static site needs no backend, Spotify app, or secrets.
export const DEMO = import.meta.env.MODE === "demo";

const CONNECTED_KEY = "sortify_demo_connected";
const PROFILE = { id: "demo-listener", display_name: "Demo Listener" };

// Artwork is stored so TrackArtwork never needs a live Spotify lookup.
const SONGS = [
  { id: "0ac4un19caSCEa6ARXAw6P", name: "youwerestuckinseptember", artist: "Recuérdame", durationMs: 161425, art: "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e027939fa0bea5706d65e867e5e" },
  { id: "1zzHEh2LGcOu11NvsC2Ugc", name: "The Carelessness of Love", artist: "Arranged in April", durationMs: 223625, art: "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02db1f5077c0652de25696c26a" },
  { id: "2ShivrKJGM7xr4uXxcmiMc", name: "desire is the root of suffering", artist: "Recuérdame", durationMs: 186781, art: "https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e027939fa0bea5706d65e867e5e" },
  { id: "7fwv7JlA2Whh6cvbOsf4tW", name: "Knees", artist: "Hot Rod Circuit", durationMs: 177773, art: "https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02fcef28aa3a2948ed73d2d75c" },
  { id: "2AwQCMmMebbcOR5PvKotVq", name: "Floral & Fading", artist: "Pierce The Veil", durationMs: 262812, art: "https://image-cdn-ak.spotifycdn.com/image/ab6742d3000052b7609b850dd2fe1c9642c8f7ba" },
  { id: "7trZFY6J0ZfnZYUg3NIHot", name: "The Divine Zero", artist: "Pierce The Veil", durationMs: 248853, art: "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02feef5b9537d7b52555a42f17" },
];

// [song index, highest observed position in ms, timestamp], oldest first.
const HISTORY = [
  [0, 54060, "2026-10-18T03:39:08.303Z"],
  [1, 5347, "2026-10-18T03:39:16.574Z"],
  [2, 119, "2026-10-18T03:39:17.202Z"],
  [1, 215854, "2026-10-18T03:45:39.772Z"],
  [2, 58965, "2026-10-18T03:46:47.005Z"],
  [3, 66816, "2026-10-18T03:48:15.583Z"],
  [4, 193867, "2026-12-12T05:14:36.044Z"],
  [5, 212672, "2026-12-12T05:39:32.501Z"],
];

// Simulated playback loop: [song index, start ms, ms where the listener moves on].
const QUEUE = [
  [3, 40000, 70000],
  [5, 170000, 248853],
  [0, 0, 25000],
  [4, 190000, 262812],
  [1, 20000, 60000],
];

let listens = null;
let playbackStartedAt = null;

function isConnected() {
  if (new URLSearchParams(location.search).get("auth") === "demo") return true;
  try {
    return sessionStorage.getItem(CONNECTED_KEY) === "1";
  } catch {
    return false;
  }
}

function setConnected(connected) {
  try {
    if (connected) sessionStorage.setItem(CONNECTED_KEY, "1");
    else sessionStorage.removeItem(CONNECTED_KEY);
  } catch {
    /* Storage may be disabled. */
  }
}

// Mirrors the server's classification in backend/app.js.
function classify(event) {
  const percentPlayed = event.progressMs / event.durationMs;
  const classification = percentPlayed < SKIP_THRESHOLD ? "skipped" : "completed";
  return {
    ...event,
    classificationReason: event.classificationReason.startsWith("switched_")
      ? `switched_${classification === "skipped" ? "before" : "after"}_threshold`
      : event.classificationReason,
    percentPlayed,
    threshold: SKIP_THRESHOLD,
    thresholdReached: percentPlayed >= SKIP_THRESHOLD,
    classification,
  };
}

function seededListens() {
  return HISTORY.map(([index, progressMs, timestamp]) => {
    const song = SONGS[index];
    return classify({
      id: crypto.randomUUID(),
      trackId: song.id,
      trackName: song.name,
      artistName: song.artist,
      artworkUrl: song.art,
      durationMs: song.durationMs,
      progressMs,
      classificationReason: "switched_before_threshold",
      timestamp,
    });
  });
}

function currentlyPlaying() {
  playbackStartedAt ??= Date.now();
  const loop = QUEUE.reduce((total, [, start, end]) => total + end - start, 0);
  let elapsed = (Date.now() - playbackStartedAt) % loop;
  for (const [index, start, end] of QUEUE) {
    if (elapsed < end - start) {
      const song = SONGS[index];
      return {
        is_playing: true,
        progress_ms: start + elapsed,
        item: {
          id: song.id,
          name: song.name,
          duration_ms: song.durationMs,
          artists: [{ name: song.artist }],
          album: { images: [{ url: song.art }] },
        },
      };
    }
    elapsed -= end - start;
  }
  return null;
}

export async function demoRequest(path, { method = "GET", body } = {}) {
  await new Promise((resolve) => setTimeout(resolve, 120));
  switch (`${method} ${path}`) {
    case "GET /api/session": {
      const connected = isConnected();
      return {
        connected,
        profile: connected ? PROFILE : null,
        csrfToken: "demo",
        spotifyConfigured: true,
      };
    }
    case "GET /api/listens":
      listens ??= seededListens();
      return { listens };
    case "GET /api/spotify/me/player/recently-played":
      return { items: [] };
    case "GET /api/spotify/me/player/currently-playing":
      return currentlyPlaying();
    case "POST /api/listens": {
      listens ??= seededListens();
      const event = JSON.parse(body);
      const existing = listens.find((listen) => listen.id === event.id);
      if (existing) return existing;
      const saved = classify(event);
      listens = [...listens, saved];
      return saved;
    }
    case "POST /auth/login":
      setConnected(true);
      return { url: `${location.pathname}?auth=demo` };
    case "POST /auth/logout":
      setConnected(false);
      listens = null;
      playbackStartedAt = null;
      return null;
    default:
      throw new Error("That isn't available in the demo.");
  }
}
