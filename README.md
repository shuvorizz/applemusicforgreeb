# APPLE MUSIC FOR GREEB

A full-screen Spotify lyrics player with synced lyrics, playback controls and a liquid glass interface. Built with plain HTML, CSS and JavaScript, with no build step.

## Features

- Synced lyrics from [LRCLIB](https://lrclib.net), with plain lyrics as a fallback
- Play, pause, skip, seek, shuffle, repeat and volume
- Background colours taken from the album art
- Save songs to Liked Songs
- Plays in the browser, or follows playback on another device
- Phone layout, with a full screen button

## Requirements

- A Spotify Premium account
- A Spotify app from the [Developer Dashboard](https://developer.spotify.com/dashboard)

## Setup

1. Fork or clone this repository.
2. Create an app in the Spotify Developer Dashboard and select **Web API** and **Web Playback SDK**.
3. Copy its **Client ID** into `CLIENT_ID` at the top of `app.js`. No client secret is needed.
4. In the repository, open **Settings → Pages** and deploy from your main branch.
5. Add your GitHub Pages address as a **Redirect URI** in the Spotify app. It must match exactly, including the final slash:

   `https://YOUR-USERNAME.github.io/YOUR-REPO/`

6. Open that address and select **Connect with Spotify**.

Apps in Spotify’s Development Mode allow up to five users. Add each one under **User Management** in the dashboard.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| L | Show or hide lyrics |
| ← / → | Seek or change volume (with that slider selected) |
| Esc | Close the menu |

## Phones

In-browser playback may not work on every phone browser. If it doesn’t, play music in the Spotify app and the lyrics will follow. On iPhone, use **Share → Add to Home Screen** for full screen.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure |
| `style.css` | Layout and glass styling |
| `app.js` | Spotify login, playback and lyrics |

This project is not affiliated with Spotify.
