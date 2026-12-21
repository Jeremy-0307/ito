# Ito

Ito is a local web app for browsing saved posts, YouTube Watch Later links and conversation archives in one place. It runs in a browser on your computer. No extension or desktop installation is required.

## Open Ito on localhost

Use Node.js 24 and npm. From the project directory, run

```sh
npm ci
npm start
```

Open [Ito](http://127.0.0.1:4197/#feed) in your usual browser. Use the same address and browser profile each time to keep access to your imports and preferences. A new browser profile starts empty.

The Instagram, X, YouTube and WhatsApp icons open the original sites for current content. Ito’s local feed and conversation viewer use saved items. Signing in on another tab does not sync that account into Ito.

## Keep development separate

| Use | Command | Address |
| --- | --- | --- |
| Personal preview | `npm start` | [127.0.0.1:4197](http://127.0.0.1:4197/#feed) |
| Development | `npm run dev` | [127.0.0.1:5173](http://127.0.0.1:5173/) |

Each port has its own browser storage. The personal server takes a snapshot of the build at startup. Running the development server or rebuilding the project leaves that snapshot alone. Stop the personal server with Ctrl+C and run `npm start` again to update it. Use `npm run personal` to serve an existing build.

## Bring your own data

- Choose Import library to read UTF-8 CSV or JSON arrays. Select a video and channel file together or import each separately. A batch with an unreadable file leaves the library unchanged.
- Use the plus button to add an Instagram, YouTube, Reddit or X link. Use the filter in Balance to narrow the feed. With multiple active sources, dragging a slider redistributes the other shares.
- Choose the chat icon and import a WhatsApp text export without media. Ito reads common bracketed and dash-separated timestamps. Check the parsed conversation against your original if your locale uses a different format. Importing the same conversation name replaces its previous copy.
- Search titles, video tags, descriptions and channels. Use the bookmark button to keep a shortlist within your library.

| Import | Required fields | Optional fields |
| --- | --- | --- |
| Links | `url` | `title` |
| Watch Later | `video_id` or `Video ID` | `title`, `channel_id`, `duration_seconds`, `published_date`, `tags`, `availability`, `description` |
| Channels | `channel_id`, `channel` | |

The importer accepts up to 50 MB per file. Tags are JSON arrays. Descriptions are limited to the first 360 characters. Rows without a recognized link, video or channel are skipped. Links are deduplicated by URL. Channel identity comes from the ID. Videos without a channel remain searchable. Dates on entries refer to publication.

## What stays local

Imports go into IndexedDB, with preferences, bookmarks and opened-link history in local storage. Browser data is unencrypted application storage. Anyone using that browser profile can access it. Keep original exports outside the checkout. Clearing browser data or using Settings → Clear local data removes your local copy. Keep your original files as a backup.

Thumbnail loading starts off. Enabling it requests video images from YouTube as items approach the viewport. Opening an original visits the source site. The web app has no hosted database, background account sync or outbound messaging.

## Checks

```sh
npm test
npm run build
```

The library tests cover source weighting, filters, ordering, duplicate links, missing channel IDs, URL validation and multiline chat parsing. Balance influences order. The first two entries favor different recent sources, and no source takes more than two consecutive slots while alternatives remain. This limits extreme weights. Entries from other eligible sources remain accessible as you scroll.

## Earlier experiment

The [tab reader experiment](docs/tab-reader.md) uses a separate build and storage. The localhost app works independently of it.
