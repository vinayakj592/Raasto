# Manual end-to-end checklist

Run before releases and for changes touching sync, uploads, or previews.
Simulate two devices with two browser windows — make one a mobile viewport
(DevTools device emulation), or use a real phone on the same network.

Setup: `npm run dev`, open the same raasto (e.g. `/e2e-check`) in both windows.

## Live sync

- [ ] 1. Everything below appears in the **other** window without a refresh.
- [ ] 2. The connection dot shows green (live) in both windows.

## Files

- [ ] 3. Drag a PDF onto window A → progress bar → appears in B → downloads from B.
- [ ] 4. Drag **5 files at once** → five stops appear on the road, each uploading with progress; all five land and sync to the other device.
- [ ] 5. Upload from the file picker (＋ button), multiple files selected.
- [ ] 6. Upload a file over `MAX_FILE_SIZE_MB` (temporarily set it low) → friendly error toast, no broken card left behind.
- [ ] 7. DevTools → Network → Offline mid-upload → card shows failed + Retry → back online, Retry succeeds.

## Clipboard

- [ ] 8. Copy prose text → `Ctrl/Cmd+V` on the raasto → text card appears in both windows → Copy on the other window round-trips.
- [ ] 9. Copy a URL → paste → renders as a link card with host + Open/Copy actions.
- [ ] 10. Take a screenshot to clipboard → paste → image card in both windows.
- [ ] 11. On the mobile window: paste via the clipboard button in the composer.

## Items

- [ ] 12. Text card → Edit → save → updates in both windows; editing it into a lone URL turns it into a link card.
- [ ] 13. Image → preview lightbox (arrow keys navigate); video plays and **seeks**; audio plays.
- [ ] 14. A code file (e.g. `.ts`) previews with syntax highlighting.
- [ ] 15. Upload an `.html` file → it downloads / shows as source text; it must never render as a page on the app origin.
- [ ] 16. Delete an item (confirmation) → gone in both windows. Clear all (confirmation) → both windows empty.
- [ ] 17. Filters (Files/Images/Links/Text) show the right subsets with counts.

## Lifecycle

- [ ] 18. Close window B entirely; add items in A; reopen the URL in B later → everything is there (offline arrival).
- [ ] 19. Restart the dev server with `RETENTION_HOURS=0.02` (~1 min) → after a minute idle, both open windows switch to the expired screen; `DATA_DIR/blobs/<raasto>` is gone from disk.
- [ ] 20. Open `/api` and `/API/` as raasto names → rejected with a clear message on the homepage.
- [ ] 21. Open a brand-new raasto → empty state explains drop/paste/open-elsewhere; Copy link works.
- [ ] 22. Phone on the same LAN reaches the dev client (`http://<ip>:5173/<raasto>`) and syncs.
