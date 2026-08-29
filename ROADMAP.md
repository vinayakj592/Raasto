# Roadmap

V1 is intentionally small: a URL-addressed, temporary, live-syncing space that
works in any browser. Everything below is post-V1, driven by real usage rather
than speculation.

## Near term

- Server-side image thumbnails (feed currently loads original images)
- Configurable per-raasto retention
- Group cards for multi-file drops, with one-click ZIP download (the server
  endpoint and grouping model already exist — `/groups/:groupId/zip`,
  `client/src/lib/feed.ts`; the route view just doesn't render groups yet)

## Investigating

- End-to-end encryption (keys in the URL fragment, server sees ciphertext)
- Offline support / retry queues
- Browser extension ("send this tab / selection to my raasto")
- Native share-sheet integrations (PWA share target)
- Automatic clipboard sync between devices

## Non-goals

- Accounts, social features, chat
- Permanent cloud storage
- Folder hierarchies and file management
