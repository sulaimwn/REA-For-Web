export async function all() {
  const { notes = [] } = await chrome.storage.local.get('notes');
  return notes;
}

export async function keep(note) {
  await chrome.storage.local.set({ notes: [...await all(), note] });
}
