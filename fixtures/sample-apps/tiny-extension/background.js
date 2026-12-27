import { keep, all } from './store.js';

// Everything the other parts send arrives here. Which message it is, its type says.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  switch (message.type) {
    case 'notes:save':
      saveNote(message.text, sender.tab?.url).then(reply);
      return true;
    case 'notes:list':
      all().then(reply);
      return true;
    case 'notes:share':
      share(message.note).then(reply);
      return true;
  }
});

async function saveNote(text, page) {
  const note = { text, page, at: Date.now() };
  await keep(note);
  const [tab] = await chrome.tabs.query({ active: true });
  chrome.tabs.sendMessage(tab.id, { type: 'notes:saved', note });
  return note;
}

async function share(note) {
  const session = await chrome.cookies.get({ url: 'https://notes.example.net', name: 'session' });
  await fetch('https://notes.example.net/api/notes', { method: 'POST', body: JSON.stringify(note), headers: { 'x-session': session.value } });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'note', title: 'Note this down', contexts: ['selection'] });
  chrome.alarms.create('tidy', { periodInMinutes: 60 });
});
chrome.contextMenus.onClicked.addListener((info, tab) => saveNote(info.selectionText, tab.url));
chrome.alarms.onAlarm.addListener(async () => {
  const notes = await all();
  await chrome.storage.local.set({ notes: notes.slice(-500) });
});
