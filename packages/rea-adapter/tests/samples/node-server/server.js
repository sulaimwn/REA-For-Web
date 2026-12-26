// Never run. A plain Node server: REA still calls server.js an Electron main process and the page a renderer.
const http = require('http');
const { readFile } = require('fs');

http.createServer((_request, response) => readFile('public/index.html', (_error, page) => response.end(page))).listen(3000);
