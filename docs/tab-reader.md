# Ito Connector

The optional connector lets the [localhost web app](../README.md) refresh from normal Chrome tabs in the same window. It has no separate reader interface.

## Setup

1. From the project directory, run `npm run build:live`. This creates `dist-live` with the manifest and a service worker. Keep this folder in a stable location.
2. In the Chrome profile you already use, open `chrome://extensions`, enable Developer mode and select Load unpacked. Select the folder from step 1. Review [Chrome’s unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
3. Start Ito with `npm start` and open [the feed](http://127.0.0.1:4197/#feed). Reload existing Ito tabs once after installing or updating the connector. If you want to keep an existing snapshot while testing, open the feed in a new tab instead.
4. In the same regular window, keep the sources you want open. Select a service in Ito to find its tab or open it. Sign in directly on the service if necessary. Use Accounts for feed tabs and the sliders beside chat search for inbox tabs. Choosing Open missing feeds or Open missing inboxes opens the missing pages in the background.

For an existing installation, update the files in the same folder and click Reload on the Ito Connector card in Chrome. The inbox settings show the running version. Version 0.4.4 reads the text of replies in WhatsApp even when a quoted excerpt comes first. It skips the excerpt and uses the full message bubble to check alignment when there is no explicit sender marker.

| Source | Page that Ito reads |
| --- | --- |
| Instagram | [Home](https://www.instagram.com/) and [Direct](https://www.instagram.com/direct/inbox/) |
| X | [Home](https://x.com/home) and [Chat](https://x.com/i/chat) |
| YouTube | [Watch Later](https://www.youtube.com/playlist?list=WL) |
| WhatsApp | [Visible chat list](https://web.whatsapp.com/) |

The connector selects the most recently accessed eligible tab per source. Chrome may associate its external messages with the page URL at initial load. When it rejects a switch between the inbox and the feed, Ito reloads the destination once to establish the correct route. The feed and inbox use separate tabs. Individual posts and video watch pages are excluded. The reader never scrolls, reloads or automatically focuses source pages. Visit a source to load more. If a page layout changes, the reader may return no results.

## Privacy and scope

The extension requests scripting access and host permissions for the four listed sites. The service worker accepts messages only from the active, top-level Ito page at `http://127.0.0.1:4197/` in a regular Chrome window. Use this port only for the trusted Ito build. Chrome's manifest match pattern covers the loopback host. The worker also checks the exact port, page and requested action. It does not grant access to development on port 5173.

Feed requests read up to 50 loaded posts per source. Inbox requests read visible names, timestamps, unread state and short first-line previews. Opening a merged timeline can mark each linked conversation read. The connector selects a matching visible row and checks the active WhatsApp or Instagram header, or the X chat path and label. It returns up to 100 rendered text messages and checks again while the conversation is open. Hidden tabs stop polling. Names can change and duplicate names can prevent matching. When unsure, check the original service. Ito estimates message direction from bubble alignment. Version 0.4.3 can also show a rendered Instagram post thumbnail in the conversation. Ito requests these images directly from Instagram’s media servers and keeps their URLs in memory only. Older history and voice messages stay in the original service.

For an open chat, the reader also checks message cards for direct links to Instagram, X or YouTube posts. It skips hidden and quoted links. The reader never opens those links. Selecting a shared post in Ito requests the provider's embedded page.

The reply control copies the draft to the system clipboard and opens the matching chat for review. The user pastes and sends in the original service. The connector has no send command.

The connector sends results directly to the Ito tab using browser messaging. It does not copy account cookies or passwords, or store posts and previews. Data shown in Ito is available to that local page. Explicit bookmarks, opened links and linked profile names and identifiers can persist in the browser. Conversation text stays in memory unless you import a separate archive. Displayed images are requested from the services' media servers.

Close a source tab to stop sharing its loaded items or disable Ito Connector in Chrome to stop all access. For updates, rebuild the same folder and select Reload on its extension card. Keep the manifest public key and web client ID in sync.
