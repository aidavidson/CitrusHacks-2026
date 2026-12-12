import { TrackArtwork } from "./TrackArtwork.jsx";

export function MostSkippedSongs({ songs, hasListens }) {
  const skipped = songs.filter((song) => song.skips > 0);
  return (
    <article className="panel accent-panel">
      <div className="panel-heading">
        <h2>Most Skipped Songs</h2>
        <a className="songs-link" href="#all-songs">View all songs</a>
      </div>
      {skipped.length === 0 ? (
        <p className="empty-state">
          {hasListens ? "No skips recorded yet." : "Play a song in Spotify. Skips will appear here after Sortify records them."}
        </p>
      ) : (
        <ol className="artist-list" id="skipped-songs" role="list" tabIndex={0} aria-label="Skipped song rankings">
          {skipped.map((song, index) => (
            <li className="artist-row" key={song.id}>
              <span className="artist-rank" aria-hidden="true">{index + 1}</span>
              <TrackArtwork url={song.artwork} trackId={song.id} name={song.name} lazy />
              <div className="song-identity">
                <div className="artist-name">{song.name}</div>
                {song.artist && <div className="artist-meta">{song.artist}</div>}
              </div>
              <div className="artist-score">
                {song.skips} {song.skips === 1 ? "skip" : "skips"}
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
