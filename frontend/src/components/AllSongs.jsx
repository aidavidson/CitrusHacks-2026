import { TrackArtwork } from "./TrackArtwork.jsx";

export function AllSongs({ songs }) {
  return (
    <section className="panel all-songs" aria-labelledby="all-songs-title">
      <div className="panel-heading">
        <h2 id="all-songs-title">Listening history</h2>
        <a className="songs-link" href="#dashboard">Back to dashboard</a>
      </div>
      {songs.length === 0 ? (
        <p className="empty-state">Play a song in Spotify to start building your listening history.</p>
      ) : (
        <table>
          <thead>
            <tr><th scope="col">Song</th><th scope="col">Listens</th><th scope="col">Skips</th></tr>
          </thead>
          <tbody>
            {songs.map((song) => (
              <tr key={song.id}>
                <th scope="row">
                  <div className="history-song">
                    <TrackArtwork url={song.artwork} trackId={song.id} name={song.name} size={40} lazy />
                    <div className="song-identity">
                      <span className="artist-name">{song.name}</span>
                      {song.artist && <div className="artist-meta">{song.artist}</div>}
                    </div>
                  </div>
                </th>
                <td>{song.listens}</td>
                <td>{song.skips}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
