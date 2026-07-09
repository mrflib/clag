# Clag test suites

Headless-Chrome tests (puppeteer-core driving the system Chrome). One-time setup:

```
cd tests && npm init -y && npm install puppeteer-core
```

Most suites run straight off the file:

```
node test.js              # core flow, honours board, registry
node test-deselect.js     # tap-again clears bids/tricks/made
node test-flip.js         # table flips
node test-testmode.js     # test mode + auto-fill
node test-registry.js     # player accounts + trophy cabinet
node test-join.js         # mid-game joins and rejoins
node test-achievements.js # every achievement from fixtures
```

`test-home.js` and `test-sync.js` need the app served over http first
(`python3 -m http.server 8646` in the repo root). They talk to an in-memory
mock of Firestore (`mock-firestore.js`) — no network, no live database.
