import logo from "../../assets/sortify-logo.webp";
import { DEMO } from "../demo.js";

export function SpotifyConnect({ loading, busy, error, onConnect }) {
  return (
    <section className="hero-card landing-page" id="landing-page">
      <div className="hero-copy">
        <img className="landing-logo" src={logo} alt="Sortify logo, a stack of books" width="96" height="96" />
        <p className="eyebrow">Sortify</p>
        <h1>Sort your playlists.</h1>
        <p className="hero-text">
          See which Spotify songs you skip most and decide what to keep.
        </p>
        <div className="hero-actions">
          <button
            className="primary-button"
            id="login-button"
            disabled={loading || busy}
            onClick={onConnect}
          >
            {DEMO
              ? busy ? "Opening demo..." : "Try the Demo"
              : busy ? "Connecting..." : "Connect Your Spotify"}
          </button>
        </div>
        <p className="auth-status" id="auth-status" role="status">
          {error ||
            (loading
              ? "Loading your account..."
              : DEMO
                ? "This demo uses fictional listening data. No Spotify account needed."
                : "Play music in Spotify and keep Sortify open to track your listens.")}
        </p>
      </div>
    </section>
  );
}
