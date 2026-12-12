import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { createFrontend } from "./frontend.js";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createStore } from "./store.js";
import { loadConfig } from "./config.js";

const dir = mkdtempSync(path.join(tmpdir(), "sortify-browser-"));
const store = createStore({ dataDir: dir });
const config = loadConfig({ SPOTIFY_CLIENT_ID: "a".repeat(32) });
const hostileName = '<img src=x onerror="window.injected=true">';
const legacyTrackId = "d".repeat(22);
const archivedTrackId = "e".repeat(22);
const artworkUrl = "https://image-cdn-ak.spotifycdn.com/image/test_cover";
const archivedArtworkUrl = "https://image-cdn-fa.spotifycdn.com/image/archived_cover";
let current = { id: "a".repeat(22), name: hostileName, progress: 54999 };
let rateLimited = false;
let playbackCalls = 0;
const fetchImpl = async (url) => {
  if (url.endsWith("/api/token"))
    return Response.json({
      access_token: "test-token",
      refresh_token: "test-refresh",
      expires_in: 3600,
    });
  if (url.endsWith("/me"))
    return Response.json({
      id: "new-browser-user",
      display_name: "New listener",
    });
  if (url.includes("/me/player/recently-played?")) {
    return Response.json({
      items: [{
        track: {
          id: legacyTrackId,
          artists: [{ name: "Recovered artist" }],
          album: { images: [{ url: artworkUrl }] },
        },
      }],
    });
  }
  playbackCalls++;
  if (rateLimited)
    return Response.json({}, { status: 429, headers: { "Retry-After": "20" } });
  return Response.json({
    is_playing: current.isPlaying ?? true,
    progress_ms: current.progress,
    item: {
      id: current.id,
      name: current.name,
      duration_ms: 100000,
      artists: [{ name: "Test artist" }],
      album: { images: [{ url: artworkUrl }] },
    },
  });
};
const server = createServer();
const development = process.env.SORTIFY_BROWSER_DEV === "1";
const frontend = await createFrontend(server, development);
server.on(
  "request",
  createApp({
    config,
    store,
    fetchImpl,
    development,
    frontend: frontend.middleware,
  }),
);
server.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
config.origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const id = randomBytes(32).toString("base64url");
  await store.putSession(id, {
    userId: "browser-user",
    profile: { id: "browser-user", display_name: "Test listener" },
    csrf: "browser-csrf",
    expires: Date.now() + 600000,
    tokens: {
      accessToken: "test-access",
      refreshToken: "test-refresh",
      expiresAt: Date.now() + 3600000,
    },
  });
  await context.addCookies([
    {
      name: "sortify_session",
      value: id,
      url: config.origin,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await context.newPage();
  let previewLookups = 0;
  await page.route("https://open.spotify.com/oembed?**", async (route) => {
    const request = new URL(route.request().url());
    const trackUrl = request.searchParams.get("url");
    assert.ok([
      `https://open.spotify.com/track/${legacyTrackId}`,
      `https://open.spotify.com/track/${archivedTrackId}`,
    ].includes(trackUrl));
    assert.equal(route.request().headers().authorization, undefined);
    const archived = trackUrl.endsWith(archivedTrackId);
    if (archived) previewLookups++;
    await route.fulfill({
      json: { thumbnail_url: archived ? archivedArtworkUrl : artworkUrl },
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  for (const coverUrl of [artworkUrl, archivedArtworkUrl]) {
    await page.route(coverUrl, (route) =>
      route.fulfill({ path: "frontend/assets/sortify-logo.webp", contentType: "image/webp" }),
    );
  }
  const errors = [];
  const cspErrors = [];
  const viteMessages = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.text().includes("[vite]")) viteMessages.push(message.text());
    if (
      message.type() === "error" &&
      /content security policy|violates.*directive/i.test(message.text())
    )
      cspErrors.push(message.text());
  });
  await page.clock.install();
  await page.route("https://sortify-navigation.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<a href="${config.origin}/">Open Sortify</a>`,
    }),
  );
  await page.goto("https://sortify-navigation.test/");
  const navigation = page.waitForResponse(`${config.origin}/`);
  await page.getByRole("link", { name: "Open Sortify" }).click();
  const navigationResponse = await navigation;
  assert.equal(navigationResponse.status(), 200);
  assert.equal(navigationResponse.request().isNavigationRequest(), true);
  await page
    .locator("#now-playing-title")
    .filter({ hasText: hostileName })
    .waitFor();
  assert.equal(await page.locator("#songs-played-value").textContent(), "0");
  const nowPlaying = page.getByRole("region", { name: "Now playing", exact: true });
  await nowPlaying.getByText("How Sortify counts a skip", { exact: true }).click();
  await nowPlaying.getByText(/Below 55% counts as skipped/).waitFor();
  await nowPlaying.getByText("How Sortify counts a skip", { exact: true }).click();
  const progress = page.getByRole("progressbar", { name: "Spotify playback position" });
  const initialProgress = Number(await progress.getAttribute("aria-valuenow"));
  const initialCalls = playbackCalls;
  await page.clock.runFor(2000);
  assert.ok(Number(await progress.getAttribute("aria-valuenow")) > initialProgress);
  assert.equal(playbackCalls, initialCalls);
  assert.match(await nowPlaying.locator("#threshold-notice").textContent(), /Completion threshold/);
  if (development) {
    assert.ok(viteMessages.includes("[vite] connected."));
    assert.ok(await page.locator("script[nonce]").count() > 0);
    const backendSource = fileURLToPath(new URL("./store.js", import.meta.url));
    const privateSource = await context.request.get(`${config.origin}/@fs/${backendSource}`);
    assert.equal(privateSource.status(), 403);
  }
  await page.waitForFunction(
    () => document.querySelector(".dashboard-hero-image")?.naturalWidth > 0,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });

  let failSave = true;
  await page.route("**/api/listens", async (route) => {
    if (route.request().method() === "POST" && failSave) {
      failSave = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: '{"error":"Test failure"}',
      });
    } else await route.continue();
  });
  current = { id: "b".repeat(22), name: "Second track", progress: 55000 };
  const failedSave = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/listens") && response.status() === 500,
  );
  await page.clock.fastForward(5100);
  await failedSave;
  await page.getByRole("alert").filter({ hasText: "Couldn’t save the last listen" }).waitFor();
  await page.clock.fastForward(5100);
  await page.waitForFunction(
    () => document.getElementById("songs-played-value")?.textContent === "1",
  );
  assert.equal(await page.locator("#songs-skipped-value").textContent(), "1");
  assert.equal(await page.locator(".artist-row .artist-name").textContent(), hostileName);
  assert.equal(await page.locator(".artist-row .artist-name img").count(), 0);
  await page.locator(".artist-row").getByText("Test artist").waitFor();
  await page.waitForFunction(() => document.querySelector(".artist-row img")?.naturalWidth > 0);
  await page.getByText(/Saved .* as skipped \(54.9% highest observed position\)/).waitFor();
  await page.getByText("Threshold reached. This listen qualifies as completed.").waitFor();
  assert.equal(await page.evaluate(() => Boolean(window.injected)), false);

  current = { id: "c".repeat(22), name: "Third track", progress: 1000, isPlaying: false };
  await page.clock.fastForward(5100);
  await page.waitForFunction(
    () => document.getElementById("songs-played-value")?.textContent === "2",
  );
  assert.equal(await page.locator("#songs-skipped-value").textContent(), "1");
  await page.clock.runFor(2000);
  assert.equal(await progress.getAttribute("aria-valuenow"), "1");
  assert.equal(await nowPlaying.locator("#now-playing-current-time").textContent(), "0:01");
  await page.reload();
  await page.waitForFunction(
    () => document.getElementById("songs-played-value")?.textContent === "2",
  );
  assert.deepEqual(
    (await store.getListens("browser-user")).map((event) => event.classification),
    ["skipped", "completed"],
  );
  const storedKeys = await page.evaluate(() => Object.keys(localStorage));
  assert.ok(!storedKeys.includes("spotify_tokens"));
  assert.ok(!storedKeys.includes("sortify_sessions"));
  assert.equal(
    await page.evaluate(() => document.cookie.includes("sortify_session")),
    false,
  );
  rateLimited = true;
  const limited = page.waitForResponse((response) => response.status() === 429);
  await page.clock.fastForward(5100);
  await limited;
  await page
    .getByRole("alert")
    .filter({ hasText: "Spotify rate limit hit" })
    .waitFor();
  const callsBeforeCooldown = playbackCalls;
  rateLimited = false;
  await page.clock.fastForward(10000);
  assert.equal(playbackCalls, callsBeforeCooldown);
  await page.clock.fastForward(10500);
  await page.waitForFunction(
    () => !document.getElementById("rate-limit-warning"),
  );
  assert.equal(playbackCalls, callsBeforeCooldown + 1);
  await page.getByRole("link", { name: "View all songs" }).click();
  await page.getByRole("heading", { name: "All songs", exact: true }).waitFor();
  assert.equal(await page.locator(".dashboard-nav [aria-current=page]").textContent(), "All songs");
  assert.equal(await page.evaluate(() => document.activeElement.id), "all-songs");
  assert.equal(await page.locator(".all-songs tbody tr").count(), 2);
  const completedRow = page.getByRole("row").filter({ hasText: "Second track" });
  assert.deepEqual(await completedRow.locator("td").allTextContents(), ["1", "0"]);
  await page.reload();
  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await page.getByRole("heading", { name: "Most Skipped Songs" }).waitFor();
  await page.goBack();
  await page.getByRole("heading", { name: "All songs", exact: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.goForward();
  await page.getByRole("heading", { name: "Listening dashboard" }).waitFor();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "All songs" }).click();
  await page.getByRole("heading", { name: "All songs", exact: true }).waitFor();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Dashboard" }).click();
  await page.getByRole("heading", { name: "Listening dashboard" }).waitFor();
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.screenshot({
      path: path.join(tmpdir(), `sortify-dashboard-${viewport.width}.png`),
      fullPage: true,
      animations: "disabled",
    });
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.locator("#landing-page:not(.is-hidden)").waitFor();
  assert.equal(await page.locator("#dashboard-page").count(), 0);
  assert.equal(await store.getSession(id), null);
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 320, height: 640 },
  ]) {
    await page.setViewportSize(viewport);
    const landing = page.locator("#landing-page");
    const card = await landing.boundingBox();
    assert.ok(card.height > card.width);
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= viewport.width);
    await landing.screenshot({ path: path.join(tmpdir(), `sortify-sign-in-${viewport.width}.png`) });
  }
  await page.route("https://accounts.spotify.com/authorize?**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "Spotify authorization test",
    }),
  );
  await page.getByRole("button", { name: "Connect Your Spotify" }).click();
  await page.waitForURL("https://accounts.spotify.com/authorize?**");
  const authorization = new URL(page.url());
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  await page.goto(
    `${config.origin}/auth/callback?code=test-code&state=${authorization.searchParams.get("state")}`,
  );
  await page.getByText("New listener", { exact: true }).waitFor();
  assert.equal(await page.locator("#songs-played-value").textContent(), "0");
  await store.addListen("new-browser-user", {
    id: "legacy-listen",
    trackId: legacyTrackId,
    trackName: "Older track",
    timestamp: new Date().toISOString(),
    classification: "skipped",
  });
  await store.addListen("new-browser-user", {
    id: "archived-listen",
    trackId: archivedTrackId,
    trackName: "Archived track",
    timestamp: new Date().toISOString(),
    classification: "skipped",
  });
  await page.reload();
  const oldTrack = page.locator(".artist-row").filter({ hasText: "Older track" });
  await oldTrack.getByText("Recovered artist").waitFor();
  await oldTrack.getByRole("img", { name: "Cover art for Older track" }).waitFor();
  const archivedTrack = page.getByRole("img", { name: "Cover art for Archived track" });
  await archivedTrack.waitFor();
  assert.ok(await archivedTrack.evaluate((img) => img.decode().then(() => img.naturalWidth)));
  await page.getByRole("link", { name: "View all songs" }).click();
  const oldHistory = page.getByRole("row").filter({ hasText: "Older track" });
  await oldHistory.getByRole("img", { name: "Cover art for Older track" }).waitFor();
  await page.getByRole("row").filter({ hasText: "Archived track" })
    .getByRole("img", { name: "Cover art for Archived track" }).waitFor();
  assert.equal(previewLookups, 1);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.locator("#landing-page").waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(cspErrors, []);
  console.log(
    "Browser checks passed: OAuth, persistence, metadata, skip threshold, retry, cooldown, safe rendering, navigation, account isolation, desktop/mobile.",
  );
} finally {
  await browser?.close();
  await frontend.close();
  await new Promise((resolve) => server.close(resolve));
  await store.close();
  rmSync(dir, { recursive: true, force: true });
}
