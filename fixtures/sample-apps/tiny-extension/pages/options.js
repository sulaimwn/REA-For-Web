const box = document.querySelector('#remind');

chrome.storage.sync.get({ remind: false }).then(({ remind }) => { box.checked = remind; });
box.addEventListener('change', async () => {
  const mayRemind = !box.checked || await chrome.permissions.request({ permissions: ['notifications'] });
  chrome.storage.sync.set({ remind: box.checked && mayRemind });
});
