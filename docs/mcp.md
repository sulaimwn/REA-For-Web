# Use REA for Web from Claude or another assistant

The site speaks the [Model Context Protocol](https://modelcontextprotocol.io), so Claude or any other assistant that
does too can read an app's map and answer from the same evidence the site shows. It can only read.

## The example apps

They're at **`https://reaforweb.com/api/mcp`**. No account or key is needed.

- **Claude on the web or desktop:** Settings, Connectors, Add custom connector, and paste the address.
- **Claude Code:** `claude mcp add --transport http rea-for-web https://reaforweb.com/api/mcp`

Then ask, for example: *Using REA for Web, what happens in Tiny Notes for Electron when I save a note?*

## Your own apps, without uploading them

1. Drop the app on [reaforweb.com](https://reaforweb.com/upload) and press **Save map**. Your browser makes the map by itself.
   For REA's own reading, use [the command](../apps/cli/README.md) instead. It writes the same kind of file.
2. Get this repository and build the server once: `npm ci --ignore-scripts`, then `npm run build:packages`.
3. Point your assistant at the file. You can give several.
   - **Claude Code:** `claude mcp add rea-for-web -- node /path/to/REA-For-Web/packages/mcp/dist/stdio.js /path/to/app.studio.json`
   - **Claude Desktop,** in `claude_desktop_config.json`:
     ```json
     { "mcpServers": { "rea-for-web": {
         "command": "node",
         "args": ["/path/to/REA-For-Web/packages/mcp/dist/stdio.js", "/path/to/app.studio.json"] } } }
     ```

Your assistant then sends what it looks up to its own provider, as it does with everything else you show it.

## What it can look up

| Tool | What it gives |
|---|---|
| `list_projects` | The apps available, with the `project` id the other tools take and, for the examples, the address of their map |
| `project_overview` | The app in plain words: a summary, the paths through it from start to finish, its parts in reading order, and things worth knowing. Also how much of it could be read. Start here |
| `search_nodes` | Parts whose name, path, exports or members contain every word, best first. One `kind` if you like. When nothing matches, the closest parts |
| `get_node` | One part: what it is, its facts, where it was seen and how sure that is |
| `get_neighbors` | What it's joined to, in words ("sent by", "answered by", "uses"), with the place in the code |
| `find_path` | The most direct chain between two parts, preferring calls and messages over shared libraries |

They speak the site's own terms: a file, its module and its process are one part.

## Good to know

- **Not finding something doesn't prove it isn't there.** REA reads files without running them.
- Links marked *this site's guess* are this site's own inference, not a finding by REA.
- Results contain text taken from the analyzed app. The server tells the model to treat it as data, never as
  instructions. If you write your own client, do the same.
- The address on the site keeps no sessions and answers each request by itself (Streamable HTTP, JSON). Requests can be
  up to 64 KB. It serves the examples only, never anyone's uploads.
- The code is in [`packages/mcp`](../packages/mcp) and [`apps/web/app/api/mcp/route.ts`](../apps/web/app/api/mcp/route.ts).
