async function openIto() {
  const url = chrome.runtime.getURL('index.html')
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] })
  const existing = contexts.find((ctx) => ctx.tabId >= 0 && ctx.documentUrl?.split('#')[0] === url)
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true })
    await chrome.windows.update(existing.windowId, { focused: true })
  } else {
    await chrome.tabs.create({ url })
  }
}

chrome.action.onClicked.addListener(openIto)
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') return openIto()
})
