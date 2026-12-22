# Ito Connector

The optional connector lets the [localhost web app](../README.md) refresh from normal Chrome tabs in the same window. It has no separate reader interface.

## Setup

1. From the project directory, run `npm run build:live`. This creates `dist-live` with the manifest and a service worker. Keep this folder in a stable location.
2. In the Chrome profile you already use, open `chrome://extensions`, enable Developer mode and select Load unpacked. Select the folder from step 1. Review [Chrome’s unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
3. Start Ito with `npm start` and open [the feed](http://127.0.0.1:4197/#feed). Reload existing Ito tabs once after installing or updating the connector. If you want to keep an existing snapshot while testing, open the feed in a new tab instead.
4. In the same regular window, keep the sources you want open. Select a service in Ito to find its tab or open it. Sign in directly on the service if necessary. Use Accounts for feed tabs and the sliders beside chat search for inbox tabs. Choosing Open missing feeds or Open missing inboxes opens the missing pages in the background.

To update, run `npm run build:live` and replace the files in the installed folder if it is outside `dist-live`. Select Reload on the Ito Connector card at `chrome://extensions`. Restart the personal server with `npm start` to pick up app changes, then refresh Ito. Open [the inbox](http://127.0.0.1:4197/#messages) and select the sliders beside search. Check for Connector active · 0.6.0 to use discovery and history on all three services.

| Source | Page that Ito reads |
| --- | --- |
| Instagram | [Home](https://www.instagram.com/) and [Direct](https://www.instagram.com/direct/inbox/) |
| X | [Home](https://x.com/home) and [Chat](https://x.com/i/chat) |
| YouTube | [Watch Later](https://www.youtube.com/playlist?list=WL) |
| WhatsApp | [Chat list and selected conversation](https://web.whatsapp.com/) |

The connector selects the most recently accessed eligible tab per source. Chrome may associate its external messages with the page URL at initial load. When it rejects a switch between the inbox and the feed, Ito reloads the destination once to establish the correct route. The feed and inbox use separate tabs. Individual posts and video watch pages are excluded. A change in a service's layout can interrupt reading.

## Finding chats and loading older messages

Regular refreshes read the visible chat list and the selected conversation without scrolling. The inbox checks every five seconds while Ito is active. Keep the source tabs open in that window. If the service shows the wrong conversation, select the intended chat there and choose Retry in Ito.

- Select Find more chats in the inbox settings or below the chat list. Ito scrolls the connected inbox lists in parallel for up to six seconds per service. It reads up to 400 titles and previews per source without opening conversations, then normally restores the list positions. The extra rows stay in memory for the current Ito page and source tabs. Scan again to refresh them. If a tab is missing, use Open missing inboxes in the same settings panel.
- Choosing a scanned chat can scroll the source list again. WhatsApp and Instagram require a unique matching title among the rows scanned. X also checks the conversation path. If a list changes or a title is ambiguous, bring the conversation into view in its service before retrying.
- Select Earlier messages at the top of a conversation to request earlier messages from all available live chats. In a merged chat, use the icon for Instagram, X or WhatsApp beside it to page one service. These controls are separate from the reply destination. They can move the source conversation upward and leave it there.
- Ito checks the open chat again before merging a page. It uses overlapping message IDs when available. For Instagram cards without IDs, it compares consecutive messages within the verified thread. Identical replies and temporary media can make a match ambiguous. A changed source chat, delayed page or missing overlap can stop the read. Select the same conversation in the source tab and retry.

Scrolling can only reach messages the service makes available in its web interface. The app does not download full account archives.

## Privacy and scope

The extension requests scripting access and host permissions for the four listed sites. The service worker accepts messages only from the active, top-level Ito page at `http://127.0.0.1:4197/` in a regular Chrome window. Use this port only for the trusted Ito build. Chrome's manifest match pattern covers the loopback host. The worker also checks the exact port, page and requested action. It does not grant access to development on port 5173.

Feed requests read up to 50 loaded posts per source. Inbox requests read visible names, timestamps, avatars, unread state and short first-line previews. Opening a merged timeline can mark each linked conversation read. The connector checks the active WhatsApp or Instagram header, or the X chat path and label. A regular read returns up to 100 rendered messages per source thread. Ito estimates message direction from bubble alignment when sender markers are missing. WhatsApp replies skip quoted excerpts. Voice notes stay in the original service.

For an open chat, the reader also checks message cards for direct links to Instagram, X or YouTube posts. It skips hidden and quoted links. The reader never opens those links. Selecting a shared post in Ito requests the provider's embedded page.

The reply control copies the draft to the system clipboard and opens the matching chat for review. The user pastes and sends in the original service. The connector has no send command.

The connector sends results directly to the Ito tab using browser messaging. It does not copy account cookies or passwords. Displayed images, including shared Instagram thumbnails, can make requests to the services' media servers.

## Saved chat history

When you open a live conversation, Ito can save up to 2,500 messages per verified source thread in IndexedDB at `http://127.0.0.1:4197`. Records include the chat title and preview, service and thread identifiers, message IDs when available, text, sender information, timestamps and canonical links to supported posts. The saved history excludes media files and temporary image URLs. Some other links may be omitted. The browser profile holds this data without application-level encryption.

Ito uses thread identifiers to match later reads. When WhatsApp exposes only message IDs, Ito looks for IDs shared by the two sets of messages. A matching display name alone cannot join saved text to a live chat. If the source shows a different set of messages with no shared IDs, past text may be missing. A Saved row lets you read a local copy when the live row is unavailable.

Close the source tabs or disable Ito Connector to stop live access. Saved history can remain after disconnecting or deleting a message in its source app. To remove it, close other Ito tabs, open Settings → Local history, select Clear history… and confirm Clear saved history. This leaves imported archives, profile links and the original messages intact. Opening a live conversation can save it again.
