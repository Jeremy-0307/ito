# Ito

A local-first reader for saved social posts, YouTube Watch Later exports, and WhatsApp text archives. This beta starts empty. You provide the links and files.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run build
npm run personal
```

Open [your personal instance](http://127.0.0.1:4197) in your usual browser. The personal server takes a snapshot of the compiled interface at startup. Stop it with Ctrl+C and run the last two commands again to pick up changes.

For development, use `npm run dev` at [127.0.0.1:5173](http://127.0.0.1:5173). The two ports have separate browser storage. The development server can reload while the personal instance stays on the last version you started.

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

Thumbnail loading starts off. Enabling it requests video images from YouTube as items approach the viewport. Opening an original visits the source site. Ito has no account login, hosted database, live feed sync, or outbound message sending.

## Checks

```sh
npm test
npm run build
```

The tests cover source weighting, filters, ordering, duplicate links, missing channel IDs, URL validation and multiline chat parsing. Balance influences order. The first two entries favor different recent sources, and no source takes more than two consecutive slots while alternatives remain. This limits extreme weights. Entries from other eligible sources remain accessible as you scroll.
