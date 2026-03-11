/* popup.js – communicates with the content script via chrome.tabs.sendMessage */

const toggleEl  = document.getElementById('toggle');
const statusEl  = document.getElementById('status');
const warningEl = document.getElementById('warning');

function setUI(enabled) {
  toggleEl.checked = enabled;
  if (enabled) {
    statusEl.textContent = '● Enabled';
    statusEl.className   = 'status status--on';
  } else {
    statusEl.textContent = '● Disabled';
    statusEl.className   = 'status status--off';
  }
}

/* Ask the content script for the current state */
function queryState(tabId) {
  chrome.tabs.sendMessage(tabId, { type: 'GET_STATE' }, (res) => {
    if (chrome.runtime.lastError) {
      // Content script not injected (wrong page)
      warningEl.style.display = 'block';
      toggleEl.disabled = true;
      return;
    }
    setUI(res && res.enabled);
  });
}

/* Send a state change to the content script */
function setState(tabId, enabled) {
  chrome.tabs.sendMessage(tabId, { type: 'SET_STATE', enabled }, (res) => {
    if (chrome.runtime.lastError) {
      warningEl.style.display = 'block';
    }
  });
}

/* Initialise */
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  if (!tabs || !tabs.length) return;
  const tab = tabs[0];

  const url = tab.url || '';
  const isChatGPT = url.includes('chatgpt.com') || url.includes('chat.openai.com');

  if (!isChatGPT) {
    warningEl.style.display = 'block';
    toggleEl.disabled = true;
    return;
  }

  queryState(tab.id);

  toggleEl.addEventListener('change', () => {
    setState(tab.id, toggleEl.checked);
    setUI(toggleEl.checked);
  });
});

/* Listen for state changes pushed from content script */
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'STATE_CHANGED') {
    setUI(msg.enabled);
  }
});
