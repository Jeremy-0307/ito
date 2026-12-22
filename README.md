# Ito

Ito is a local web app for mixing Instagram and X posts with YouTube Watch Later and your saved links. One inbox brings together WhatsApp, Instagram Direct and X Chat. It runs in a browser on your computer. The saved library runs on its own. Automatic updates from signed-in Chrome tabs use the optional Ito Connector.

## Open Ito on localhost

Use Node.js 24 and npm. From the project directory, run

```sh
npm ci
npm start
```

Open [Ito](http://127.0.0.1:4197/#feed) in your usual browser. Use the same address and browser profile each time to keep access to your imports and preferences. A new browser profile starts empty.

## Using your regular Chrome window

[Set up Ito Connector](docs/tab-reader.md) for automatic updates. The app stays on localhost. Keep the source tabs in the same regular window as Ito. Open Accounts beneath the feed suggestions to check each service. In the inbox, select the sliders beside search to manage messaging tabs. Use Open missing feeds or Open missing inboxes to prepare tabs in the background. Source tabs use your current sessions.

While the feed is active, Ito checks loaded posts every 15 seconds. The active inbox checks chat previews every five seconds. Returning to Ito or selecting refresh checks immediately. The connector reads what the service has already loaded. It does not fetch new posts for you. Balance includes sources with available items.

Live posts mix with saved items without replacing imports. Matching video URLs appear once, and existing channel metadata stays intact. A bookmark keeps a copy without its temporary media URL. Imported WhatsApp archives stay separate from the live inbox.

### Opening posts inside Ito

Select a feed post or a shared link in a chat to open it in Ito. To try a single link without saving it, use the plus button and select Open in Ito. Closing the viewer stops the player. Use Open on the original service when embedding is disabled or you need to sign in.

Ito supports direct links to [Instagram posts and Reels](https://developers.facebook.com/documentation/instagram-platform/oembed), [X posts](https://help.x.com/en/using-x/how-to-embed-a-post) and [YouTube videos](https://support.google.com/youtube/answer/171780?hl=en). Rendering a known link requires no API key or connector. A chat link stays local until selected. The viewer loads one provider frame with the post ID. The provider receives the request and may recognize your browser. YouTube uses its privacy-enhanced player with the Ito origin as referrer. Ito does not pass the rest of the message or thread to the player.

The connector finds items in your signed-in tabs. Embeds cannot discover your personal feed, inboxes or [Watch Later list](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list). A shared card needs a direct post URL in the rendered message. Ito does not resolve shortened or redirect links.

### Chats and linked profiles

Open [the inbox](http://127.0.0.1:4197/#messages) with the source tabs in the same Chrome window. Selecting a live conversation can mark all its linked chats read. Ito checks the active chat in each service and saves verified text locally as you read. A chat marked Saved opens a local copy when the live row is unavailable.

Ito Connector 0.7.1 supports these controls for WhatsApp Web, Instagram Direct and X Chat.

- If a chat is missing, select the sliders beside search, then Find more chats. Ito scrolls through up to 400 titles and previews per connected inbox without opening conversations. Search again after the scan. Repeat the scan after reloading Ito.
- At the top of a timeline, select Earlier messages to load an older page from each available chat. In a merged conversation, select a service icon next to that button to load only that source. This moves the conversation in the corresponding source tab.

Each live read returns up to 100 messages per service. Ito can keep more across reads, but gaps are possible. Keep the source tabs open. Each service controls how far back its web interface can load. Voice notes stay in the original service. The [connector guide](docs/tab-reader.md) covers matching, scrolling and storage limits.

Open the info button in a chat or Edit linked accounts on a profile. Choose Add account to add one service, or the pencil beside a link to replace just that account. Use the exact WhatsApp or Instagram chat title for messages. Choose X chats from the inbox or scan results. Instagram and X usernames or profile URLs link posts. The unlink button separates a single account. Edit profile changes the local display name and default reply service without renaming any source chat.

A linked person appears once in the inbox, with one timeline across their available chats. The latest source appears in the inbox. Inside a conversation, a small source icon and timestamp mark each change of service or time gap. Ito uses available local timestamps and preserves the order of each service when times are missing.

You can link one chat per service for each person. Equal names never link people automatically. Unlinking splits the chats back into separate rows.

### Replying and viewing photos

Keep the matching chat open in its source tab. In a merged conversation, choose Reply via beside the draft. Ito keeps a separate draft for each service. The paper plane sends your text to the selected chat only. You can also use Cmd+Enter or Ctrl+Enter. Enter adds a line break. Replies can contain up to 4,000 characters, including links.

If the service already has the same draft, Ito can send it once when you click the paper plane. Different drafts and pending attachments block sending. Ito ignores final line breaks and keeps line breaks inside the message.

If Ito shows “Send unconfirmed,” check the original chat before trying again. Ito keeps the draft and never retries automatically. Saved chats and snapshots are read-only.

Ito shows up to four photos per message when the source page makes them available. Click a photo to enlarge it and use the arrow keys to browse the album. Photos stay in memory while the chat is open. Ito saves text and supported post links in local history. Use the original service to send attachments.

### Snapshots

Without the connector, Settings → Load tab snapshot accepts a one-time JSON copy of visible items. Post arrays use `instagram`, `x` and `youtube`. Chat arrays use `whatsapp`, `instagramChats` and `xChats`. Post rows have `source`, `url`, `title` and optional `author` and `image`. Chat rows have `name`, `preview`, `time` and `unread`. An optional `messages` list accepts text, outgoing direction and time. Paste only a trusted snapshot on your own machine.

Snapshot shows the local import time. The copy stays in the current tab until you discard it, reload or close the tab, or the live connector takes over. It does not follow changes on the source pages. Displayed images may expire.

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

## Local storage

Ito keeps imports and saved chats in separate IndexedDB stores. Linked profile names and identifiers, preferences, bookmarks and opened-link history use local storage. Ito does not encrypt this browser data. Anyone using the same browser profile can access it.

Ito saves up to 2,500 messages per verified source thread. Deleting a message in the source service may leave a copy in Ito. Use Settings → Local history → Clear history… → Clear saved history to remove saved chats while keeping linked accounts, imports and original messages. Opening a live chat can save it again.

Settings → Clear local data removes saved history, imports, linked accounts, bookmarks and preferences. Keep original exports outside the checkout as a backup.

Thumbnail loading starts off. Enabling it requests video images from YouTube as items approach the viewport. Opening an original visits the source site. The web app has no hosted database. Closing the preview stops its polling.

## Checks

```sh
npm test
npm run test:personal
npm run test:live
```

The localhost tests run with isolated data and simulated service pages. They check the server boundary, mixed feeds, refresh, disconnect, and inbox privacy. A real account sign-in is a separate manual check. The library tests cover source weighting, filters, ordering, duplicate links, missing channel IDs, URL validation and multiline chat parsing. Balance influences order. The first two entries favor different recent sources, and no source takes more than two consecutive slots while alternatives remain. This limits extreme weights. Entries from other eligible sources remain accessible as you scroll.
