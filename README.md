# Ito

Ito Live is a Chrome extension for your signed-in tabs. It combines loaded Instagram and X posts with YouTube Watch Later and keeps WhatsApp in a separate inbox. A standalone web app lets you browse saved files offline. The two builds use separate storage.

## Run Ito Live

Use Node.js 24 and npm.

```sh
npm ci
npm run test:live
```

1. Open Chrome’s extensions page at `chrome://extensions`. Enable Developer mode, click Load unpacked and select the generated `dist-live` directory. See [Chrome’s setup instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
2. Open [Instagram](https://www.instagram.com/), [X](https://x.com/home), [Watch Later](https://www.youtube.com/playlist?list=WL) and [WhatsApp Web](https://web.whatsapp.com/) in the same Chrome profile. Sign in on the original sites if needed.
3. Select Ito Live in the extensions menu. The side panel shows the number of posts available from each tab. Use Balance to filter or adjust the mix. The chat icon opens the inbox.
4. Keep the source tabs open. Visit or scroll them to load new content. To keep a personal test version stable while developing, load a separate copy of the entire `dist-live` folder. To update that copy, rebuild, replace it and reload the extension in Chrome.

### How live reading works

While Ito is visible, it checks the most recently used matching tab per service. It reads up to 50 distinct loaded posts per source every 15 seconds. It does not reload or scroll those tabs. Changes to a site’s layout, sleeping tabs or sign-in prompts can interrupt reading. If a source is empty, select it to check its tab.

The inbox checks visible WhatsApp Web chat names, times, unread indicators and short first-line previews every five seconds. Choosing a row asks WhatsApp Web to open the matching chat, which can mark it read. If the name is ambiguous, choose the chat in WhatsApp. Read full conversations and send replies there. Ito never sends messages.

### Access and storage

- The extension asks for the scripting permission and host access to the four domains in [its manifest](extension/manifest.json). Chrome grants access at the site level. Ito limits its readers to the two home timelines, Watch Later and the WhatsApp Web chat list. The launcher opens Ito. No background process collects posts.
- It uses the page elements the sites render. No passwords, cookies or API tokens are collected. The extension has no analytics or hosted database. Displaying images requests media from the source image servers. You can turn off YouTube thumbnails in Settings.
- Feed results and chat previews stay in memory. Only your preferences, explicitly bookmarked posts and links you open are saved in the extension’s local storage. Anyone with access to that browser profile can view saved data. Clear local data in Settings to remove it. Removing the extension revokes its site access.

## Run the standalone library

This version starts empty and has no Chrome extension access. Bring your own links and files.

```sh
npm ci
npm run build
npm run personal
```

Open [your personal instance](http://127.0.0.1:4197) in your usual browser. The personal server takes a snapshot of the compiled interface at startup. Stop it with Ctrl+C and run the last two commands again to pick up changes.

For development, use `npm run dev` at [127.0.0.1:5173](http://127.0.0.1:5173). The two ports have separate browser storage. The development server can reload while the personal instance stays on the last version you started.

### Bring your own data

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

### What stays local

Imports go into IndexedDB, with preferences, bookmarks and opened-link history in local storage. Browser data is unencrypted application storage. Anyone using that browser profile can access it. Keep original exports outside the checkout. Clearing browser data or using Settings → Clear local data removes your local copy. Keep your original files as a backup.

Thumbnail loading starts off. Enabling it requests video images from YouTube as items approach the viewport. Opening an original visits the source site. Ito has no account login, hosted database, live feed sync, or outbound message sending.

## Checks

```sh
npm test
npm run build
npm run test:live
```

The tests exercise the live readers on isolated DOM examples, verify that chat previews stay out of the feed and run the compiled extension with stand-in browser APIs. Test the installed build separately against signed-in tabs. The library tests cover source weighting, filters, ordering, duplicate links, missing channel IDs, URL validation and multiline chat parsing. Balance influences order. The first two entries favor different recent sources, and no source takes more than two consecutive slots while alternatives remain. This limits extreme weights. Entries from other eligible sources remain accessible as you scroll.
