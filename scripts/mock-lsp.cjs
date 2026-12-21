#!/usr/bin/env node
// Minimal LSP server used by the headless smoke test. It speaks just enough of
// the protocol (Content-Length framing, initialize, didOpen, completion, hover,
// diagnostics) to exercise limeCode's language-intelligence pipeline offline.
let buffer = Buffer.alloc(0);

process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const headerEnd = buffer.indexOf("\r\n\r\n");
    if (headerEnd === -1) return;
    const header = buffer.slice(0, headerEnd).toString("utf8");
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) {
      buffer = buffer.slice(headerEnd + 4);
      continue;
    }
    const length = Number.parseInt(match[1], 10);
    const bodyStart = headerEnd + 4;
    if (buffer.length < bodyStart + length) return;
    const body = buffer.slice(bodyStart, bodyStart + length).toString("utf8");
    buffer = buffer.slice(bodyStart + length);
    try {
      handle(JSON.parse(body));
    } catch {
      // Ignore malformed messages; the real client never sends them.
    }
  }
});

function send(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

function diagnostics(uri) {
  send({
    jsonrpc: "2.0",
    method: "textDocument/publishDiagnostics",
    params: {
      uri,
      diagnostics: [
        {
          range: {
            start: { line: 2, character: 0 },
            end: { line: 2, character: 11 },
          },
          severity: 1,
          source: "mock-lsp",
          message: "mock diagnostic: missing return value",
        },
      ],
    },
  });
}

function handle(message) {
  const { id, method, params } = message;

  switch (method) {
    case "initialize":
      send({
        jsonrpc: "2.0",
        id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            completionProvider: { triggerCharacters: [".", ":"] },
            hoverProvider: true,
          },
        },
      });
      return;
    case "initialized":
      return;
    case "textDocument/didOpen":
      diagnostics(params.textDocument.uri);
      return;
    case "textDocument/completion":
      send({
        jsonrpc: "2.0",
        id,
        result: [
          {
            label: "limeMockCompletion",
            kind: 3,
            detail: "mock function",
            documentation: "Inserted by the mock LSP server.",
          },
          {
            label: "limeMockSecond",
            kind: 6,
            detail: "mock variable",
          },
        ],
      });
      return;
    case "textDocument/hover":
      send({
        jsonrpc: "2.0",
        id,
        result: {
          contents: {
            kind: "markdown",
            value: "**limeMockHover** — mock hover from the test server.",
          },
        },
      });
      return;
    case "shutdown":
      send({ jsonrpc: "2.0", id, result: null });
      return;
    case "exit":
      process.exit(0);
      return;
    default:
      if (id !== undefined) send({ jsonrpc: "2.0", id, result: null });
  }
}
