export const SKIP_THRESHOLD = 0.55;
export const THRESHOLD_PERCENT = Math.round(SKIP_THRESHOLD * 100);
export const ACTIVE_POLL_MS = 5000;
export const IDLE_POLL_MS = 60000;

export function formatMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "--:--";
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function isSpotifyArtworkUrl(url) {
  return typeof url === "string" && url.length <= 256 &&
    /^https:\/\/(?:i\.scdn\.co|mosaic\.scdn\.co|image-cdn-(?:ak|fa)\.spotifycdn\.com)\/image\/[a-zA-Z0-9_-]+$/.test(url);
}

export function trackMetadata(item, { preferLargeArtwork = false } = {}) {
  const images = item?.album?.images;
  const isValidArtwork = ({ url }) => isSpotifyArtworkUrl(url);
  const artwork = preferLargeArtwork
    ? images?.find(isValidArtwork)
    : images?.findLast(isValidArtwork);
  return {
    artistName: item?.artists?.[0]?.name?.slice(0, 500) || undefined,
    artworkUrl: artwork?.url,
  };
}

export function playbackSnapshot(data) {
  if (!data?.item?.id || !data.item.duration_ms) return null;
  return {
    listenId: crypto.randomUUID(),
    observedAt: new Date().toISOString(),
    id: data.item.id,
    name: data.item.name || "Unknown track",
    ...trackMetadata(data.item),
    durationMs: data.item.duration_ms,
    progressMs: data.progress_ms || 0,
  };
}

export function listeningEvent(snapshot, reason) {
  const progressMs = Math.min(snapshot.progressMs, snapshot.durationMs);
  return {
    id: snapshot.listenId,
    trackId: snapshot.id,
    trackName: snapshot.name,
    artistName: snapshot.artistName,
    artworkUrl: snapshot.artworkUrl,
    durationMs: snapshot.durationMs,
    progressMs,
    timestamp: snapshot.observedAt,
    classificationReason:
      reason ||
      (progressMs / snapshot.durationMs >= SKIP_THRESHOLD
        ? "switched_after_threshold"
        : "switched_before_threshold"),
  };
}
