import logo from "../../assets/sortify-logo.webp";

export function DashboardHeader({ profile, busy, onSignOut }) {
  return (
    <header className="dashboard-topbar">
      <img
        className="dashboard-hero-image"
        src={logo}
        alt="Sortify logo, a stack of books"
        width="56"
        height="56"
      />
      <div className="dashboard-branding">
        <p className="sortify-title">Sortify</p>
        <p className="welcome-title">
          Welcome{" "}
          <span id="welcome-user-name">
            {profile?.display_name || profile?.id || "Spotify user"}
          </span>
        </p>
      </div>
      <button
        className="secondary-button sign-out-button"
        id="disconnect-button"
        disabled={busy}
        onClick={onSignOut}
      >
        {busy ? "Signing out..." : "Sign out"}
      </button>
    </header>
  );
}
