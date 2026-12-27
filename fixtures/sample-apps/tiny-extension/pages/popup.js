const list = document.querySelector('#notes');

for (const note of await chrome.runtime.sendMessage({ type: 'notes:list' })) {
  const item = document.createElement('li');
  item.textContent = note.text;
  item.addEventListener('click', () => ask('notes:share', { note }));
  list.append(item);
}

// Passes any message on, whatever it's called.
function ask(type, more) {
  return chrome.runtime.sendMessage({ type, ...more });
}
