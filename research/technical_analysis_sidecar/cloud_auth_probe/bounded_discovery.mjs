// E8.15 — pure, bounded MCP response reader and complete tool-name discovery.
// No credentials, network calls, logs, chart writes, DB access or orders here.
export const MCP_TOOL_LIST_MAX_BYTES = 2 * 1024 * 1024; // only tools/list, per page
export const MCP_DEFAULT_MAX_BYTES = 160000;
export const MCP_TOOL_LIST_MAX_PAGES = 8;
export const MCP_TOOL_LIST_MAX_TOOLS = 250;

export async function readBoundedMcpBody(response, maxBytes = MCP_DEFAULT_MAX_BYTES) {
  if(!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MCP_TOOL_LIST_MAX_BYTES)
    throw new Error('MCP_INVALID_ENVELOPE');
  const lengthHeader = response?.headers?.get?.('content-length');
  if(lengthHeader !== null && lengthHeader !== undefined && lengthHeader !== '') {
    const length = Number(lengthHeader);
    if(Number.isFinite(length) && length > maxBytes)
      throw new Error('MCP_RESPONSE_TOO_LARGE');
  }
  if(!response?.body || typeof response.body.getReader !== 'function')
    throw new Error('MCP_INVALID_ENVELOPE');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  const chunks = [];
  let size = 0;
  try {
    while(true) {
      const part = await reader.read();
      if(part.done) break;
      if(!(part.value instanceof Uint8Array))
        throw new Error('MCP_INVALID_ENVELOPE');
      size += part.value.byteLength;
      if(size > maxBytes) {
        await reader.cancel().catch(()=>{});
        throw new Error('MCP_RESPONSE_TOO_LARGE');
      }
      chunks.push(decoder.decode(part.value, {stream:true}));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    reader.releaseLock();
  }
}

export async function discoverBoundedToolNames(fetchPage) {
  if(typeof fetchPage !== 'function')
    throw new Error('MCP_INVALID_TOOL_LIST');
  const names = [];
  const seenCursors = new Set();
  let cursor;
  for(let page = 0; page < MCP_TOOL_LIST_MAX_PAGES; page++) {
    const data = await fetchPage(cursor);
    if(!data || !Array.isArray(data.tools) ||
       data.tools.length > MCP_TOOL_LIST_MAX_TOOLS)
      throw new Error('MCP_INVALID_TOOL_LIST');
    for(const tool of data.tools) {
      const name = tool?.name;
      if(typeof name !== 'string' || name.length < 1 || name.length >= 160 ||
         names.includes(name))
        throw new Error('MCP_INVALID_TOOL_LIST');
      names.push(name);
      if(names.length > MCP_TOOL_LIST_MAX_TOOLS)
        throw new Error('MCP_INVALID_TOOL_LIST');
    }
    const next = data.nextCursor;
    if(next === undefined || next === null)
      return {names, hasMore:false};
    if(typeof next !== 'string' || next.length < 1 || next.length > 512 ||
       seenCursors.has(next))
      throw new Error('MCP_INVALID_TOOL_LIST');
    seenCursors.add(next);
    cursor = next; // Use provider-issued opaque cursor without alteration
  }
  // Never claim that a partial catalog is proof of missing trade tools.
  return {names,hasMore:true};
}
