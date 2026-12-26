const { api } = window;
api.list();
api.save({ text: 'hello' });
window.api.window.minimize();
api.window.max();
api.window.min();
api.on('theme:changed', () => {});
api.on('note:closed', () => {});
for (const name of ['app:version', 'x-one']) api.invoke(name);
api.invoke(location.hash ? 'note:load' : 'x-two');

const remember = (key, value) => localStorage.setItem(`ui.${key}`, value);
remember('theme', 'dark');
remember('size', '12');
if (localStorage.getItem('welcome') === null) localStorage.setItem('welcome', 'seen');

const API = 'https://api.example.com/v1';
const get = (path) => fetch(`${API}/${path}`, { headers: {} });
get('notes');
fetch(new URL('/status', 'https://status.example.com'));
