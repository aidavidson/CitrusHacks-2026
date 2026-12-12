import { useEffect, useState } from "react";
import { ACTIVE_POLL_MS, SKIP_THRESHOLD, THRESHOLD_PERCENT, formatMs, trackMetadata } from "../playback.js";
import { TrackArtwork } from "./TrackArtwork.jsx";

function PlaybackProgress({ sample, duration }) {
  const { track, receivedAt } = sample;
  const observedProgress = Math.min(duration, Math.max(0, track.progress_ms ?? 0));
  const [estimate, setEstimate] = useState(null);
  const progress = estimate?.sample === sample ? estimate.progress : observedProgress;
  const percent = progress / duration * 100;

  useEffect(() => {
    if (!track.is_playing || observedProgress >= duration) return;

    let frame;
    function update(now) {
      const elapsed = Math.min(ACTIVE_POLL_MS, Math.max(0, now - receivedAt));
      const progress = Math.min(duration, observedProgress + elapsed);
      setEstimate({ sample, progress });
      if (elapsed < ACTIVE_POLL_MS && progress < duration) {
        frame = requestAnimationFrame(update);
      }
    }

    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [sample, track.is_playing, receivedAt, duration, observedProgress]);

  return (
    <div className="progress-block" style={{ "--threshold": `${THRESHOLD_PERCENT}%` }}>
      <div className="progress-line">
        <div
          className="progress-track"
          role="progressbar"
          aria-label="Spotify playback position"
          aria-valuenow={Math.round(percent)}
          aria-valuetext={`${formatMs(progress)} of ${formatMs(duration)}`}
        >
          <span id="now-playing-progress" style={{ width: `${percent}%` }} />
        </div>
        <span className="threshold-marker" aria-hidden="true" />
      </div>
      <div className="progress-time">
        <span id="now-playing-current-time">{formatMs(progress)}</span>
        <span className="threshold-label">{THRESHOLD_PERCENT}%</span>
        <span id="now-playing-duration">{formatMs(duration)}</span>
      </div>
    </div>
  );
}

export function NowPlaying({ sample, highestProgress }) {
  const item = sample?.track.item;
  const { artistName, artworkUrl } = trackMetadata(item, { preferLargeArtwork: true });
  const duration = item?.duration_ms || 0;
  const threshold = duration * SKIP_THRESHOLD;
  const reached = duration > 0 && highestProgress / duration >= SKIP_THRESHOLD;

  return (
    <section className="panel now-playing-card" aria-labelledby="now-playing-heading">
      <h2 id="now-playing-heading">Now playing</h2>
      <div className="now-playing-meta">
        <TrackArtwork url={artworkUrl} name={item?.name} size={240} />
        <div className="song-identity">
          <p className="artist-name" id="now-playing-title">{item?.name || "No active track"}</p>
          <p className="artist-meta" id="now-playing-artist">
            {item ? artistName || "Unknown artist" : "Start a song in Spotify."}
          </p>
        </div>
      </div>
      {duration > 0 && (
        <>
          <PlaybackProgress sample={sample} duration={duration} />
          <p id="threshold-notice" className="threshold-notice" role="status">
            {reached ? (
              <><span aria-hidden="true">✓ </span>Threshold reached. This listen qualifies as completed.</>
            ) : (
              <>Completion threshold: {THRESHOLD_PERCENT}% ({formatMs(threshold)}).</>
            )}
          </p>
        </>
      )}
      <details className="listening-rule">
        <summary>How Sortify counts a skip</summary>
        <p>
          When a song changes or playback ends, Sortify uses the highest position it observed.
          Below {THRESHOLD_PERCENT}% counts as skipped. At {THRESHOLD_PERCENT}% or above counts as completed.
          These are estimates. Seeking can affect the result, and Sortify only checks while this tab is visible.
        </p>
      </details>
    </section>
  );
}
