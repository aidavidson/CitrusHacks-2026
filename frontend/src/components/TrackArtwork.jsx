import { useEffect, useRef, useState } from "react";
import { isSpotifyArtworkUrl } from "../playback.js";

const coverLookups = new Map();

function lookupCover(trackId) {
  if (coverLookups.has(trackId)) return coverLookups.get(trackId);

  const endpoint = new URL("https://open.spotify.com/oembed");
  endpoint.searchParams.set("url", `https://open.spotify.com/track/${trackId}`);
  const result = fetch(endpoint, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  }).then(async (response) => {
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Spotify artwork lookup failed.");
    const { thumbnail_url: url } = await response.json();
    return isSpotifyArtworkUrl(url) ? url : null;
  }).catch(() => {
    if (coverLookups.get(trackId) === result) coverLookups.delete(trackId);
    return null;
  });

  if (coverLookups.size >= 256) coverLookups.delete(coverLookups.keys().next().value);
  coverLookups.set(trackId, result);
  return result;
}

export function TrackArtwork({ url, trackId, name, size = 48, lazy = false }) {
  const target = useRef(null);
  const [failedUrls, setFailedUrls] = useState([]);
  const [fallback, setFallback] = useState(null);
  const primary = url && !failedUrls.includes(url) ? url : null;
  const fallbackUrl = fallback?.trackId === trackId ? fallback?.url : null;
  const source = primary || (!failedUrls.includes(fallbackUrl) ? fallbackUrl : null);

  useEffect(() => {
    if (primary || !/^[a-zA-Z0-9]{22}$/.test(trackId ?? "")) return;

    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || !active) return;
      observer.disconnect();
      lookupCover(trackId).then((cover) => {
        if (active) setFallback({ trackId, url: cover });
      });
    });
    observer.observe(target.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [trackId, primary]);

  return (
    <span ref={target} className="track-artwork" style={{ "--art-size": `${size}px` }}>
      <span aria-hidden="true">♫</span>
      {source && (
        <img
          src={source}
          alt={`Cover art for ${name}`}
          width={size}
          height={size}
          loading={lazy ? "lazy" : "eager"}
          decoding="async"
          onError={() => setFailedUrls((failed) => [...failed, source])}
        />
      )}
    </span>
  );
}
