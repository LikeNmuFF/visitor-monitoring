<div align="center">

# Visitor Tracker

### Your web traffic, at a glance.

<img src="assets/readme-dashboard.gif" alt="Animated illustration of the Visitor Tracker dashboard showing live status, visitor counts, and a moving activity chart" width="800">

<p>
  A Windows desktop dashboard for watching visitor activity across your web apps.<br>
  See who is active, spot new visits, and keep an eye on traffic from the system tray.
</p>

**[Download the Windows installer](https://github.com/LikeNmuFF/visitor-monitoring/releases/latest)** · **[Quick start](#quick-start)** · **[Build from source](#build-from-source)**

</div>

---

## What it does

| | |
| --- | --- |
| **One dashboard, many apps** | Switch between individual web apps or see them together. |
| **Near-live updates** | Poll each stats endpoint on a configurable 2–300 second interval. |
| **Useful signals** | Track active visitors, today's views, unique visitors, top pages, recent visits, and a short activity history. |
| **Desktop presence** | See the active count in the tray tooltip and receive optional new-visitor notifications. Closing the window keeps the app in the tray. |
| **Try it first** | A built-in demo app shows the dashboard without an API endpoint. |
| **Launch Watch** | Mark the start of a launch or campaign, then follow views, observed visit events, peak active visitors, and the busiest path in a shareable recap. |
| **Desktop Widgets** | Keep Live Visitor Pulse and Top Pages floating right on your Windows desktop as draggable, translucent glass widgets with pin-on-top, theme sync, and tray toggles. |
| **Integration help** | Copy a framework-specific prompt from the app to help create a compatible stats endpoint. |


## Quick start

1. Download the **Windows x64 setup installer** from the [latest release](https://github.com/LikeNmuFF/visitor-monitoring/releases/latest).
2. Run the installer and open **Visitor Tracker**. The demo app is ready to explore.
3. Choose **Add Web App**, enter a name and the full URL of your stats endpoint, and add an API key if your endpoint requires a Bearer token.
4. Open **Preferences** to adjust polling and notifications.

The installer is currently unsigned, so Windows may display a publisher warning.

## Connect a web app

Visitor Tracker sends a `GET` request to the URL you provide. If you enter an API key, it sends it as `Authorization: Bearer <key>`. The endpoint should return JSON like this:

```json
{
  "active_visitors": 24,
  "today_views": 128,
  "unique_today": 86,
  "top_pages": [
    { "path": "/", "views": 55 },
    { "path": "/pricing", "views": 18 }
  ],
  "recent_visits": [
    {
      "id": "visit-123",
      "path": "/pricing",
      "referrer": "https://example.com",
      "country": "US",
      "device": "desktop",
      "timestamp": "2026-12-24T08:00:00Z"
    }
  ]
}
```

`active_visitors`, `today_views`, and `unique_today` are required. `top_pages` and `recent_visits` can be empty arrays. The app's **Agent Prompts** section can help you add this endpoint to an existing project.

> **Keep the endpoint private.** Validate the Bearer token on your server and return only the visitor data you intend to share. Saved API keys remain in the desktop app's local configuration.

## Build from source

On Windows, install Node.js, the Rust toolchain, and the native prerequisites for Tauri 2. Then run:

```powershell
npm ci
npm run dev
```

To produce a Windows setup installer:

```powershell
npm run build -- --bundles nsis
```

The installer appears in `src-tauri/target/release/bundle/nsis/`.

## Under the hood

The interface uses plain HTML, CSS, and JavaScript. Tauri 2 and Rust handle polling, local settings, tray behavior, and notifications. The animated banner above is a repository-hosted GIF, so it plays in GitHub's README renderer without scripts or an external animation service. To regenerate it, run `node scripts/generate-readme-banner.mjs`.
