# Tab reader experiment

This separate Chrome prototype reads visible content on signed-in tabs. To use the main Ito web app instead, follow the [localhost instructions](../README.md).

## Run the experiment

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

- The extension asks for the scripting permission and host access to the four domains in [its manifest](../extension/manifest.json). Chrome grants access at the site level. Ito limits its readers to the two home timelines, Watch Later and the WhatsApp Web chat list. The launcher opens Ito. No background process collects posts.
- It uses the page elements the sites render. No passwords, cookies or API tokens are collected. The extension has no analytics or hosted database. Displaying images requests media from the source image servers. You can turn off YouTube thumbnails in Settings.
- Feed results and chat previews stay in memory. Only your preferences, explicitly bookmarked posts and links you open are saved in the extension’s local storage. Anyone with access to that browser profile can view saved data. Clear local data in Settings to remove it. Removing the extension revokes its site access.
