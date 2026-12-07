# Source data timestamp

Live project: https://script.google.com/home/projects/1zrErwI0zlzeNrC__IL3gYILNp1sZszH5kIZdpbj4XxEsLCBgSzTRVCF-/edit

Deployed as version 7 on 2026-12-07, retaining the existing deployment URL and permissions.

`DataFreshness.gs` is appended to the existing live script. Integration in the existing functions:

1. In `syncJob_`, after computing `stamp`, calculate `const freshness=sourceFreshness_(notices,officers,batches,stamp);`.
2. After successful writes to both destination tables, replace clearing `SYNC_ERROR` with `props_().setProperties({SYNC_ERROR:'',SOURCE_DATA_STATE_V1:JSON.stringify(freshness)});`.
3. Add `dataUpdatedAt:(freshnessState_()||{}).updatedAt||''` to the authenticated `getData` return object.

The first snapshot uses the latest confirmed ISSUE/RESULT/INHAND import timestamp. Subsequent syncs compare source notice fields and officer identities, excluding countdowns, sync times, row order and import batch IDs. An unchanged source retains its date even if a duplicate import is registered. A changed source uses a newer import timestamp or, for manual changes, the time the change is first observed. Unrelated payment imports do not change this timestamp. Source tables are never written.

Live verification: two consecutive syncs returned `dataUpdatedAt=2026-12-03T11:03:20` with the same digest. No source records were altered for testing.

Tests: `node --test tests/data-freshness.test.cjs tests/data-date-dom.test.cjs`.
