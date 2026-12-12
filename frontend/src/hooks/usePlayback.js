import { useEffect, useState } from "react";
import { apiRequest } from "../api.js";
import {
  ACTIVE_POLL_MS,
  IDLE_POLL_MS,
  listeningEvent,
  playbackSnapshot,
} from "../playback.js";

export function usePlayback({ enabled, csrfToken, onSaved, onError }) {
  const [sample, setSample] = useState(null);
  const track = sample?.track;
  const [warning, setWarning] = useState("");
  const [highestProgress, setHighestProgress] = useState(0);
  const [checked, setChecked] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [lastSaved, setLastSaved] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let previous = null;
    let pendingSave = null;
    let timer;
    let inFlight = false;
    let nextPollAt = 0;
    let interval = ACTIVE_POLL_MS;

    async function savePrevious() {
      const saved = await apiRequest("/api/listens", {
        method: "POST",
        csrfToken,
        signal: controller.signal,
        body: JSON.stringify(pendingSave),
      });
      if (!controller.signal.aborted) {
        onSaved(saved);
        setLastSaved(saved);
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (!controller.signal.aborted && !document.hidden) {
        timer = setTimeout(poll, Math.max(0, nextPollAt - Date.now()));
      }
    }

    async function poll() {
      if (controller.signal.aborted || document.hidden || inFlight) return;
      inFlight = true;
      let delay = interval;
      let saving = false;
      try {
        const data = await apiRequest(
          "/api/spotify/me/player/currently-playing",
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const current = playbackSnapshot(data);
        if (!pendingSave && previous && (!data || (current && previous.id !== current.id))) {
          pendingSave = listeningEvent(previous, data ? undefined : "playback_stopped");
          previous = null;
        }
        setSample(data ? { track: data, receivedAt: performance.now() } : null);
        setChecked(true);
        setHighestProgress(
          current && previous?.id === current.id
            ? Math.max(previous.progressMs, current.progressMs)
            : current?.progressMs ?? 0,
        );
        if (pendingSave) {
          saving = true;
          await savePrevious();
          pendingSave = null;
        }
        if (!data) {
          interval = IDLE_POLL_MS;
        } else if (current) {
          interval = ACTIVE_POLL_MS;
          if (previous?.id === current.id) {
            previous = {
              ...current,
              listenId: previous.listenId,
              artistName: current.artistName ?? previous.artistName,
              artworkUrl: current.artworkUrl ?? previous.artworkUrl,
              progressMs: Math.max(previous.progressMs, current.progressMs),
            };
          } else {
            previous = current;
          }
        }
        if (controller.signal.aborted) return;
        setWarning("");
        delay = interval;
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure.status === 401) {
          onError(failure);
        } else if (failure.status === 429) {
          const seconds = failure.retryAfterSeconds;
          delay = seconds * 1000;
          setWarning(
            saving
              ? `Save delayed. Retrying in ${seconds} seconds.`
              : `Spotify rate limit hit. Retrying in ${seconds} seconds.`,
          );
        } else {
          if (saving) delay = ACTIVE_POLL_MS;
          setWarning(saving
            ? "Couldn’t save the last listen. Keep this tab open and Sortify will retry shortly."
            : "Couldn’t check Spotify playback. Sortify will retry automatically.");
        }
      } finally {
        inFlight = false;
        nextPollAt = Date.now() + delay;
        schedule();
      }
    }

    function visibilityChanged() {
      setHidden(document.hidden);
      clearTimeout(timer);
      if (!document.hidden) schedule();
    }
    setSample(null);
    setWarning("");
    setHighestProgress(0);
    setChecked(false);
    setHidden(document.hidden);
    setLastSaved(null);
    document.addEventListener("visibilitychange", visibilityChanged);
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [enabled, csrfToken, onSaved, onError]);

  const status = !enabled ? "Tracking paused"
    : hidden ? "Tracking paused while this tab is hidden"
    : warning ? "Waiting to retry"
    : !checked ? "Checking Spotify playback"
    : !track?.item ? "Waiting for Spotify playback"
    : track.is_playing ? "Tracking playback" : "Spotify playback paused";

  return {
    track: enabled ? track : null,
    sample: enabled ? sample : null,
    warning: enabled ? warning : "",
    highestProgress,
    lastSaved: enabled ? lastSaved : null,
    status,
  };
}
