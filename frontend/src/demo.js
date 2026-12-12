import { SKIP_THRESHOLD } from "./playback.js";

// Built with `vite --mode demo`: every API call is answered in the browser with
// fictional data, so the static site needs no backend, Spotify app, or secrets.
export const DEMO = import.meta.env.MODE === "demo";

const CONNECTED_KEY = "sortify_demo_connected";
const PROFILE = { id: "demo-listener", display_name: "Demo Listener" };

// IDs are deliberately not 22-character Spotify IDs, so TrackArtwork never
// looks up cover art on Spotify.
const SONGS = [
  { id: "demo-paper-lanterns", name: "Paper Lanterns", artist: "The Quiet Arcade", durationMs: 204000 },
  { id: "demo-glass-harbor", name: "Glass Harbor", artist: "Mira Vale", durationMs: 227000 },
  { id: "demo-slow-orbit", name: "Slow Orbit", artist: "Neon Tide", durationMs: 178000 },
  { id: "demo-static-bloom", name: "Static Bloom", artist: "Hollow Pines", durationMs: 192000 },
  { id: "demo-northbound", name: "Northbound", artist: "June Atlas", durationMs: 205000 },
  { id: "demo-velvet-signal", name: "Velvet Signal", artist: "The Quiet Arcade", durationMs: 236000 },
  { id: "demo-cinder-road", name: "Cinder Road", artist: "Ola Brightwater", durationMs: 214000 },
  { id: "demo-low-tide-radio", name: "Low Tide Radio", artist: "Mira Vale", durationMs: 199000 },
];

// [song index, fraction played], oldest first.
const HISTORY = [
  [1, 0.12], [0, 0.97], [3, 0.2], [4, 1], [1, 0.31], [2, 1], [5, 0.4], [6, 0.88],
  [3, 0.08], [7, 1], [1, 0.22], [0, 0.45], [4, 0.92], [5, 1], [3, 0.35], [2, 0.99],
  [1, 0.18], [6, 1], [5, 0.27], [7, 0.81], [0, 1], [1, 0.9], [3, 0.6],
];

// Simulated playback loop: [song index, start ms, ms where the listener moves on].
const QUEUE = [
  [1, 40000, 70000],
  [2, 100000, 178000],
  [3, 0, 25000],
  [4, 130000, 205000],
  [0, 20000, 60000],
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
  const hour = 60 * 60 * 1000;
  const now = Date.now();
  return HISTORY.map(([index, fraction], position) => {
    const song = SONGS[index];
    return classify({
      id: crypto.randomUUID(),
      trackId: song.id,
      trackName: song.name,
      artistName: song.artist,
      durationMs: song.durationMs,
      progressMs: Math.round(song.durationMs * fraction),
      classificationReason: "switched_before_threshold",
      timestamp: new Date(now - (HISTORY.length - position) * 3 * hour).toISOString(),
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
          album: { images: [] },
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
