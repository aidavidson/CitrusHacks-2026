import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { DEMO } from "../demo.js";
import { trackMetadata } from "../playback.js";
import { AllSongs } from "./AllSongs.jsx";
import { DashboardHeader } from "./DashboardHeader.jsx";
import { ListeningSummary } from "./ListeningSummary.jsx";
import { MostSkippedSongs } from "./MostSkippedSongs.jsx";
import { NowPlaying } from "./NowPlaying.jsx";

function subscribeToPage(onChange) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function isAllSongsPage() {
  return window.location.hash === "#all-songs";
}

function summarizeSongs(listens, recentTracks, currentId, currentArtist, currentArtwork) {
  const counts = new Map();
  for (const listen of listens) {
    const recent = recentTracks.get(listen.trackId);
    const song = counts.get(listen.trackId) ?? {
      id: listen.trackId,
      name: listen.trackName,
      artist: recent?.artistName,
      artwork: recent?.artworkUrl,
      listens: 0,
      skips: 0,
    };
    song.name = listen.trackName;
    if (listen.artistName) song.artist = listen.artistName;
    if (listen.artworkUrl) song.artwork = listen.artworkUrl;
    song.listens++;
    if (listen.classification === "skipped") song.skips++;
    counts.set(song.id, song);
  }
  const playing = counts.get(currentId);
  if (playing) {
    playing.artist = currentArtist ?? playing.artist;
    playing.artwork = currentArtwork ?? playing.artwork;
  }
  return [...counts.values()].sort((a, b) => b.skips - a.skips || a.name.localeCompare(b.name));
}

export function Dashboard({ profile, listens, recentTracks, playback, warning, busy, onDisconnect }) {
  const showAll = useSyncExternalStore(subscribeToPage, isAllSongsPage);
  const currentId = playback.track?.item?.id;
  const { artistName, artworkUrl } = trackMetadata(playback.track?.item);
  const songs = useMemo(
    () => summarizeSongs(listens, recentTracks, currentId, artistName, artworkUrl),
    [listens, recentTracks, currentId, artistName, artworkUrl],
  );
  const title = useRef(null);
  const previousPage = useRef(showAll);
  useEffect(() => {
    if (previousPage.current !== showAll) {
      title.current.focus();
      previousPage.current = showAll;
    }
  }, [showAll]);

  const lastSaved = playback.lastSaved;
  const savedLabel = lastSaved?.classification === "skipped" ? "skipped" : "completed";
  // Floor the displayed result so a skip just below 55% isn't shown as 55%.
  const savedPercent = lastSaved &&
    Math.floor(lastSaved.progressMs * 1000 / lastSaved.durationMs) / 10;
  return (
    <section className="dashboard-page" id="dashboard-page">
      <DashboardHeader profile={profile} busy={busy} onSignOut={onDisconnect} />
      <nav className="dashboard-nav" aria-label="Main navigation">
        <a href="#dashboard" aria-current={!showAll ? "page" : undefined}>Dashboard</a>
        <a href="#all-songs" aria-current={showAll ? "page" : undefined}>All songs</a>
      </nav>
      <h1 className="view-title" id={showAll ? "all-songs" : "dashboard"} ref={title} tabIndex={-1}>
        {showAll ? "All songs" : "Listening Dashboard"}
      </h1>
      <div className="tracking-status">
        {DEMO && <p className="save-status">Demo mode: sample listening history and simulated playback. No Spotify account is used.</p>}
        <p role="status"><span aria-hidden="true">●</span> {playback.status}</p>
        <p role="status" className="save-status">
          {lastSaved && <><span aria-hidden="true">✓ </span>Saved “{lastSaved.trackName}” as {savedLabel} ({savedPercent}% highest observed position).</>}
        </p>
        {warning && <p className="tracking-warning" id="rate-limit-warning" role="alert">{warning}</p>}
      </div>
      {showAll ? (
        <AllSongs songs={songs} />
      ) : (
        <>
          <ListeningSummary listens={listens} />
          <section className="dashboard-grid" aria-label="Skipped songs and playback">
            <MostSkippedSongs songs={songs} hasListens={listens.length > 0} />
            <NowPlaying sample={playback.sample} highestProgress={playback.highestProgress} />
          </section>
        </>
      )}
    </section>
  );
}
