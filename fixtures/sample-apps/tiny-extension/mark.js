// Runs in the pages of example.com. Alt and N keep what's selected.
document.addEventListener('keydown', (event) => {
  if (event.altKey && event.key === 'n') chrome.runtime.sendMessage({ type: 'notes:save', text: String(getSelection()) });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type !== 'notes:saved') return;
  const flag = document.createElement('div');
  flag.className = 'tiny-notes-flag';
  flag.textContent = 'Noted';
  document.body.append(flag);
});
