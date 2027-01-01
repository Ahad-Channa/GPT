# TaskMint: project handoff (for a new Claude chat or a new developer)

Read this first, then continue. **Last updated 2026-12-15: read "UPDATE 2026-12-15 (everything since 12-14)" at the very END of this file first, then "START HERE (2026-12-13, end of day)", then "Working rules".** Earlier header, 2026-12-04: GO-LIVE COMPLETE on taskmint.me (sections 12-14, read them first).** Corrections that override older text: staging does NOT share the live database (it shares with the Render/Vercel preview `gpt-jet-one.vercel.app`); the live API is `https://api.taskmint.me`; every push to `main` deploys live automatically. Older history below is kept for context; where sections 9, 10 and 12 disagree with 13/14, 13/14 are right.

## Harun, 2026-12-14 15:23-15:46 (read first)
- Asked whether a user who gets coins from an offer surely gets packs: answered yes for offer earnings (not daily bonus, VIP, leaderboard, spin, referral, admin credits; not earnings before the first switch-on; chargeback removes; full album stops packs). He earlier asked whether the claim button surely becomes a one-time claim button: answered yes (tested). He accepted dropping the admin credit for now ("only to test myself"); the admin pack credit idea stays an open offer.
- **Affiliate hold (this was open on 12-14, now FIXED on 12-15, see the end of this file):** the referral commission in `handleLegacyOfferwallPostback` (`backend/routes/offerwalls.js`, "Referral Logic") uses the global `referralConfig.holdDays` (30), not the hold of the offer earning. Chargeback of the offer already cascades to the linked referral row (`reversalService`). Open question for Harun: if the offer has NO hold, should the affiliate earning also have no hold? Then build: referral `holdUntil` = the offer transaction's `holdUntil`.
- **ArcScale:** wants the real logo (we only have a text placeholder; needs the file) and asked why his own first and last name shows in the wall popup: it is the offerwall's site name in his ArcScale account ("Earn rewards on harun levent"); fix in ArcScale: Placements > "Your offerwall's name" (Site name) > Save name, use TaskMint. Nothing to change in code.
- **Doubled "Proof submitted" text (screenshot of the direct offer "pack test"):** the earlier fix only covered `GoodpicksModal.jsx`; `DirectOfferCard.jsx` still showed both lines. Fixed in `1620b39` on merge-main-test (needs a frontend rebuild on staging); test `frontend/tests/proof-message.test.js`. Frontend 121 / 116 / 5 known, build ok.

- ArcScale logo (2026-12-14): the user sent a screenshot of the dashboard logo (light text on a dark background); made a transparent PNG with dark text for the light cards (`frontend/public/coins/arcscale.png`, mapped in `OfferCards.jsx`; text placeholder svg removed). It is a 260 px screenshot scaled up, so it is a little soft: ask Harun/ArcScale for the real SVG if it looks blurry. Site name in the wall popup = ArcScale > Placements > "Your offerwall's name" (Harun's account).

## ArcScale tested on staging (2026-12-14, 14:44-14:50; code `9474ff5`)
- Deployed and configured by the user (token, postback secret, adapter switch); ArcScale card ON in Admin > Offerwalls. The wall opens in the modal (signed link works, 1 offer for PK: Network Solutions $59.50).
- Own simulate script on staging user: credit sim-001 (+5,000 coins, Live Feed "ArcScale Media - Simulated offer", on hold so header balance stays 0), repeat = "duplicate" (no second credit), then a second sim-001 call logged "accepted" (expected to be the chargeback via `--status rejected`; the row's mapped status was not opened to confirm "reversed").
- **ArcScale's own "Send test conversion" worked:** Postback Logs row 14:50:24 from IP 40.160.100.36, POST, security "passed arcscale" (their real signature verified with our secret, timestamp accepted), result "ignored" (test:true, wallet unchanged). Body shows keys: test, event_id, conversion_id, completion_id, click_id, sub_id, s1-s5, offer_id, original_offer_id, offer_title (all as expected). No IP allowlist is used (the signature is enough).
- Still unknown: whether a real chargeback reuses the same conversion_id (assumed yes). Only a real conversion + rejection would prove it; if a reversal ever shows "original not found" in Postback Logs, check the ids first.
- Open: Harun to decide a longer custom hold for ArcScale (casino/betting offers); real logo instead of the text placeholder; no real conversion done yet.

## ArcScale Media offerwall built (2026-12-14, commit after `81ba666` on merge-main-test; NOT on staging, NOT configured yet)
- ArcScale = CPA offers network with a hosted offerwall (iframe), an Offer API feed and postbacks. Docs: https://arcscalemedia.com/docs. Harun gave the user the login (password not stored here).
- Built like CPX: `backend/services/offerwalls/arcscale.js` (signed wall link `https://arcscalemedia.com/offerwall/<token>?uid=<user id>[&sig=HMAC-SHA256(uid)]`; signed JSON postback), adapter `arcscale` in `adapters.js` (off unless `OFFERWALL_ADAPTER_ARCSCALE_ENABLED=true`), route `/api/offerwalls/postback/arcscale` (POST), provider "ArcScale Media" (OFF, order 4, category mixed), wall link in `routes/wallet.js`, admin notes, text logo `frontend/public/coins/arcscale.svg` (placeholder wordmark, replace with the real logo if wanted), `server.js` keeps the raw body of that one route (needed for the signature), `scripts/simulate-arcscale-postback.js`, tests `phase56-arcscale.test.js` (6) + 3 pinned provider lists updated. Backend 728 / 724 / 4 known, frontend 119 / 114 / 5 known, build ok. Also checked a real Express request keeps the exact body bytes for the HMAC.
- Rules: postback style B (signed JSON, no `{macros}` in the postback URL). Signature = hex HMAC-SHA256 of `timestamp + "." + raw body` with the postback secret; timestamp must be within 1 hour (seconds, ms or ISO accepted); `approved` credits `payout_cents * 10` coins (1,000 coins = $1; payout_cents = what the USER earns; the user share is set in ArcScale "Offers & rates"); `rejected` reverses by `conversion_id`; `pending`, `step`, `test: true` and 0 cents move nothing. User id = `sub_id`. Hold/reversal/affiliate code unchanged (existing engine).
- Not documented by ArcScale (find out in a test): source IPs (none used), whether a reversal reuses the same `conversion_id` (assumed yes: if the Postback Logs show a different id for the chargeback, the reversal will not find the credit), timestamp format, rounding.
- **User must do (staging):** server `backend/.env`: `ARCSCALE_WALL_TOKEN` (Placements > Offerwall token), `ARCSCALE_POSTBACK_SECRET` (shown once when saving the postback), optional `ARCSCALE_SIGNING_KEY` (only if "Require signed user IDs" is switched on in Placements), `OFFERWALL_ADAPTER_ARCSCALE_ENABLED=true`; never paste them in chat. ArcScale Postback Setup: URL `https://taskmint.itskode.com/api/offerwalls/postback/arcscale`, enable, "Save & create secret", then "Send test conversion" (must show as ignored/accepted in Admin > Postback Logs, no coins); Admin > Offerwalls: switch ArcScale on; then `node scripts/simulate-arcscale-postback.js --yes --user <testUserId> --cents 500 --conversion sim-001` and `--status rejected` for the chargeback.
- For Harun: the feed is mostly casino/betting/app offers (5Bet, Stake, Leon...); age and country rules are his decision. Reward share is set in ArcScale, not in TaskMint.

## Security audit of the pack game (2026-12-14, fix in the commit after `3c00acd` on merge-main-test; NOT on staging yet)
- **Safe (code read):** login/ban/2FA via `verifyToken`; user from the token; `/open` and `/claim` ignore the body; server-side `crypto.randomInt`; claim checks all 100 cards; version lock = no double open/claim (5 parallel claims = 1 payment on a real DB); packs only from offer/custom/direct earnings; prize held like other bonuses and listed for the admin; admin routes guarded and validated, changes audit-logged, odds stored per pack; profile picture only an owned card; free packs do not make farming worthwhile (about $8k average, 1 in 3,650 for 10 users at $2k).
- **Fixed:** chargeback-then-claim. If a chargeback leaves the pack balance negative, the claim is refused (`pack_debt`, message `collection.claimDebt` in 10 languages) until the balance is 0 or more. Tests: backend 722 / 718 / 4 known, frontend 119 / 114 / 5 known, build ok.
- **Not built, known:** no admin "cancel held prize" button (only release early or ban); test-mode offers count for packs (testers only); no request rate limiting anywhere in the backend; admin statistics load all accounts (slow with many thousands of users).
- **User must check on the servers:** `FIREBASE_PROJECT_ID` is not `your-project-id` (dev login bypass in `verifyToken`), `PRIMARY_ADMIN_EMAIL` is set, MongoDB is a replica set, only the right staff have `manage_collection`.

## Pack game audit + "no packs after a full album" (2026-12-14, `3c00acd` on merge-main-test; NOT on staging yet)
- Audit of the whole pack game (code read): everything agreed is built. Only gap found: after a full album earnings still added packs and the page showed them (Harun, 06:25: "no more packs should come").
- Fixed: `getCollectionStatus` returns 0 packs / no progress and saves nothing when all 100 cards are owned; opening stays blocked (`album_full`); the pack page hides count, progress and rule text and shows only the claim button + album link; admin "open packs" statistic ignores full albums. Backend 721 / 717 / 4 known, frontend 118 / 113 / 5 known, build ok. Real-DB script not rerun here (needs MONGODB_URI; 7/7 on 2026-12-13).
- NOT built, user decided "not now" (2026-12-14): admin crediting of packs / Cash Spins (Harun asked 15:07 on 12-13).
- Notes: the backend has no request rate limiting anywhere (open/claim are atomic); unused `avatarShop` i18n strings and old DB avatar fields remain on purpose.
- User to Harun (2026-12-14): offerwall login already received, security configured; payouts (Tremendous) start today. Everything is to be finished today (the user's own plan; no new promise from me).

## Harun's answers, 2026-12-14 (06:25 and 12:01; read first)
- 06:25 (answer to the leftover-packs question): "no more packs should come when the album is full"; when the album is full the "open pack" button should become the claim button (already built); asks when the offerwall (ArcScale) is done, "you wanted to be done today".
- 12:01: it would be good to finish the payout options today too, "everything is dragging on a lot right now".
- **Code check:** on `merge-main-test` (90eef85) a full album blocks opening (`album_full`), but earnings still add packs to the ledger and the status still shows them. Harun wants no new packs at all after a full album. NOT built: status should show 0 packs and stop counting once the album is full. Waiting for the user's go.
- Payouts: last state was $125, paid after it is finished (not confirmed as agreed); needs a Tremendous sandbox key and the crypto provider name. Not realistic today.
- ArcScale: needs its postback documentation (user logs in to the dashboard); not started.

## UPDATE 2026-12-14 (early morning; read together with the section below)

- Staging: the user ran `git pull` on /var/www/taskmint-staging (now at 90eef85). Frontend build + restart of `taskmint-staging-backend` / `taskmint-ssl-frontend` were NOT done yet when the admin screenshot was taken: the admin page still showed the OLD layout (claims list inside Statistics, status only "hold" without a date). Needed: `pm2 restart taskmint-staging-backend; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`, then Ctrl+F5.
- Numbers seen in the admin statistics (staging): packs opened 2, cards drawn 6, albums claimed 1, hold 999 USD, fktest claimed on 12/13 and is on hold; Total earned 0 for fktest is normal (test account, free packs).
- An album screenshot of ANOTHER account (not fktest) showed 0/100 with all cards as locked placeholders: that is correct for an account with no cards, not the white-cell problem. The white-cell question (cards owned but some cells blank) is still open and should be checked with an account that owns cards, by scrolling normally.
- Harun wrote again: 20:20 "bist du fertig heute?" and 23:26 "?" (waiting for an update). Draft given to the user: claimed users own section and hold date built (on the test site once the build is done); admin crediting of packs/Cash Spins not built, "can build, tell me if you want it"; question to Harun: leftover packs after a full album stay saved but cannot be opened, OK? Do not tell Harun it is on the test site before the frontend build is done.
- What is left in the pack game itself: only the optional admin crediting of packs / Cash Spins (waiting for the user's decision) and Harun's answer on leftover packs. Everything else is staging checks, landing page text (other developer), and go-live on the explicit "push main" order.

## START HERE (2026-12-13, end of day): full state of the pack game and what is left

**Branches:** code = `merge-main-test` (worktree GPT-merge-test), head `90eef85`. HANDOFF = `delivery-postback-clean`. `main` = `840972d` = live taskmint.me (nothing of the pack game is live; every push to main deploys live, so push main ONLY on the explicit order and ask right before).

**Built and tested (backend 720 tests / 4 known failures, frontend 117 / 5 known failures, real-DB check 7/7, build ok):**
- Pack opening + album: 5000 coins per pack, 3 cards per pack, 100 cards / 10 worlds, odds 78.5 / 20 / 1.5 (admin-editable), draws server-side with secure random, booked before the animation, parallel requests safe.
- Claim button: a full album pays nothing by itself; the user presses Claim; one payment only (version lock); prize is an admin setting (set to $999 on staging); goes through the global earning hold (real end date, NOT unlimited); shows in the Live Feed. No more packs can be opened once the album is full (leftover packs stay unused; Harun's open question, not answered yet).
- Free packs for new users (admin field 0-20, once per user registered after the switch-on, never removed by chargeback).
- Card as profile picture (header/profile/chat); old avatar shop and profile button removed.
- Admin: Pack opening settings, own section "Users who claimed the album prize" (with hold end date), Statistics (packs opened, cards by rarity, prizes paid/on hold, albums claimed, full-not-claimed, users missing 1-5/6-10/11-20/21-50/51-99 cards, open and minus packs). Permission `manage_collection`; menu link hidden without it.
- Scripts: `backend/scripts/fill-album.js <email> [--confirm] [--almost]` (staging only, fills a test album), `check-collection-db.js` (real-DB check in a temp DB).

**Staging test done by the user (2026-12-13), user fktest (new user):** free packs 3 -> 2 -> 1 worked, opening animation and 3 cards worked, album 3/100 then 6/100. Album filled with fill-album, pack page then showed the claim state; after claim the button showed "Claimed", 100/100, Live Feed entry "fktest 999.000 Card Album", header coins 0 (prize on hold). Not yet seen: admin claims list and wallet history entry for fktest after the newest deploy; some blank white card cells in a full-page album screenshot (probably lazy loading, to check by normal scrolling).

**Harun, 2026-12-13:** no extra admin approval for the prize (user needs ~8k earnings, multi-accounts are banned automatically); startAt question is irrelevant (site not live); staff permission is enough and staff without it must not see the area; wants the claimed users in an own field (done, 90eef85); asked if the 999 hold is unlimited (no, global hold days, now shown as a date); asked for admin crediting of x Cash Spins and x packs to a user (NOT built; user's decision pending; design idea: admin-only route + UI, permissions manage_collection / manage_cash_spin, lots with txId `grant:` protected from chargeback like `welcome:`, audit log; caveat: crediting packs to his own account lets him claim the real prize, fine on staging only). Also asked what happens with leftover packs after the album is full (open). Harun said earlier "be realistic with times"; the user said the site is not live, everything is tested on staging first.

**Staging deploy (user runs it; 90eef85 is NOT on staging yet):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; pm2 restart taskmint-staging-backend; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend` (never `pm2 restart all`).

**Left to do, in order:**
1. Deploy 90eef85 to staging; check the claims section (hold date) for fktest and the wallet history entry.
2. Decide and maybe build admin crediting of packs / Cash Spins (extra work, price not agreed).
3. Answer Harun about leftover packs after a full album.
4. Landing page text for pack opening: other developer on an own branch from `merge-main-test`, the user merges (conflict only if both edit Landing.jsx).
5. Remaining staging checks: card as profile picture, no old avatar button, blank album cells.
6. Go live only on explicit "push main": DB backup, live `.env` (CPX + TheoremReach variables), callback URLs `https://api.taskmint.me/...`, push main, smoke test, TheoremReach "Request to go live", enable providers in live admin.
7. Other open items: set CPX Test Mode back to Inactive and put a NEW CPX Security Hash in staging/live `.env`; TheoremReach "Currency Name Plural" = "Coins"; check Goodpicks test offers have pictures; real TheoremReach survey test; payouts (Tremendous + crypto) under negotiation after the pack game; ArcScale Media offerwall; affiliate hold, one admin list of proofs.
8. Untracked design zips in GPT-main (`TaskMint_CashSpin.zip`, `TaskMint_PackOpening_Step2.zip`) must not be committed. The older section "Harun's messages seen 2026-12-11, 11:55" contains prices; the user has not yet said whether to remove them.

## Claimed users own section + hold end date (2026-12-13, merge-main-test 90eef85; NOT on staging yet)

Harun asked (14:51): list of users who claimed in its own field, not inside Statistics; and is the 999 hold unlimited (admin list only said "hold"). Answer: hold is NOT unlimited, it is the global earning-hold days (holdUntil on the transaction). Built: new admin component CollectionClaims.jsx (own section above Statistics, shows "On hold until <date> (N days left)"); getAlbumClaims returns holdUntil. Tests: phase53 29/29, frontend build ok.
Harun also asked (15:07) for admin crediting of x Cash Spins / x packs to a user (to fill his own album). NOT built yet; waiting for the user's decision. Caveat: crediting packs to his own account lets the album be completed and the real prize claimed (staging only; permission + audit log needed).

## Free packs for new users built (2026-12-13, on merge-main-test after 3a2c6ea; NOT on any server yet)

Harun answered (2026-12-13): the earlier-earnings question (startAt) does not matter (site not live, no tasks, no real users); the Cash Spin-style staff permission is enough, and staff without it must not see the area in the admin menu. Checked: the menu link is already hidden without manage_collection (AdminLayout.jsx) and all admin collection routes are guarded.

Free packs: admin field "Free packs for new users" (0-20, default 0) on Admin > Pack opening, in the audit log. A user who registered AFTER pack opening was first switched on (createdAt >= startAt) gets that many packs once (CollectionAccount.welcomeGranted, version-locked save, so parallel requests give them once). Lots have txId welcome:N; they do not count as earnings or towards the $5 steps and a chargeback never removes them (spinLedger skips them). Users registered before the switch-on get none: test with a NEW test account.
Tests: backend 720 / 716 pass / 4 known failures; real-DB check 7/7 PASS; frontend 117 / 112 / 5 known; build ok.

With this the whole pack game is built. Remaining: staging deploy and test of the full flow (pack opening, animation, album, card as profile picture, claim, free packs, statistics), landing page text from the other developer (own branch, then merge), then go live only on the explicit push-main order. Prize $999 is an admin setting.

## Claim button + album statistics built (2026-12-13, `3a2c6ea` on merge-main-test, NOT on any server yet)

Harun's messages of 2026-12-13: reward should be $999 (admin setting, no code); the prize needs no extra admin approval (a user needs about 8k earnings, multi-accounts are banned anyway); "secure" means nobody can pick cards, claim before the album is full or trick the odds; he wants statistics (how many users are close to a full album, who claimed) and a claim list; the landing page gets a pack-opening text from the other developer (own branch, merge afterwards); he said "done by tomorrow at the latest" and that offerwalls come too.

Built:
- Opening the last pack no longer pays. New `POST /api/collection/claim`: the server checks all 100 cards and that it was not claimed, then pays once (account written first with the version lock; 5 parallel claims = 1 paid, checked on the real DB). A full album gets no more packs (`album_full`). Status returns `albumFull` and `albumCompleted` (= claimed).
- Pack page: when all cards are owned the Open button becomes the Claim button (appears after the last card is revealed), then shows "Claimed" and is disabled. 5 new i18n keys in all 10 languages.
- Admin > Card collection > Statistics: "Albums claimed", "Album full, not claimed", users per missing-cards group (1-5, 6-10, 11-20, 21-50, 51+) and a list of users who claimed (name, email, date, prize, status, total earned) via `GET /api/admin/collection/claims`.
- `scripts/fill-album.js <email> [--confirm] [--almost]`: default gives 100 cards (claim button at once), `--almost` 99 cards + 1 pack. Staging only.
- Tests: backend 716 / 712 pass / 4 known failures; real-DB check 6/6 PASS; frontend 117 / 112 pass / 5 known failures; build ok.

Still to build: 3 free packs for new users (admin setting, not counted towards the $5 steps). Then staging test of the whole pack flow, then go live only on the explicit push-main order.

Staging deploy: git pull --ff-only origin merge-main-test; restart taskmint-staging-backend; frontend npm install, npm run build, restart taskmint-ssl-frontend. Then admin: enable pack opening, set prize, run fill-album on a test user and click Claim.

Security answer given to Harun: cards are drawn only on the server with crypto.randomInt, booked before the animation, request body ignored, parallel requests safe. Only server/DB/admin access could change anything; odds changes are in the audit log; 2FA for admin accounts recommended.

## Profile button removed (2026-12-12, `c5c3da4` on merge-main-test)
- Harun: the profile page must not have any option for the old avatar system (my button led to the album); profile pictures are changed **only on the album page**. The button is removed from `Profile.jsx`; the picture button in the album card view stays. Frontend 117 / 112 / 5 (known), build ok. Needs a staging frontend rebuild.
- Harun asked whether to press TheoremReach "Request to go live" now: answer given: not yet; the live callback URL is set at go-live and the request is made then. Go-live plan: pack game finished and tested on staging in 1-2 days, then everything together to `main` (only on the user's explicit order). Claude advised not to go live before the pack test because removing the Avatar Shop takes effect on deploy.

## Chargeback notice names the provider (2026-12-12, `4bcdbc8` on merge-main-test)
- Harun saw the CPX test notifications (credit +700, chargeback -700, credit +350): the credit says "via CPX Research", the chargeback only said "Survey".
- Now: `Your reward for "Survey" via CPX Research was charged back: -700 coins.` Only offerwall rewards (`offer_reward`); Goodpicks and custom offers have no "via" in the credit message either. The frontend translation (de, fr, es, ur) in `notificationLocalizer.js` was changed together, otherwise the translation would not match. Old stored notices still work.
- Backend 713 / 709 / 4 (known), frontend 117 / 112 / 5 (known), build ok. Needs a staging backend restart and frontend rebuild.

## CPX test done (2026-12-12, night)
- Result: the CPX test works on staging. In the CPX app, General Settings > Test Mode must be **Active** (the test user id was already listed; approval valid until 2026-12-16 22:09 CET, 50 test clicks). Then the wall shows test surveys and each opens a test page with buttons (complete 0.50 / 1.00 USD, screen out with / without payout, complete then reversed).
- "Complete 1.00 USD, then reversed" sent two postbacks (status 1 with amount_local 700, status 2); our server answered HTTP 200 body 1 (a failed hash or IP check answers 400 body 0). Currency factor 700 is confirmed.
- Admin > Postback Logs showed the 0.50 USD test as accepted, 350 coins, from 157.90.97.92 (CPX's own server), so the IP check works behind nginx. The agent saw only that entry; the user reports the credit and the reversal rows and the history are fine.
- Not tried: the two screen-out options. No code change was needed.
- **Still to do (user):** set CPX Test Mode back to Inactive; set a **new Security Hash** in the CPX app (the current one appeared in screenshots and chat), put it in the staging `.env` (`CPX_HASH_KEY`), restart `taskmint-staging-backend`, and at go-live in the live `.env` too. Live also needs the CPX variables in the live `.env`, the callback URL `https://api.taskmint.me` in the CPX dashboard and CPX switched on in the live admin.
- Harun still has to be told the result (German draft given to the user).

## DECIDED 2026-12-12 (Harun) - read first
- **CPX test (done 2026-12-12) was first and time-limited:** Harun says the CPX test mode works only **7 days after activation**. Find out when CPX activated it (the user knows; it was around 2026-12-10/11) and do the test now: the wall-link command in "TOMORROW AT THE OFFICE" step 2 needs no new deploy (CPX is already on staging). Then tell Harun credit and chargeback results.
- **Free packs: 3 per new user, new users only** (not existing users). Not built. Make the number an admin setting; free packs do not count towards the $5 steps.
- Order after the CPX test: claim button, free packs, then the rest (affiliate hold, proofs list, ArcScale, payouts after pack opening).
- Harun was told: the user develops and tests locally and deploys to the server when it is meaningfully done.

## Harun's messages seen 2026-12-12, 00:29 (newest; nothing built from them yet)
- The user sent the album report PDF with a short explanation (simulation = program, 20,000 virtual users; table for 10/50/100 users; "with 10 users at $1-2k the album is practically not full"). Harun has not commented on the report yet.
- Payouts: agreed in the chat: shown on the test site first, paid after it is finished, then live. Tremendous (gift cards, PayPal; admin chooses the countries) + one crypto provider (Litecoin), max 4 coins; admin approves every payout; anything more is extra.
- Harun, 23:17-23:44: asks about the CPX test, the new offerwall and pack opening; about affiliate earnings; wants **one list of all submitted proofs** for manual offers (check, accept, reject, chargeback).
- **New idea:** every new user gets free packs (he wrote 5, then "3*", so 3 or 5 is unclear), so users touch the feature right away and want to earn more to collect cards. Not built, not answered. Advice: yes, cheap; make the number an admin setting; only new accounts (existing users only if he wants); free packs do not count towards the $5 steps. About 2-3 hours with tests.

## Harun's messages seen 2026-12-11, 11:55 (newest; nothing built from them yet)
- Wants the simulation report and a view with small user numbers (10 users, nobody should finish at $1-2k; he has no money for $999 now). User replied at 02:14: claim button is doable, report comes in the morning.
- Asks when CPX gets tested and when the "gaming offerwall" is done (assumed to be ArcScale, not confirmed).
- Pictures in transactions: offer picture, fallback the offerwall logo. This is already built (`92bd179`, `3e1e74e`), not reported as deployed.
- 08:26, replaces the claim button placement in 4c: when the album is full, the "Open pack" button becomes the claim button; after that no more packs can be opened; once claimed it says "claimed" and is not clickable (like Daily Bonus). Not defined: what happens to packs the user still has or earns later.

- Album report PDF checked 2026-12-11: table recalculated exactly, all values match; ready to send (send not yet confirmed).

- Payouts reopened (2026-12-11): the user had quoted $200; Harun offers $100 for Tremendous plus a crypto payout provider (not chosen yet), pays in advance if agreed, and asks when the rest is finished. Advised: keep $200 total, split $100 Tremendous (admin approval) + $100 crypto later. Not agreed yet.

- Payouts, later the same day (2026-12-11), replaces the line above. NOT a confirmed deal yet:
  - Chat: user held $200 (or $150 as last offer); Harun countered $100, then $125 ("meet in the middle", no Fiverr fees, meaning payment outside Fiverr).
  - Harun's last message: many gift cards (several per country), crypto maybe only Litecoin, at most 4 coins; pay AFTER it is finished (does not have $125 now); says he paid more before, pack opening in advance; "it is on your server first".
  - Suggested to the user (not yet confirmed or sent): accept $125, shown on the test site, paid, then live. Scope: Tremendous (gift cards, PayPal etc.; admin picks which are shown per country) + one crypto provider, max 4 coins; admin approves every payout; no automatic payouts; anything more is extra. Needed from Harun: Tremendous sandbox API key, crypto provider name.
  - To check before building: Tremendous API product list per country; Tremendous crypto support (assumed none). Warned: off-Fiverr payment can get the account banned.
  - Risk: if the GitHub repo is Harun's, pushed payout code is his before he pays. Ask the user whether to hold the push for this work until paid.

## TOMORROW AT THE OFFICE (written 2026-12-11 at night; start here)

### 1. Deploy staging (user runs it)
```
cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test
pm2 restart taskmint-staging-backend
cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
```
Today's work (card as profile picture, Avatar Shop removed, album prize fix) is **not on any server**. Harun was told it is not on the test site yet.

### 2. CPX test: DONE (see "CPX test done" above; only the follow-ups there remain)
```
cd /var/www/taskmint-staging/backend && node -e "require('dotenv').config(); console.log(require('./services/offerwalls/cpx').buildCpxWallUrl('6b034fe8889ae1cb82427bde'))"
```
Open the link (Chrome), do a test survey, check Admin > Postback Logs and that user's history. Do not share the link. Not tried yet. Find out how to trigger a test chargeback (CPX test guide PDF, the user has it). Then tell Harun. Server log: `pm2 logs taskmint-staging-backend --lines 200 --nostream | grep -i cpx`.

### 3. Pack opening, phase 3
1. Admin: switch pack opening on (staging).
2. Open a pack: animation, album, card as profile picture, header and other places show it; no Avatar Shop anywhere.
3. Album prize: `cd backend && node scripts/fill-album.js <test email>`, then with `--confirm` (staging only), open one pack.
4. Fix what the test finds.
5. Go live only on the user's explicit order.

### 4. From Harun
- Prize: he would set $999 if the $8k average holds. It does (simulation: mean $8,013, the prize does not change the odds); it is an admin setting.
- Still unanswered: do only earnings after switch-on give packs, or earlier ones too? Is the Cash Spin style staff permission enough?
- Payouts: not ours (other developer).

### 4b. Harun asked for a simulation report (2026-12-11 night)
- He wants to see how it was simulated and small user numbers: with 10 users, none should finish the album at $1-2k each; he cannot afford $999 right now.
- Result (exact calculation, matches the simulation), chance that at least 1 of 10 users finishes: $1k about 1 in 148 million, $2k 1 in 3,650, $3k 2.4%, $4k 24%, $5k 68%. No setting change needed.
- German PDF report made for him: `C:\Users\farru\Documents\TaskMint-Album-Bericht.pdf` and in the repo at `docs/TaskMint-Album-Bericht.pdf`. Not known whether sent.

### 4c. Harun: the user should claim the prize himself (2026-12-11 night)
- "It would be better if the user could claim the reward instead of getting it automatically, it feels better."
- **Not built.** Today the prize is paid when the last card is drawn. Change: completing the album only marks it, a button in the album/pack page claims it once (server-checked, same hold rules). About half a day with tests. Whether it is extra to the agreed work is the user’s decision.
- The user tells Harun the report comes in the morning (the PDF is ready).

### 5. Also still open (after the above)
Affiliate hold follows the source earning; one admin list for all submitted proofs; ArcScale Media offerwall (needs postback documentation).

## START HERE (2026-12-11 evening; replaces the older lists below where they differ)

### State
- `merge-main-test` = `6431092` (pushed). `main` = `840972d` (= live): nothing newer is live.
- Done on 2026-12-11, details in the sections below: pack page banner and spacing (`488ca93`), landing payout pictures (`4ae6002`), album world tabs slide (`694fe9e`), pack/album/spin design from TaskMint (`3cdfb1b`), offer pictures in history lists (`92bd179`).
- Staging: `488ca93` is deployed. Newer commits are **not reported as deployed** (needs `git pull`, backend restart, `npm install` + build, frontend restart).

### Open, in the suggested order
1. **CPX test mode** (user): log in on staging as test user `6b034fe8889ae1cb82427bde`; the popup white screen is still unsolved (try Brave Shields off / Chrome / F12 console).
2. **Pack part 3**: built (`d8a2299`, see below); needs a staging deploy and a click test.
3. **Affiliate hold** follows the hold of the source earning, chargeback included.
4. **One admin list for all submitted proofs** with approve/reject.
5. **ArcScale Media** offerwall: needs postback documentation from its dashboard (user logs in; password not stored).
6. **Payouts via Tremendous**: not ours. Harun will do it with the other developer (see below).

### Pack opening: what is left
Part 3 above; open-pack flow against a real MongoDB transaction; staging simulation script for the full-album prize; staging test of the opening animation and card view; Harun's answers (`startAt` = only earnings after switch-on, role request); then go-live.

### Time estimate for the rest of pack opening (given to the user 2026-12-11, about 2-3 days)
Part 3 (card as profile picture, remove Avatar Shop): 1-1.5 days. Real database test + full-album prize simulation: half a day. Staging test and fixes: half to 1 day. Plus Harun's two answers (`startAt`, role request).

### Payouts (Tremendous): what to tell Harun (drafted 2026-12-11, not known whether sent)
No price yet; ask first. German draft:
> Wegen den Auszahlungen: Ich kann das mit Tremendous machen. Damit ich dir einen fairen Preis und eine Zeit nennen kann, brauche ich kurz: 1. Was hat der andere Entwickler schon gemacht? Auf GitHub sehe ich noch keinen Code dafür. 2. Hast du schon einen Tremendous Account? Ich brauche einen Test (Sandbox) API Key. 3. Welche Auszahlungen sollen über Tremendous laufen: PayPal, Gutscheine, Bank? Litecoin geht darüber vermutlich nicht und bleibt dann wie bisher. 4. Soll jede Auszahlung erst von dir im Admin bestätigt werden, oder bis zu einem Betrag automatisch rausgehen? Danach sage ich dir den Preis.

Advice to the user: recommend admin approval at first (wrong or fraudulent automatic payouts cannot be taken back). To check before building: what Tremendous supports (crypto is probably not included). Existing withdrawals (PayPal, Litecoin, gift card, book) are handled manually by the admin.

## START HERE (2026-12-10)

### Branches
- Code: `merge-main-test` = `d5573db` (pushed). Worktree `GPT-merge-test`. This is what staging runs.
- `main` = `840972d` (= live). Everything after it (TheoremReach, CPX, Earn page gap and counter, sticky header) is **not live**.
- This file lives on `delivery-postback-clean` (`GPT-main` folder).

### 2026-12-11 (night): album prize questions and simulation
- Harun: pack opening still went quickly; Tremendous by API is no big job; test CPX his way (we tell him when credit and chargeback arrive), a new user would only delay. Asks where users claim the $250; wants a test of how many finish the album with what turnover; would raise the prize to $999 if the average of $8k holds.
- No claim button: the prize is credited automatically on completion (hold rules apply). Prize is an admin setting, no code needed for $999.
- Simulation (20,000 users, default odds 78.5/20/1.5): mean $8,013 of offer earnings, median $7,525; complete by $3k 0.3%, $5k 11%, $8k 57%, $10k 80%, $15k 98%; lowest $2,125.
- **CPX needs no password** (corrects the note below): the server can build the signed wall link for the test user id with `buildCpxWallUrl` (run in `backend` on staging); open it, do a test survey, check Admin > Postback Logs. Not tried yet; how to trigger a test chargeback is not known (CPX guide not read).

### 2026-12-11 (night): Harun on payouts and the CPX test account
- **Payouts:** Harun declined our offer and does it with the other developer. He thinks it is a very basic task, that things are presented as more complicated than they are, and that pack opening was finished quickly too. German replies with a technical overview of the pack work were drafted; not known whether sent. If the other developer builds payouts, they should start from the current `merge-main-test`.
- **CPX test:** Harun asks why we need access to the test account (he can look whether a credit arrives). He does not have the password and did not save it; the email address `dssdfsdf@gmx.de` is invented, so "forgot password" cannot work.
- A credit can only arrive if someone completes a test survey **logged in as that user**. Options (none chosen): CPX enables test mode for a new test user we control (suggested), or a password is set for the old account through Firebase Admin (needs Harun’s ok; check whether staging and live share the Firebase project).

### 2026-12-11 (night): phase 2 done (`6431092`)
- **Bug found and fixed:** the album prize could never be saved (`sourceType: collection` missing in the Transaction model); unit tests did not catch it.
- `node scripts/check-collection-db.js` runs on a real MongoDB in its own temporary database `taskmint-packtest` (dropped afterwards): 6 of 6 pass (packs, parallel opening, chargeback, prize paid once). Backend 712 / 708 / 4 (known).
- Phase 3 on staging: `git pull`, backend restart, frontend rebuild, enable pack opening in admin. To see the album prize: `cd backend && node scripts/fill-album.js <test email>` (shows only), add `--confirm` (replaces that user’s cards, adds 1 pack; **staging only**, pays the prize to the wallet or on hold).

### 2026-12-11 (night): pack part 3 built (`d8a2299`); plan in 3 phases
- Phases told to the user: 1. card as profile picture + remove Avatar Shop (done); 2. real database pack-opening test + full-album prize simulation; 3. staging test/fixes, Harun’s answers (`startAt`, role request), then go-live (only on the user’s explicit order).
- Album: opening an owned card shows "Use as profile picture" / "Remove". The profile button leads to the album. `PUT /auth/profile` accepts only an owned card or empty. Everywhere else old pictures show the first letter.
- Removed: shop modal, admin Avatars page and routes, `models/Avatar.js`, `utils/seedAvatars.js`, `frontend/public/avatars`. **No database data deleted** (old Avatar collection and user fields stay).
- While pack opening is switched off, the album redirects, so users cannot set a picture.
- Backend 711 / 707 / 4 (known), frontend 116 / 111 / 5 (known), build ok. **Not clicked through in a browser.**

### 2026-12-11 (later): "G" instead of a picture (`3e1e74e`), payout price asked
- Harun (screenshot of Completed Offers): wants the payout price first ("the other one does it for free because it is part of his task", does not want to spend unnecessary money); the pictures are only the first letter; asks why other offerwalls show only the offerwall's picture, and thinks other sites show the offer's picture (not sure).
- Cause of the "G": Goodpicks rewards are stored with provider id `direct`, which had no logo. Fixed in `OfferThumb.jsx`: offer picture, else Goodpicks logo. Frontend 116 / 111 / 5 (known), build ok. Needs a staging frontend rebuild.
- Staging backend already returns `offerImages` (checked on the public profile endpoint). Whether the Goodpicks test offers have a picture uploaded in admin is **not checked**.
- Other offerwalls: we receive no picture from them. Getting pictures through their APIs is not checked per provider and would be a separate task.
- German reply drafted (with a price; not recorded here). Not known whether sent.

### 2026-12-11: offer pictures in history lists (`92bd179`)
- Harun: show the offer's picture before its name in all offer/transaction lists (profile tabs and profile popup).
- `backend/utils/offerImages.js` returns `offerImages: { offerId: image }` with `/wallet/history`, `/wallet/pending-earnings`, `/public/user/:id` (once per offer, cover images are data URLs). `components/OfferThumb.jsx`: offer picture, else offerwall logo, else first letter; non-offer rows show the coin. Offerwall offers have no own picture (the postback sends none). Admin lists not changed.
- Backend 709 / 705 / 4 (known), frontend 116 / 111 / 5 (known), build ok; checked with fake data in headless Edge. Staging needs backend restart **and** frontend rebuild.

### 2026-12-11: album world tabs slide (`694fe9e`); design complaint (open)
- World tabs on the album can be dragged with the mouse / scrolled with the wheel (`hooks/useDragScroll.js`). Pushed; staging needs a frontend rebuild.
- Harun: Cash Spin and pack/album pages do not look like the rest of TaskMint (fonts, sizes, buttons). The design elements must come from the current site, the demo only shows placement.
- Done in `3cdfb1b`: pack/album use TaskMint navy buttons, site light/dark colours, 24px cards, Bricolage headings, no mono font; pack, cards and animation stay the designer's. Cash Spin only got larger small text (it already used the site's fonts and button). Checked with a fake login in headless Edge (not the opening animation or the card lightbox). Frontend 116 / 111 / 5 (known), build ok. Waiting for Harun's view; staging needs a frontend rebuild (covers `694fe9e` and `4ae6002` too).

### 2026-12-11: landing page payout pictures (`4ae6002`) and more from Harun
- Harun: show profile pictures in "Recent payouts" on the landing page. Done in `pages/Landing.jsx`; private users, Google photos and broken images keep the letter. Frontend 116 / 111 / 5 (known), build ok. Needs a frontend rebuild on staging.
- Harun also wrote: do not forget to test CPX and add the new offerwall (ArcScale); remove the whole old profile picture system (part 3 of the pack plan, not started).
- `488ca93` (pack page fix) is deployed on staging (user's screenshot).

### 2026-12-11: Harun's first feedback on the pack page (`488ca93`)
- Harun (with a screenshot, so the page is visible to him somewhere): cream banner must run across the whole page like elsewhere; text spacing uneven.
- Fixed: pack and album pages use `DashboardLayout fullWidth`; even spacing in the pack side panel (`pages/Collection.css`). Checked in headless Edge with a fake login (1440 and 390 px). Frontend 116 / 111 / 5 (known), build ok.
- Needs a frontend rebuild on the server he looked at (`git pull --ff-only origin merge-main-test`, then `npm run build`, restart the frontend).

### NEW (2026-12-09): pack opening + album
Built on `merge-main-test` (`d9b2251` backend, `e5e6994` pages + admin), not deployed, not on `main`. Read "PACK OPENING + ALBUM: decisions and build plan" and "PACK OPENING + ALBUM: BUILT" (both just above "## Project"). Next: staging deploy and test by the user, then part 3 (card as profile picture, remove the Avatar Shop), and Harun's answers on `startAt` and the role question.

### NEW (2026-12-10): Harun's Discord messages of the night 2026-12-09/10 (NOT built yet, only recorded)
1. **Affiliate earnings must follow the hold of the earning they come from.** Harun (German): if a user earns e.g. at Lootably (60-day hold) and that user was referred, the affiliate earning must get the same 60-day hold; Goodpicks offer with 5-day hold gives a 5-day affiliate hold; CPX with 30-day hold gives a 30-day affiliate hold. If the user's earning gets a chargeback, the affiliate earning must be charged back too. The previous developer did it differently because there were no individual hold periods then. Please adjust. (Check `handleLegacyOfferwallPostback` / referral commission code before changing; do not touch reward calculation otherwise.)
2. **Manual proof offers:** today Harun has to open every single offer to see uploaded proofs; not scalable. Wants one list in admin showing all submitted proofs, where he can approve/reject directly.
3. **New offerwall to add after the above:** ArcScale Media (login page https://arcscalemedia.com/login, account contact@taskmint.me). Harun sent the password in Discord; it is NOT stored here (put it only in the server `.env` / his dashboard when needed; ask the user).
4. **CPX test mode:** CPX manager answered, we can test now, but CPX enabled it only for one user id `6b034fe8889ae1cb82427bde` (a test user; Harun gave them that id). Guide PDF from the CPX manager: `CPX-Test-Mode-Guide Kopie.pdf` (user has it; read it before testing).
5. **Other developer / merge order:** user told Harun the other developer's work (payouts) is unfinished; Harun said the other dev should not touch anything until the user is finished, user then merges only when the other dev is done. User explained the pack game involves profile cards and admin functions (complex). Harun: other developer still has to build **payout (Auszahlung) options**, so far only design exists. Harun wants it connected via API (Tremendous, https://app.tremendous.com, a payment provider for gift cards, PayPal, bank payouts) and partly automated. He asked whether the user can do payouts quickly for an extra price; user said yes ("its my work, I can do it, talk tomorrow"). Not yet agreed on price or scope. Open: ask Harun what exactly the other dev already did on payouts.

### To do, in order
1. **Staging deploy of `d5573db`** (frontend only; not yet reported as done):
   `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test` then `cd frontend && npm run build && pm2 restart taskmint-ssl-frontend`
   Then check: no counter on the Earn page, header and Live Feed stay on top when scrolling on PC, and hover + click a Live Feed entry (its popup was not tested).
2. After that check, send Harun the short German note: counter removed from the Earn page, header and Live Feed now stay on top on PC too.
3. **CPX popup was a white screen on staging** (Brave browser). No test result yet: try Brave Shields off, Chrome, F12 console. If still white, look at the iframe `sandbox` in `OfferwallModal.jsx` (only Lootably has none). Keep CPX off on live until solved.
4. **Harun asked to put the work on the website ("push es")**: the user has not yet said to push `main`. Ask before any push to `main`. Going live also needs: the 4 TheoremReach and 3 CPX variables in the live `.env`, dashboard callback URLs changed to `https://api.taskmint.me`, enabling in the live admin, and TheoremReach "Request to go live".
5. Still unconfirmed: CPX test mode (account manager), a call from CPX's real servers, CPX payment details (Harun), a new CPX Security Hash, Currency Factor 700, restoring the staging Cash Spin test odds ("Average per spin" must show $0.151), a browser check of live after the spin go-live.
6. Harun said they have access to a gaming offerwall; no details yet.

### Harun's last question (2026-12-09)
"Be honest, how do you find the pack opening design, is it good gamification for my platform?" A German reply was drafted (not known whether sent): design is good and fits as gamification; weak point is that a full album needs about $8-9k of earnings, so small milestones (e.g. at 25 / 50 cards) would help; milestones would be **extra, not part of the agreed work**; the user wants Harun to know it is a lot of work, including the backend.

### Pack opening + album: agreed rules (no code yet)
Show a plan before building; the user has not asked for the plan yet.
- 1 pack per $5 of offer earnings, unlimited, packs never expire. The same $5 counts at the same time for daily bonus, leaderboard, VIP, spin and pack.
- Chargeback removes packs (balance can go negative); already opened cards stay. If a chargeback arrives while the $250 is on hold, admin can review and reject it.
- 3 cards per pack. 100 cards: 50 common, 30 rare, 20 super. Duplicates always possible, no guaranteed new card.
- One-time $250 for the full album, held like other large amounts.
- Average completion at about $8-9k of earnings. The demo odds (50/30/20) are not the real values: they give every card 1% and complete after about $865. The super-rare share must be about 1.5% (verify by simulation).
- Admin: adjustable odds and statistics. Probabilities are visible to users.
- Design like the spin: TaskMint header and fonts (not the demo's Manrope), designer's pack, cards and Rive animation.
- Draws happen on the server only; reuse the Cash Spin ledger approach.
- A card as profile picture is the **only** way to get a profile picture. Remove the existing avatars and the whole Avatar Shop (profile button, routes, admin page). Without a card the initial letter stays. No Google account pictures. No coin refunds (Harun: no real users).
- Code to change for that: `models/Avatar.js`, "AVATAR SHOP" in `routes/wallet.js`, `PUT /profile` in `routes/auth.js`, `/avatars` routes in `routes/admin.js`, `User.unlockedAvatars` / `avatarObtainedDates`, `pages/admin/AdminAvatars.jsx`, `pages/Profile.jsx`.
- Design package: `TaskMint_PackOpening_Step2.zip` in the `GPT-main` folder (untracked, do not commit; on another computer it has to be copied or fetched again). Demo: timirna.github.io/taskmint-demo/collection/pack.html and album.html. `tm-collection.js` is demo logic with localStorage; its server functions must be replaced.

### PACK OPENING + ALBUM: decisions and build plan (2026-12-09, Harun said "ok gut ja mach das so bitte"; READ THIS before building; it supersedes the odds line above)
Harun's go: after the odds and cost discussion below he wrote "ok gut ja mach das so bitte" and sent the design zip (the same `TaskMint_PackOpening_Step2.zip`, now at `GPT\TaskMint_PackOpening_Step2.zip` on this PC, untracked, do not commit). **No code written yet** (only the zip was opened and a plan shown). The user said earlier the work cannot be finished "tomorrow"; they work in an office job and will build it as fast as possible, also from the office.

**Harun's messages in this discussion (translated, nothing left out)**
1. Wants the chance lowered a bit: the user must not finish too fast; "$250 is a lot" and on top come all the other bonuses a user gets; this is his reason to stay long term and do the tasks. Maybe $400 instead of $250: "we will see". "Do all of this first, then it can still be adjusted. It would be great if you could finish it tomorrow too." He uses the litecoins for something else tonight and will pay the user tomorrow after the cooldown at "Salona" ends (payment matter between Harun and the user; no work content).
2. "It is also important that the feature comes like Cash Spin as an extra page, i.e. 2 pages: one to open packs and one for the album."
3. After the user's German reply (amount adjustable in admin; asked whether $ comes from user's wallet coins): Harun: "At the start you said you would make the amount changeable in admin and in the end you ask whether it should be changeable" (the question was superfluous: it is adjustable). "The $5 the user earns through offerwalls, Goodpicks etc. 1000 coins are 1 dollar." "Are the percentages enough so that on average it is only completed at about $8k revenue?" "Rare 30% is a lot, isn't it, every third card would be rare?"
4. After the answer (below): "ok gut ja mach das so bitte" + the zip.
5. Then: "in the end I have to set it once and leave it like that. I cannot change it again and again later, that would be unfair to the players. And please make an admin role so that only whoever has a role can see it at all, to protect against fraud."
6. Then (final): "it should be changeable later, in case there is a mistake. I should be able to change it at any time, very important; I will only change it when necessary for some reason." **So: NO lock.** (The agent had proposed freezing odds after the first opened pack; Harun rejected it.)

**What we told Harun (German, sent by the user)**
- Odds and the album prize are adjustable in admin at any time. Every change goes to the Audit Log; every opened pack stores the odds it was opened with (like `SpinPlay` stores the weights), so it can be reconstructed later. Area visible only to staff with a permission.
- On the "admin role": the Cash Spin permission pattern (`manage_cash_spin`, given on the Staff page by the primary admin, hides the menu and guards the routes) is reused for packs, e.g. `manage_collection`. If Harun means a **new role system or separate dashboards per role**, that is a separate functionality, not part of the game: to be discussed and priced separately. (Harun has not yet said which he meant; the user's view: a new role/dashboard is different work.)

**Rules (confirmed by Harun's answers)**
- "$5" = **$5 of the user's own earnings from offers** (offerwalls, Goodpicks, custom/direct offers), 1000 coins = $1, i.e. 5000 coins. Same counting as Cash Spin (`offer_reward`, `custom_offer_reward`, `direct_offer_reward`; held counts immediately; admin balance adjustments and bonuses do not count). 1 pack per $5, unlimited, packs never expire, amounts accumulate ($2 + $3 = 1 pack).
- Reversal / chargeback removes packs (can go negative, earn back); opened cards stay; money already won is not taken back. If a chargeback comes while the album prize is on hold, admin can review and reject it.
- 3 cards per pack, duplicates always possible, **no** guaranteed new card, duplicates do not add progress. 100 cards: 50 common, 30 rare, 20 super rare; 10 worlds of 10 cards (neon, mint, ocean, space, jungle, arcade, street, samurai, frost, gold). Card ids look like `001_neon_fox`.
- Full album: one-time prize, **default $250, admin-adjustable (Harun may go to $400)**, held like other large amounts (hold decision as for spin wins), paid in coins (1000 = $1), a bonus (does not raise `totalEarned`, VIP, leaderboard).
- Card as profile picture is the only way to get a profile picture (see "Pack opening + album: agreed rules" above for the Avatar Shop removal list). Not part of Harun's 2026-12-09 chat; agreed earlier.
- Odds visible to users (earlier agreement; the spin shows none). Admin: odds, prize, statistics, **"average cost to complete"** (like "Average per spin" on the spin; the agent added this idea, Harun has not objected).
- Server-side random only (`crypto.randomInt`), idempotent, logged; off by default; `startAt` at first switch-on like the spin (the agent proposed "only earnings after switch-on count"; **Harun and the user have not answered this yet**, ask before relying on it, otherwise follow the spin).

**Odds: the numbers (agent's calculation, exact "coupon collector" expectation, 100 cards, 3 cards = $5, so $1.667 per card)**
- Completion cost is driven almost only by the Super Rare share; Rare barely matters.
| Common / Rare / Super | average earnings to complete |
|---|---|
| 69.16 / 29.64 / 1.20 (earlier odds from Harun) | about $10,000 |
| 68.5 / 30 / 1.5 | about $8,000 |
| 79 / 19.5 / 1.5 | about $8,000 |
| 70 / 29 / 1.0 | about $12,000 |
| 70 / 29.6 / 0.4 | about $30,000 |
- Demo odds 50/30/20 are NOT real (every card 1%, complete after about $865). Real distribution varies: some users finish much sooner (earlier simulation: fastest 10% under about $6,200, fastest about $2,800, median about $9,400).
- **Agreed start values: 78.5 / 20 / 1.5** (suggested by the agent after Harun said 30% rare is too many; Harun answered "ok gut ja mach das so"). Average about $8,000 as Harun wants. Per-card chance: common 78.5/50, rare 20/30, super 1.5/20 percent. All adjustable in admin; the admin page shows the live average cost so a change can be judged.

**Design package (zip, 16 MB)**
- `cards.json` (worlds with colours and svg icons, cards with id/world/rarity, demo odds 50/30/20), `cards.js`, `pack.html`, `album.html`, `tm.css`, `tm-collection.js` (demo layer, localStorage; replace the functions marked SERVER: `getOwned`, `openPack`, `getPackInfo`, `getAvatar/setAvatar`), `card_back.svg`, `assets/logo.svg`, `TaskMint_PackOpening.riv` (Rive animation), `img/440/*.webp` (5.6 MB) and `img/720/*.webp` (11 MB), 100 each. The demo reveals the best card last (sorted by rarity). Demo URLs: timirna.github.io/taskmint-demo/collection/pack.html and album.html.
- Design rule as for the spin: TaskMint header untouched (Harun: never change the header), TaskMint fonts (Bricolage Grotesque / Poppins) and page frame like the VIP / Cash Spin page, the designer's pack, cards, Rive animation and album layout; two separate pages ("Pack" and "Album"), linked in the profile menu next to Cash Spin; hidden when off; 10 languages (en, de, fr, es, it, pl, pt, ru, tr, ur), texts under a new i18n key; images in `frontend/public`.

**Build plan (agent's plan, shown to the user; the user's "kar do" is still needed before starting; recommended order)**
1. Backend: pack ledger (reuse `spinLedger.js` ideas: counted earnings, unused packs, debt; **no expiry**), `PackAccount`, card ownership per user (counts per card id), `PackOpen` log (cards, odds used), atomic open in `runAtomic` with version check (double click gets `busy`), album prize once per user (unique guard, hold decision, `Transaction` type e.g. `collection_reward`, add to `BONUS_HOLDABLE_TYPES`), `Settings.collection = { enabled, startAt, odds, prize }` with validation (3 odds, total 100, 2 decimals, prize > 0), routes `GET /api/collection/config|status|cards`, `POST /api/collection/open`, `PUT` avatar later; Live Feed only for the album prize. Admin: `GET/PUT /api/admin/collection`, stats route, permission `manage_collection` on the Staff page, Audit Log entries.
2. Frontend: `Pack.jsx` and `Album.jsx` (+ css scoped like `.tm-spin`), Rive file, hooks like `useCashSpinEnabled`, menu entries (desktop profile menu, mobile profile menu, mobile "More"), admin page with odds, prize, average-cost box and statistics, i18n.
3. Avatar part last: card as profile picture, remove old avatars and the Avatar Shop (files: `models/Avatar.js`, "AVATAR SHOP" in `routes/wallet.js`, `PUT /profile` in `routes/auth.js`, `/avatars` in `routes/admin.js`, `User.unlockedAvatars/avatarObtainedDates`, `pages/admin/AdminAvatars.jsx`, `pages/Profile.jsx`; avatar is also read by chat, leaderboard, live feed, public profile, support, `UserAvatar.jsx`, `utils/earningFeed.js`, `routes/leaderboard.js`).
4. Tests (backend + frontend + build), browser check with fake data, staging deploy commands for the user, HANDOFF update. **Nothing on `main`.**
- Honest estimate given to the user: bigger than the spin (the spin was about 1,300 lines); parts 1+2 a few days of work, part 3 separate. Cannot be ready "tomorrow".
- Open questions still unanswered: (a) should the work start with packs + album first and the avatar part afterwards (agent's suggestion); (b) `startAt` rule above; (c) whether Harun wants only the Cash Spin-style staff permission or a larger role system.
- Cash Spin test odds on staging still to restore ($0.151 average), TheoremReach/CPX go-live items and the CPX test mode items stay as listed in START HERE.

### PACK OPENING + ALBUM: BUILT (2026-12-09, `d9b2251` backend, `e5e6994` frontend, on `merge-main-test`; parts 1 and 2 of the plan; NOT deployed yet, NOT on `main`)
The user said "ok start karo banana". Parts 1 (backend) and 2 (pages, admin) are done and tested. **Part 3 (card as profile picture, removing the Avatar Shop) is NOT done.**

**Backend (all under `backend/`)**
- `utils/collection.js`: rules. 5000 coins per pack, 3 cards, 100 cards (`data/collectionCards.json`, copied from the designer's `cards.json`: ids, worlds, rarities), default odds 78.5 / 20 / 1.5, default prize 250000 coins ($250), `validateCollectionOdds` (3 numbers above 0 and below 100, 2 decimals, total exactly 100), `validatePrizeCoins` (whole coins 1,000 to 100,000,000), `drawCard`, `expectedCardsToComplete` / `averageCostToCompleteCoins` (numerical integration; default gives about $7,995, Harun's earlier 69.16/29.64/1.2 about $9,994; matches the Python figures), `resolveCollectionConfig` (off unless enabled; bad stored odds fall back to defaults).
- Packs reuse the Cash Spin ledger: `services/spin/spinLedger.js` `syncSpinState` got an optional 4th argument `{ expiryDays }` (spin keeps 30; packs pass `PACK_EXPIRY_DAYS = 36500`). Counting is independent of the spin (the same $5 counts for both, for VIP and the leaderboard too). Reversal removes packs (own first, then others, then debt, minus balance possible).
- `models/CollectionAccount.js` (one per user: counted, lots, debt, `cards: [{cardId, count}]`, `albumCompletedAt`, `albumTransactionId`, `version`), `models/PackOpen.js` (every opened pack: cards with rarity and isNew, the odds used, `completedAlbum`, prize transaction). `Settings.collection = { enabled, startAt, odds: {common, rare, super}, prizeCoins }`. Transaction type `collection_reward` (added to `BONUS_HOLDABLE_TYPES`, so the existing hold job releases it; not an offer earning; does not raise `totalEarned`). Staff permission `manage_collection`. AdminLog action `UPDATE_COLLECTION`.
- `services/collection/collectionService.js`: `openPack` runs in one `runAtomic`: ledger synced, one pack consumed, 3 cards drawn with `crypto.randomInt` (best card last), duplicate inside a pack is not "new", **album completion pays the prize exactly once** in the same transaction (hold decision like other bonuses, `Transaction` `collection_reward`, `sourceType: 'collection'`), account saved with a version check (double click gives `busy`), `PackOpen` log. `getCollectionStatus` syncs lazily like the spin. Errors: `no_packs` (400), `busy` (409).
- `routes/collection.js` (mounted at `/api/collection`, login required): `GET /config`, `GET /status` (packs, progressCoins, coinsPerPack, owned cards, uniqueOwned, odds, prizeCoins, albumCompleted), `POST /open` (body ignored; returns 3 cards, packs left, prize if the album was completed). Live Feed: the album prize appears from $1 as "Card Album" (broadcast delayed 9 s).
- Admin: `GET/PUT /api/admin/collection`, `GET /api/admin/collection/stats` (all `requirePermission('manage_collection')`, primary admin always allowed). Odds and prize editable at any time (Harun, 2026-12-09); every change goes to the Audit Log with before and after; the general settings routes never include `collection`. `services/collection/collectionStats.js`: packs opened, cards drawn by rarity, prizes paid and on hold, albums completed, open and minus packs now.
- Tests `tests/phase53-collection.test.js` (21 tests: catalog, odds math, validation, ledger, open pack, no pack, duplicates, parallel opens, prize once, hold, status, stats, feed, permission, route guards). `phase38-bonus-holds.test.js` list updated. **Backend totals: see the line "Backend full run" at the end of this section.**
- Not done at the database level: the service is tested with in-memory fakes (like the spin tests), not against a real MongoDB with transactions. The earlier handoff notes how `mongodb-memory-server` was used in a temp folder for that; do it before going live.

**Frontend (all under `frontend/`)**
- Pages `pages/CollectionPack.jsx` (route `/dashboard/packs`) and `pages/CollectionAlbum.jsx` (`/dashboard/album`), styles `pages/CollectionGenerated.css` (the designer's CSS converted once by a script and scoped to `.tm-col`; keyframes renamed `tmc-*`; light/dark via `html:not(.dark)` / `html.dark`) and `pages/Collection.css` (TaskMint frame like VIP / Cash Spin: banner, Bricolage Grotesque / Poppins, width 1328; the mobile fixed "buy" bar is a normal panel so it does not hide behind the site's bottom bar). `utils/collection.jsx` (catalog, helpers, `WorldIcon`, client copy of the average-cost function), `hooks/useCollectionEnabled.js`, `src/data/collectionCards.json` (frontend copy WITH world colours and icons; a test checks it equals the backend catalog).
- Pack page: designer's Rive animation (`public/collection/TaskMint_PackOpening.riv`, npm `@rive-app/canvas`, runtime wasm served from `public/collection/rive.wasm`, no CDN), logo from `public/collection/logo.svg`, HTML fallback stage if Rive does not load within 8 s, Skip button, tap to reveal, "You got" list, Open another / Go to album, odds panel (users see the odds), pack count, progress to the next pack, minus-pack note, prize note if the album was completed. Album page: progress per rarity, world tabs, All / Collected / Missing, locked tiles, duplicate count (x2), card lightbox with tilt.
- Menus: "Open packs" and "Album" entries after Cash Spin in the desktop profile menu, the mobile profile menu and the mobile "More" popup (still 3 rows). Shown only when the feature is on. Header design otherwise unchanged.
- Admin: `pages/admin/AdminCollection.jsx` (on/off, three odds, prize in USD, live "Average earnings until the album is complete"), `CollectionStats.jsx`, sidebar entry "Pack opening" for `manage_collection`, Staff page option "Pack opening + album (odds, prize + statistics)". Labels for `collection_reward` ("Card Album") in transaction lists and the feed.
- Texts: `collection.*` in all 10 i18n files (written by the agent, not checked by native speakers); world names stay in English (proper names).
- Tests: `frontend/tests/collection.test.js` (5 tests: all keys in all languages, routes and menu links, admin permission, no client-side randomness, design files in place). **Frontend 116 tests: 111 pass, 5 fail (the known 5), build ok.**
- Checked in headless Edge with a temporary preview page (fake login and fake server answers, not in the repo): pack idle, tear, deal, reveal, Skip, prize note, "You got", dark mode, mobile 390 px, zero packs, the Rive-failed HTML fallback, the album (light, lightbox in dark), the admin page content. Real browser against staging not done yet.
- The design package's `tm-collection.js` demo layer is replaced by the API; `avatar` calls (`getAvatar/setAvatar`) are intentionally NOT in the pages yet.

- Backend full run (after all changes): 706 tests, 702 pass, 4 fail = the 4 known failures (offerwall reward provider name, admin USD fields text, reward calculation untouched, frontend direct-offer start). Frontend 116 / 111 / 5 (known 5).

**Deploy on staging (user runs it)**
```
cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test && git log --oneline -1   # e5e6994 or newer
cd backend && npm install && pm2 restart taskmint-staging-backend
cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
```
(`npm install` in both folders: the frontend gained `@rive-app/canvas`; the build is 17 MB bigger because of the card images.) Then: Staff page -> give a staff user "Pack opening + album" (or use the primary admin) -> Admin -> Pack opening: switch ON, check the odds (78.5 / 20 / 1.5) and "Average earnings ... about $7,995", prize $250 -> Save. Only earnings made AFTER the first switch-on give packs, so make a test offer earning (test user) of $5 or more, then open a pack at `/dashboard/packs`. To test the album prize you need all 100 cards: that needs a staging simulation (script not written yet; admin balance adjustments do not count towards packs).

**Still open**
1. Part 3: card as profile picture, remove the existing avatars and the whole Avatar Shop (file list in "Pack opening + album: agreed rules" above).
2. Not asked yet / unanswered: whether `startAt` (only earnings after the first switch-on give packs; copied from the spin) is what Harun wants. For packs on live this means no packs from earlier earnings.
3. Harun's role request: only the Cash Spin-style staff permission was built. A bigger role system or separate dashboards per role is separate scope (not built, not priced).
4. Test the open-pack flow against a real MongoDB transaction (temp `mongodb-memory-server`), then on staging, before any go-live.
5. Staging DB: the new collections are created on first use; no migration needed.

## Project
- TaskMint: rewards/offerwall site. Frontend `frontend/` (React + Vite), backend `backend/` (Node/Express + MongoDB).
- Working branch: `delivery-postback-clean` (do not switch or create branches without asking).
- Client: Harun (Fiverr, writes German). Feature work is for his direct-offer tracking, Goodpicks offerwall and admin panel.
- Docs already in the repo: `docs/TASKMINT_POSTBACK_DELIVERY_README.md` (staging setup, postback QA), `docs/TRACKING_*.md`.

## What was done in the recent sessions (all committed)
1. **Goodpicks History / completion lifecycle**
   - Backend `GET /api/direct-offers` returns `lifecycle`, `isCompleted`, `completedGoalKeys` (`backend/services/tracking/offerGoalCompletion.js`, `backend/routes/directOffers.js`).
   - Completed offers leave Featured / Earn / Goodpicks browse and stay in History as plain, non-clickable text ("Abgeschlossen" / "Completed", `GoodpicksHistoryAction.jsx`).
   - The "Approved" badge on cards follows the lifecycle, not raw `clickStatus` (`getOfferBadgeStatus` in `frontend/src/utils/offerLifecycle.js`).
2. **Click-time goal snapshot is authoritative.** Completion uses the goals stored on the user's click (`goalsSnapshot`), so later admin edits to goals do not change an existing click. Clicks with no `goalsSnapshot` field (legacy) fall back to the offer's current enabled goals.
3. **QR section** (`OfferQrSection.jsx`, `utils/offerPlatforms.js`): shown for Android/iOS offers, never for PC-only, same in Featured and Goodpicks. It is a static icon, not a scannable code. A real scannable QR is not built.
4. **Coin pill** on offer cards is content-sized with a light yellow background.
5. **Multi-step goals**
   - Server now rejects empty / invalid / duplicate Goal Keys with a clear 400 (`assertValidGoalKeys` in `backend/utils/offerGoals.js`). Before, those steps were silently dropped on save.
   - Admin form (`frontend/src/pages/admin/AdminDirectOffers.jsx`) is minimal: Step label (with language dropdown), Reward (Coins), Goal Key (auto-created from the English label, editable; saved steps keep their key). Event ID, aliases, time (days), payout metadata are inside a collapsed "Advanced". Step description was removed from the form (stored data is kept). Each step has its own colour. Save shows one combined error list.
6. **10 languages** (en, de, fr, es, it, pl, pt, ru, tr, ur): enabled in `frontend/src/i18n/localeRegistry.js`. Locale files restored from `origin/main`; missing UI keys were filled with English text. Offer and step text is entered per language in the admin; users see their language's text, otherwise English. The goal "days" label follows the language of the shown offer text (`utils/goalTimeLimit.js`, `getOfferDisplayLocale`).

## Tests
- Backend: `cd backend && npm test` (node:test). Last run: 577 tests, 571 pass, 6 fail.
- Known failing tests (not caused by recent work, not fixed):
  - `phase22-transaction-labels.test.js:70`
  - `phase27-direct-offer-reward-settings.test.js:511` and `:539`
  - `phase8-admin-visibility.test.js:521`
  - `phase24-earning-display.test.js:158` and `:315` (step label comes out lowercase: `'fight 20 battles'` instead of `'Fight 20 Battles'`; also fails on a clean checkout of HEAD)
- Frontend: `cd frontend && npm run build`. Note: the build does NOT catch a missing import, check the page in a browser.
- Many tests read source files with regexes, so editing UI text can break a test. Run the related test file after changes.
- Test files use LF/CRLF mixed; some tools strip `\r`, the test helpers already normalize.

## Deploy (staging, from `docs/TASKMINT_POSTBACK_DELIVERY_README.md`)
- Server path: `/var/www/taskmint-staging`. PM2 apps seen on the server: `taskmint-staging-backend` (backend), `taskmint-ssl-frontend` (frontend; the name `taskmint-staging-frontend` does not exist).
- Other unrelated apps run on the same server. Never run `pm2 restart all`; restart by exact name.
- Typical deploy:
  ```bash
  cd /var/www/taskmint-staging
  git pull origin delivery-postback-clean
  cd backend && npm ci --omit=dev && pm2 restart taskmint-staging-backend
  cd ../frontend && npm ci && npm run build && pm2 restart taskmint-ssl-frontend
  pm2 logs taskmint-staging-backend --lines 40 --nostream
  ```
- The live site is `https://taskmint.itskode.com/`. Check with `pm2 describe <app>` (`exec cwd`) which folder the live app really runs from before assuming it is the staging folder.
- Hard refresh the browser after a frontend deploy (Ctrl+Shift+R).

## Open items / things not done
- Real scannable QR code (needs a QR library and a phone-start flow with login and click tracking).
- Website UI text (buttons, labels) for fr, es, it, pl, pt, ru, tr, ur: about 26 newer keys per language are English placeholders. The Turkish file has an Italian word ("Completato") for "Completed".
- Missing-UI-text policy for languages is unchanged in `localeRegistry.js` (no silent English fallback for UI keys; English text was filled into the files instead).
- Held rewards count as "credited" for completion (unchanged behavior). Needs a product decision if that should change.
- Final checks before telling the client it is done: Android offer shows QR, PC-only offer does not, multi-step offer with 2+ steps saves both, language dropdown in each step, History shows "Abgeschlossen" for completed offers.

## Client conversation status (as of 2026-11-24)
- Delivery: the user asked Harun to release/complete the current order (it has run long, payment is pending). The user takes responsibility for fixing bugs in the existing project after release (things that do not work as agreed), and stays available.
- New request from Harun (not started, no price given yet): three extra features integrated into TaskMint and the postback system.
  1. Cash reward spin: logic behind the reward wheel.
  2. Pack opening: users get packs based on qualified earnings; each pack reveals 3 random cards of different rarity.
  3. Collection album: collected/missing cards, progress, complete the 100-card collection.
  - A separate designer delivers the pack-opening animation, album design and 100 AI card images (50 Common, 30 Rare, 20 Super Rare).
  - Harun asked: can you do it, what do you charge, what do you need from me/the designer. He is calculating total costs.
- The user sent Harun (in German, one message) a "yes, I can" answer plus these questions before pricing: spin prize (cash or coins), who sets odds, how a spin is earned; what "qualified earnings" means and the earnings per pack (do held/reversed rewards count); drop odds per rarity and duplicate handling; whether an admin panel for cards/odds/pack rules is needed; from the designer: image format/size, animation format (Lottie/video/CSS), card list with names and IDs.
- Design notes for later (when Harun answers): decide spin results and pack rolls on the server only (never in the browser), keep them idempotent and logged, tie pack eligibility to credited conversions the same way offer completion does (`internalStatus==='approved'`, `processingState==='processed'`, `rewardTransactionId != null`), and agree milestone payments separately from the current order.
- Next step when the user is back: wait for Harun's answers, then estimate effort and give a fixed price with a timeline. Do not start coding these features before the scope and payment are agreed.

## Session of 2026-11-24: main merge, design safety, UI fixes (READ BEFORE DEPLOYING TO taskmint.me)

### Branches and servers
- `delivery-postback-clean` (my work, 86 commits ahead of `main`, 3 behind). `main` = the designer's/client's live design (taskmint.me). `merge-main-test` (pushed, tip `4e75997`) = trial merge of `origin/main` into my branch. `backup-before-main-merge` = pre-merge `dd03f62`. Test worktree: `Documents\GitHub\GPT-merge-test` (node_modules symlinked from the main folder).
- Staging server `/var/www/taskmint-staging` (PM2 `taskmint-staging-backend` id 41, `taskmint-ssl-frontend` id 42) still runs `delivery-postback-clean` (`4fe200b`); `merge-main-test` was pushed but NOT yet checked out there. Never run `pm2 restart all` (many unrelated apps). taskmint.me (live) is the client's site; nothing of mine is on it.
- Commits: `2f22df7` (alignment, transaction lines, coin pill colour, handoff) and `a2f5410` (test fix) are on `delivery-postback-clean`. `merge-main-test` is PUSHED (tip `4bc120a` or later) and contains all of them. Staging still runs `delivery-postback-clean` until the user deploys `merge-main-test`. Nothing is on taskmint.me.

### CRITICAL: do not overwrite taskmint.me with this branch yet
- The client (Harun, German only) found design differences between taskmint.me (`main`) and the staging host, and fears hidden, unagreed design changes and old bugs coming back. Rule from him: **never change design without being told; keep taskmint.me's look.**
- Verified: `merge-main-test` does NOT contain all of `main`'s newer UI. Example `frontend/src/pages/DailyBonus.jsx`: `main` has the newer mobile fixes (`clamp(12px,3.2vw,14px)`, `truncate`, `shrink-0`, `min-w-0`, progress bar on the header line); the merge test has the older version. Cause: an earlier merge of `main` was reverted (`a5b64cf`), so git treats those `main` changes as already merged and does not bring them back. `git diff --stat origin/main origin/merge-main-test -- frontend/src` still shows 76 files different; some are my intended features, some are lost `main` fixes.
- Known visible diffs of my branch vs `main` on offer cards: (1) coin pill background was yellow `rgba(255,243,214)` from old commit `6a19804`, `main` uses `rgba(249,247,241)`; I restored `main`'s colour in `DirectOfferCard.jsx` and `OfferCards.jsx` (uncommitted). (2) Number format: `main` shows `4.200` (`toLocaleString('de-DE')`), my branch uses `formatOfferAmount(..., language)` (shows `4,200` in English). Not changed yet; ask the user/Harun. (3) `main` shows an "In Progress/Pending" status pill on clicked cards; my branch shows only the reward. Not changed yet.
- Done on `merge-main-test`: restored from `origin/main` the 52 files only `main` changed since the original fork point `30e729c` (designer images in `frontend/public/coins`, DailyBonus, Header, Wallet, Leaderboard, Affiliates, VipPage, Policies, LegalModal, NotificationPanel, MyBooksSection, AdminCustomOffers, AdminLegalPages, backend CustomOffer/GoodpickOffer/LegalPage/legalTemplates). Images deleted on `main` were left in place (harmless).
- NOT reconciled yet: 27 files changed on BOTH sides (App.jsx, LanguageToggle, PublicProfileModal, Footer, GoodpicksModal, OfferCards, all i18n json + i18n.js, Home, Landing, Profile, AdminGoodpicksOffers, AdminLayout, notificationLocalizer, backend admin.js/public.js/User.js/Settings.js). A raw 3-way merge from `30e729c` conflicts in Footer, GoodpicksModal, OfferCards, the i18n files and AdminLayout, so review them by hand: keep my features, take `main`'s look.
- Next: the user deploys `merge-main-test` on staging, Harun compares it with taskmint.me and lists differences, fix them, then go live only after his approval. Test status of `merge-main-test`: frontend build ok; frontend 5 known failures; backend 7 known failures (phase22/24/27/8 groups). Never merge to `main` or deploy to taskmint.me without the user's explicit go-ahead.

### Restored on the test branch (files from `main` that must stay)
`backend/utils/fraudMultiAccount.js`, `User.js` (banReason, bannedAt), `Settings.js` (supportEmail), `authMiddleware.js`, `routes/auth.js` (enforceMultiAccountCheck), admin ban route sets banReason/bannedAt/fraudStatus, `BannedAccountModal.jsx`, `AdminSupportEmail.jsx`, `App.jsx`, `AuthContext.jsx`, `AuthModal.jsx`, `AdminLayout.jsx`; `Landing.jsx` got `isEs/isRu/isPt/isIt/isPl/isTr`.

### Offerwall crediting risk (decision still open)
`main`'s adapter registry is fail-closed: CPX, AdGem, Torox, AdToWall, Revu, PrimeEarn, Ayet postbacks will not credit coins until verified adapters exist (only Lootably if `OFFERWALL_ADAPTER_<ID>_ENABLED` env flags are set). Either finish verified adapters or keep the legacy path before any live deploy. Do not enable providers or invent rates.

### Done on 2026-11-24 (now committed; contained in `merge-main-test`)
- Coin conversion: `backend/utils/offerwallConversion.js` (`convertProviderUnitsToCoins`, tolerance snap, still floor), used in `backend/routes/offerwalls.js`; `Settings.coinsPerUSD` default 1000; admin Offerwalls shows provider-specific multiplier only where it applies (`frontend/src/utils/offerwallConversion.js`, `AdminOfferwalls.jsx`). Live DB/provider rates/Lootably settings were never touched. Tests: `phase28-offerwall-conversion`, `frontend/tests/offerwall-conversion.test.js`.
- Goal labels: `cleanGoalLabelText` in `offerGoalDisplay.js` (underscores to spaces, "50 euro" to "50 €"); Italian `offers.*` keys translated in `it.json`. English is the fallback for missing offer text in every language.
- Direct offer form (`AdminDirectOffers.jsx`): emoji/icon picker and cover-URL removed; cover image is an upload (`frontend/src/utils/imageUpload.js`, resized to webp, saved as data URL in `coverImage`; server validation `parseCoverImageInput` in `backend/utils/directOfferInput.js`, used in `backend/routes/admin.js`); step label input no longer swallows spaces (`getGoalEditorText` in `offerTranslations.js`); each step has a user preview (`data-testid="step-preview"`).
- Profile "Recent Activity": right column aligned to the right edge (`PublicProfileModal.jsx`). Recent Activity and the wallet `TransactionHistory.jsx` now use `getTransactionLines` (`earningDisplay.js`): line 1 = "Goodpicks" or "Offerwall: <name>", line 2 = offer name plus " - <step>" for multi-step. Still the old text in `frontend/src/pages/PublicProfile.jsx` and the lists in `Profile.jsx` (~lines 2775, 3613); ask the client whether to change them.
- Tests: new ones in `frontend/tests/cover-image-upload.test.js`, `backend/tests/phase29-cover-image-input.test.js`. Pre-existing failures (verified on a clean HEAD): backend phase22/27/8 ones (see list above), frontend `locale-support` (registry, marquee keys) and `offer-editor-smoke` (3 tests searching the old form text "Goal #1").

### Deploy test branch on staging (when the user says so)
```
cd /var/www/taskmint-staging && git status -sb && git fetch origin
git checkout merge-main-test && git pull --ff-only origin merge-main-test
cd backend && npm install && cd ../frontend && npm install && npm run build && cd ..
pm2 restart taskmint-staging-backend && pm2 restart taskmint-ssl-frontend
```
Rollback: `git checkout delivery-postback-clean`, reinstall, rebuild, restart the same two processes. (The profile alignment fix and transaction-lines change are now on `merge-main-test` too.)

### Communication rules
- The user speaks Roman Urdu: explain to the user in Roman Urdu. Harun only reads German: anything meant for him must be written in German, copy-paste ready, short and polite. Harun is picky about unrequested design changes; always say exactly what changed.

## Session of 2026-11-25 (older; superseded where it conflicts with 2026-11-26 below)

### Servers and branches
- `merge-main-test` (tip `22d2f18`) was deployed on staging on 2026-11-24 evening (`git pull --ff-only`, `npm install` in both folders, frontend build ok, `taskmint-staging-backend` and `taskmint-ssl-frontend` restarted, both online). Logs were clean: only Mongoose "`new` option deprecated" warnings and one expected 403 "Offer is not available on this device" (an offer's Platforms setting blocked that device). taskmint.me (live) is untouched.
- `delivery-postback-clean` (tip `5834c06`) is pushed and contained in `merge-main-test`. The 27 files changed on both sides vs `main` (list above) still need a line-by-line review against taskmint.me; Harun compares staging with taskmint.me before anything goes live.
- Staging checks for Harun: Daily Bonus progress bar on the header line; admin Approve Click; Live Feed updates without refresh; Goodpicks History shows "Abgeschlossen" and all platform icons.

### Fixes made since the last handoff (all committed, all in `merge-main-test`)
- **Admin "Approve Click" hang** (infinite spinner): root cause was the `Transaction` `post('save')` hook (daily-bonus timer) writing the User outside the reward DB transaction, which deadlocks on a real replica set. Fixed in `backend/models/Transaction.js` (`initDailyBonusTimer`, uses `doc.$session()`). It only triggered when the user's daily-bonus timer was unset or older than 24h, so it could hit any reward. Test: `backend/tests/phase36-transaction-hook-session.test.js`. Reproduced and verified on a real in-memory MongoDB replica set (see "Tooling").
- Approve Click earlier failed with a CastError because the route populated `offerId`; fixed in `getDirectOfferRewardIdentity` (`backend/services/tracking/conversionService.js`). Test `phase33`.
- **Live Feed in real time:** `backend/utils/earningFeed.js` (`broadcastNewEarning`, shared `scrubTransaction` for private users) is called from `processReward`, the offerwall route and custom-offer approvals; the frontend already listened for the socket event `newEarning`. Test `phase34`.
- **Click cap hides offers:** `isClickCapReached` (`clickService.js`); `GET /api/direct-offers` hides capped offers from users who have not started them (started users still see them). Test `phase35`.
- **Duplicate-start UX:** completed offers (postback, manual approved, chargebacked manual) no longer return the advertiser URL (`alreadyCompleted`); tests `phase31`, `phase32`.
- **Manual proof popup:** proof area stays visible after start (`rememberManualOfferStarted`), "Start Offer Again" is a secondary button, uploaded-image preview opens via portal, language comes from live i18n (stale `window.__taskmintCurrentLang` removed).
- **Cards/popup (client requests):** no status badge on Featured cards (reward only), no "Offer click recorded." banner, no Click ID line, popup no longer stretches (`height: auto`).
- **English fallback** for missing offer text in any language (`getOfferDisplayText`/`getGoalDisplayText` in `offerTranslations.js`; the admin editor stays strict).
- **Goodpicks History:** server `lifecycle`; History rows show one badge per supported platform (`GoodpicksPlatformBadges.jsx`).
- **Verified dry run (real in-memory Mongo), 3-step postback offer:** after step 1 and 2 `lifecycle` is `started`, after step 3 `completed` (wallet = sum of steps, History source returns it as completed). Replaying a txn, or a new txn for a finished step, answers `1` but credits nothing; an unknown `event_type` answers `0`. Note: the postback answers `1` for duplicates too, so check wallet and Postback Logs.

### Tooling note
- Repo tests use fakes (no real DB). DB-level bugs (transactions, locks) were reproduced with `mongodb-memory-server` installed in a temp folder outside the repo (`MongoMemoryReplSet`, then run the real route handler). Do not add it to the repo without asking.
- Test totals vary by branch; re-run `npm test` (backend) and `node --test tests/*.test.js` + `npm run build` (frontend) and record exact numbers here. Last seen on `delivery-postback-clean` before the merge: backend 543 pass / 4 fail, frontend 3 known `locale-support` failures.

### Harun: current conversation state
- **Existing Fiverr order:** it is long overdue and the user asked Harun to release it. Harun says he will close it only after the whole project is finished, and fears the user may withdraw. The user's position: not leaving, no advance payment was ever requested for the new work, only the old order's release. Recommended: agree a short final acceptance checklist so "done" is defined and no new extras creep in. A German reply was drafted in chat; confirm whether it was sent.
- **Pending request from Harun:** a step-by-step guide to create a multi-step offer and test its postback. Written (German Word file): `C:\Users\farru\Documents\TaskMint-Multi-Step-Anleitung.docx` (on the home laptop, not in the repo; if needed, ask Claude to recreate it from the admin Postback panel and `frontend/src/utils/postbackGuide.js`). Per-step example URLs in the admin show the secret as `{OFFER_SECRET}`; the full URL with the real secret comes from "Show & Copy Advertiser Postback URL". Every step needs a new `txn_id`; `event_type` = Goal Key (or the partner Event ID).
- **New features (not started):** Cash Reward Spin, Pack Opening, Collection Album. Facts from Harun: rewards are always coins; one spin per day if the user has at least $5 qualifying earnings that day; one pack per $5 qualifying revenue (held and approved count, bonuses do not); 3 random cards per pack; 100 cards (50 Common, 30 Rare, 20 Super Rare); duplicates do not add progress; completing the album pays $250 cash once per user; rarity odds 69.16 / 29.64 / 1.20 %, meant to give an average completion near $10,000; only the probabilities need an admin page (cards and images are static); the designer provides the Rive animation, album design and 100 PNGs; Harun will show the page designs on his host. My simulation with his odds: mean about $10,000, median about $9,400, fastest 10% under about $6,200, fastest simulated user about $2,800 (a lucky user can win the $250 early).
- **Still unanswered by Harun:** what "$5 qualifying revenue" means (user coins at 1000 coins = $1, or the advertiser payout), whether the 3 cards of a pack must differ in rarity, what happens to packs when a reward is reversed, the time zone for "one day", how the $250 is paid out, and the spin prizes and odds.
- **Other:** Harun asked for the user's website (itskode.com; the user is in Pakistan and runs a UK-registered company, mainly for payment gateways), asked for an email identity check (the user must check their inbox and reply with their name), and suspects AI-written messages (advice: answer honestly that a translation/writing tool is used; decisions and work are the user's).

### Next steps
1. The user sends Harun the guide, the short reply about the order.
2. When Harun gives a budget and answers the questions: agree scope and payment in writing, then build the features (server-side random, idempotent, logged; pack eligibility from credited conversions only; probabilities in an admin page).
3. Harun compares `merge-main-test` on staging with taskmint.me; fix the differences; go live only after his explicit approval.
4. Re-run all tests and record exact totals.

## Session of 2026-11-26 (frontend rule still valid; newer state in 2026-11-27 below)

### The rule from Harun (changes everything about the frontend)
- taskmint.me (`origin/main`) is the client's live site and has many frontend improvements made by a separate designer/developer while we worked on postback. **Harun wants his frontend exactly as it is on main; only our backend/postback work (and the minimum frontend needed to use it) may be added.** He found, on staging, that Footer (legal links cut off in French and other languages, banner text not translated, rows not on one line), Landing hero cards (baked images instead of translated text), and other pages were the old versions. He is afraid that deploying our branch overwrites his improvements. Never do a "whole branch" overwrite; never change his design without being told.
- Why it happened: an earlier merge of `main` was reverted (`a5b64cf`), so git thought main's newer changes were already merged. The only reliable way is a 3-way merge with the explicit old fork point `30e729c` as the base (`git merge-file base ours theirs`, all three normalised to LF).

### What was done (commit `df0d169` on `merge-main-test`, pushed to origin)
- Worked in a separate worktree `C:\Users\farru\Documents\GitHub\GPT-merge-test` (branch `merge-main-test`, same branch the staging server runs). Recreate with `git worktree add ../GPT-merge-test merge-main-test`, then link `node_modules` with `mklink /J frontend\node_modules <main folder>\frontend\node_modules` (and backend). Remove with `git worktree remove`. The folder `GPT-main` stays on `delivery-postback-clean`.
- Classification of every `frontend/src` file that differed from main:
  - **Taken unchanged from main (design):** `Footer.jsx`, `Landing.jsx`, `LanguageToggle.jsx`, `i18n/i18n.js`. Together with files already restored earlier, these are now **identical to main**: Footer, Landing, DailyBonus, Header, Wallet, Leaderboard, Affiliates, VipPage, Policies, LanguageToggle.
  - **Our new files (30, not on main):** admin Direct Offers / Postback Logs / Conversions / Providers / Testing Guides pages, `GoodpicksHistoryAction`, `GoodpicksPlatformBadges`, `OfferQrSection`, `offerLifecycle`, `offerTranslations`, `earningDisplay`, `postbackGuide`, etc.
  - **19 main files with our feature wiring (small): ** `Home` (108 changed lines), `Earn` (162), `GoodpicksModal` (532), `DirectOfferCard` (361), `OfferCards` (174, custom-offer start), `ProofUploadView` (137), `LiveEarningsBar` (67), `OfferwallModal` (85), `AdminOfferwalls` (337, conversion wording), `Profile` (54), `notificationLocalizer` (51), `TransactionHistory` (17), `App` (12, admin routes), `AdminLayout` (11, menu), `AdminGoodpicksOffers` (11, notice), `WithdrawalModal` (9), `AdminSettings` (8), `PublicProfileModal` (6), `LiveEarningsTicker` (3). In shared files main's style wins; our direct-offer / History / lifecycle code stays. Harun should get this list.
- **Locale files:** main's files are the base; only our still-used feature keys were added (`offers.*`, `goodpicks.*`, `withdraw.giftCardHint`, `profile.*`); 7 unused keys of ours were dropped. For en/de/fr/ur main's ~40 keys that our files lacked (e.g. `nextTopEarnerTitle`, `nextTopEarnerDesc`, `changeToLightMode`) came back.
- **`i18n.js` is main's** (fallback to English for UI keys like taskmint.me). Our `localeRegistry.js` stays but is used only by the admin offer editor (`AdminDirectOffers` imports `ENABLED_LOCALE_CODES`).
- **Backend:** main's changes that were missing were restored: `Settings.supportEmail`, and the Es/Ru/Pt/It/Pl/Tr fields for Goodpicks offers and legal pages in `routes/admin.js` and `routes/public.js` (conflicts kept our test-helper export and the `earningTypes` import).
- **Bugs fixed on the way:** Live Feed popup now shows only the completed step (the "Earn" heading was removed at Harun's request); a provider event id like `fight_20_battles` shows as "Fight 20 Battles" (it showed lowercase; fix is in `resolveLiveStepLabel` in `earningDisplay.js`).
- **Tests:** backend 573 pass / 4 fail, frontend 82 pass / 4 fail, frontend build ok. The 8 failures also failed on the previous `merge-main-test`: backend "admin form explains the USD fields...", "frontend direct-offer start only opens backend returned URLs", "offerwall reward shows the provider name...", "reward calculation and wallet code are untouched..."; frontend "Add Goal render path works with English/German selected", "goal label/description state is clear per language", "registry registers every locale file...". Tests that pinned our old design (German "Schnellzugriff", Landing/Footer alts, profile `flex-end`, old goal-label chain) were updated on purpose.

### Choices deliberately left as main has them (tell Harun, he decides)
- German footer shows "Quick Links" (English term); we had made it "Schnellzugriff".
- Landing marquee shows "Gift Card" in every language (hardcoded on main); we had localised it ("Carte Cadeau").
- Live Feed hover pill says "Earnd" (typo, also on main).
- Profile "Recent Activity" alignment is main's.
- UI language fallback is main's (English fallback for missing keys); our "translation unavailable" policy now applies only to offer text via `getOfferDisplayText`.
- Images: many old unused files remain in `frontend/public/coins` (main deleted them, we left them; harmless).

### Deploy state
- `origin/merge-main-test` is at commit `dcf7377` (pushed). The staging server (`/var/www/taskmint-staging`) needs a pull, frontend rebuild (`npm run build`), and PM2 restart (`taskmint-staging-backend` and `taskmint-ssl-frontend`) to deploy `dcf7377`.
- The live URL is `https://taskmint.itskode.com/`.
- Deploy commands for staging whenever new commits are pushed:
  ```bash
  cd /var/www/taskmint-staging
  git pull --ff-only origin merge-main-test
  git log --oneline -1
  pm2 restart taskmint-staging-backend
  cd frontend && npm run build && pm2 restart taskmint-ssl-frontend
  ```
  (Never run `pm2 restart all` as unrelated services run on the same VPS).

### Fixes implemented and pushed on `merge-main-test` (commits up to `dcf7377`)
- **`13c3ad4` (Goal step label fallback):** In `offerTranslations.js` / step display, when a Goal Key was generated from the English step label, it displays the English label cleanly in German and other languages instead of showing "nicht verfügbar" or raw keys.
- **`4a635cc` (Profile popup recent activity):** Right-aligned the coins and date column in `PublicProfileModal.jsx` across both mobile and desktop viewports.
- **`c38e49a` (VIP Bronze I, Leaderboard reset, Transaction lists):**
  - **VIP Bronze I Claim:** Fixed the bug where Bronze I was automatically marked as "Claimed" without granting bonus coins. Now displays the "Claim" button properly for users reaching Bronze I.
  - **Leaderboard Reset Bug:** In `backend/routes/leaderboard.js`, midnight reset (00:00 UTC) previously queried the new empty day, resulting in 0 winners. Fixed to evaluate the ended period (day, week, month) before distributing prizes and archiving.
  - **Transaction Lists:** Unified profile transaction history and completed offer lists to display `Goodpicks · Offer - Step`.
- **`4ee1e1a` (Daily bonus & promo code qualifying earnings with Hold):**
  - Updated Daily Bonus unlock and Promo Code 7-day earning requirement so that offer earnings currently on **hold** count towards the qualification threshold (e.g. user earns 5,000 coins from a large offer with hold; daily bonus unlocks).
  - Cancelled/rejected earnings and bonus coins do not qualify.
- **`65094f2` (Platform hold on Daily, Leaderboard, and VIP bonuses; Promo codes excluded):**
  - Applied `getEarningHoldDecision(settings, rewardAmount, now)` (using the platform-wide `earningHoldConfig` threshold and holdDays) to:
    * Daily Bonus claims (`POST /api/wallet/daily-bonus` in `backend/routes/wallet.js`)
    * Leaderboard period reset prizes (`resetLeaderboard` in `backend/routes/leaderboard.js`)
    * VIP level bonus claims (`POST /api/vip/claim/:levelKey` in `backend/routes/vip.js`)
  - Promo code redemptions (`POST /api/wallet/redeem-promo`) remain instant credit (`status: 'completed'`) regardless of hold settings, per Harun's request (*"bei promo codes nein, die werden eh immer niedrig sein; ja auch hold bei bonis bitte"*).
  - Updated `backend/utils/earningTypes.js` (`BONUS_HOLDABLE_TYPES`, `EARNING_HOLD_RELEASE_TYPES`) and `backend/utils/earningHoldJob.js` so the daily hold release job (`releaseEligibleEarningHolds` / `releaseEarningHoldTransaction`) releases matured bonus holds and credits `walletBalance` once, while keeping `REAL_OFFER_EARNING_TYPES` strictly for real offer earnings (so bonuses never count toward VIP progress or leaderboard rankings).
  - Tests: `backend/tests/phase38-bonus-holds.test.js` (6 new tests). Full backend suite: **590 tests, 586 pass, 4 fail** (only the 4 pre-existing failures).
- **`3c92f13` (Profile "Completed Offers" tab includes `direct_offer_reward`):**
  - Fixed `fetchOffersData` in `frontend/src/pages/Profile.jsx` (line 2725), which previously requested `/wallet/history?type=offer_reward%2Ccustom_offer_reward&limit=50` without `%2Cdirect_offer_reward`. That caused completed Goodpicks/Direct Offers to count in the top "3 Offers Completed" card (`dashboard-stats`) while the "Completed Offers" tab stayed empty. Now includes `direct_offer_reward`.
- **`dcf7377` (Omit `"Offer details unavailable"` in transaction lists for old legacy offerwall rows):**
  - Updated `getTransactionLines` and `getTransactionText` in `frontend/src/utils/earningDisplay.js` (and `PublicProfileModal.jsx`) so old October test offerwall transactions that were stored before `offerTitle` existed show cleanly as `Offerwall: Lootably` instead of `Offerwall: Lootably · Offer details unavailable`.

### Harun: latest feedback & pending requests (as of evening 2026-11-26)
1. **Hold on Bonuses (Daily Bonus, Leaderboard Bonus, VIP Bonus):**
   - **DONE (`65094f2`)**: Pushed to `origin/merge-main-test`. Ready to pull and restart `taskmint-staging-backend` on staging.
2. **Dummy Offerwalls Removal:**
   - Harun requested removing dummy / design-only offerwall placeholders from the Earn page so only real working offerwalls (**Goodpicks** and **Lootably**) remain visible. (Can be disabled in Admin -> Offerwalls).

### Next steps
1. **Deploy `65094f2` to Staging:**
   - Run `git pull --ff-only origin merge-main-test` and `pm2 restart taskmint-staging-backend` on `/var/www/taskmint-staging`.
2. **Offerwalls Display:**
   - Disable non-live offerwalls in Admin -> Offerwalls (or ensure only Goodpicks and Lootably appear on Earn).
3. **Client Verification:**
   - Send Harun confirmation that Bonus Hold (for Daily, Leaderboard, and VIP bonuses, excluding Promo Codes) is now live on staging alongside the earlier fixes.

## Session of 2026-11-27 (LATEST: read this first)

All work is on `merge-main-test` (worktree `C:\Users\farru\Documents\GitHub\GPT-merge-test`), pushed to origin. `origin/merge-main-test` = `6721d5f`. `delivery-postback-clean` does NOT contain these three commits.

### 1. `e2b7b70` Manual chargeback in admin Click Logs (Harun asked for it)
- `POST /api/admin/click-logs/:clickId/chargeback` (`manage_offerwalls`, reason required). The old conversions chargeback body was extracted into the shared helper `respondWithConversionChargeback` in `backend/routes/admin.js`; both routes use it, so the money path is `processReversal` (idempotent).
- Refuses with 400: manual offers ("charge back from the manual proof queue"), clicks with no credited reward, already charged back clicks, and multi-step clicks with more than one credited step ("charge back the specific step from the Conversions page").
- The Click Logs list returns `chargedBack: true` for reversed clicks. UI (`AdminDirectOffers.jsx`, Click Logs modal): credited click shows "Credited ✓" + amber "↺ Chargeback" button; afterwards "Charged back". Test: `backend/tests/phase39-click-log-chargeback.test.js`.

### 2. `9fb9da2` Chargeback did not take coins from the wallet (bug found by Harun on staging)
- Case: test user `dssdfsdf`, offer "test 2 acc click limit", 5,000,000 coins. After the chargeback "Lifetime Earned" dropped to 1,003 but the balance stayed 5,001,003.
- Cause: the reward was on hold and was released with the admin button `POST /api/admin/earnings-holds/release-now`. That route credited the wallet and set status `completed` but left `metadata.walletApplied = false`. `processReversal` uses `status === 'completed' && walletApplied !== false` to decide whether to deduct the wallet, so it only reduced `totalEarned`.
- Fix: release-now now sets `walletApplied: true` and `releaseState: 'completed'`; `reversalService.js` also treats `metadata.releasedAt` as proof the coins reached the wallet (covers rows released before the fix). The same release-now code exists on `origin/main` (taskmint.me), so the bug is there too until this goes live.
- NOT repaired automatically: the already-done chargeback of `dssdfsdf` (reversals are idempotent, so it will not run again). The 5,000,000 coins must be removed once by hand in admin (test user only).
- Tests: 2 new in `backend/tests/phase6-reward-reversal-service.test.js`.

### 3. `6721d5f` Test mode for Direct Offers (Harun: offer visible only to selected users, then live for all)
- Model `DirectOffer`: `visibility` (`'everyone'` default | `'selected'`) and `allowedUserIds` (User refs). Offers without the field are public (no migration needed).
- Admin create/edit: fields `visibility` and `allowedUsers` (emails or user IDs; array or text). `resolveDirectOfferVisibility` in `admin.js` rejects unknown users ("Unknown test user(s): ...") and `selected` with no users; max 200. On PUT, if only one of the two is sent, the stored other half is used. Admin responses include `allowedUsers: [{_id, email, displayName}]` (populated via `withAllowedOfferUsers`, which skips non-Mongoose objects so the old mocked tests keep working).
- User side (`routes/directOffers.js`): list filtered with `buildVisibilityClause(user._id)`; click and manual proof submit return 404 for non-testers (`canUserSeeOffer`); the tester list is never sent to users (`OFFER_PUBLIC_EXCLUDE` includes `-allowedUserIds`). Postbacks are unchanged.
- Rewards from a test-mode offer get `metadata.testOffer: true` (`rewardService.js`) and are excluded from the public Live Feed (`/api/public/recent-earnings` query and socket `buildNewEarningPayload`). They still count normally for the tester's wallet/stats.
- Admin UI: "Who can see this offer?" radio (Everyone (live) / Only selected test users) + textarea for emails; card badge "Test · N users"; button "Go live for everyone" (PUT `{ visibility: 'everyone' }`, tester list kept).
- Scope: only Direct Offers. Main's Goodpicks/custom offers have no test mode (ask Harun if he wants it there too).
- Tests: `backend/tests/phase40-offer-test-mode.test.js` (6 tests); `phase10-offer-goals.test.js` updated to the shared exclude list. Also verified end to end on a real in-memory replica set (create/validation, tester sees and starts, other user neither sees nor starts, reward hidden from feed, go live, back to test mode, legacy offer public).

### Test totals (after `6721d5f`)
- Backend 600 tests: 596 pass, 4 fail (pre-existing: "offerwall reward shows the provider name...", "admin form explains the USD fields...", "reward calculation and wallet code are untouched...", "frontend direct-offer start only opens backend returned URLs").
- Frontend 86 tests (`node --test tests/*.test.js`): 82 pass, 4 fail (pre-existing: locale registry, 2x "Add Goal render path", "goal label/description state"). `npm run build` ok.

### Lootably test (Harun asked for a new one)
- Cannot be faked from outside: the webhook checks the secret header, placement ID and the IP allowlist (`LOOTABLY_WEBHOOK_ALLOWED_IPS`). It needs a real offer completed through the Lootably offerwall on staging (or a test tool in Lootably's dashboard, if they have one; not confirmed).

### Deploy state
- Staging must pull `6721d5f`: `cd /var/www/taskmint-staging && git fetch origin && git pull --ff-only origin merge-main-test`, `cd backend && npm install`, `cd ../frontend && npm install && npm run build`, `pm2 restart taskmint-staging-backend`, `pm2 restart taskmint-ssl-frontend` (never `pm2 restart all`), hard refresh. Rollback point: `e2b7b70` (before that `dcf7377`).
- Nothing of this is on taskmint.me.

### Next steps
1. User deploys `6721d5f` on staging; removes the 5,000,000 coins from `dssdfsdf` by hand.
2. German message for Harun (chargeback fix + test mode) was drafted in chat; send it.
3. Harun tests: Click Logs chargeback, test mode (tester sees, others do not, go live), Lootably real offer.
4. Open from before: dummy offerwalls on Earn (disable in Admin -> Offerwalls), Harun's desktop/mobile check of main's design, Fiverr order release, new features (spin/packs/album) only after scope and payment are agreed.

### 4. `0138cbb` Harun's feedback of 2026-11-27 (office)
- **Negative balance.** Chargebacks via `processReversal` always went below 0 (`$inc`, no floor). The 0 Harun saw came from the manual admin adjustment `PUT /api/admin/users/:id/balance`, which floored the balance at 0 (old code from April, also on main). Removed that floor, and the same floor in `/referral-holds/release-now` and `/earnings-holds/release-now` (releasing a hold on a negative balance would have erased the debt). Withdrawals/avatar purchase already block when the balance is too low.
- **dssdfsdf repair (manual, admin):** Harun's -5,000,000 adjustment only removed the ~4.9M that was there (floored to 0). After deploy: Admin Logs -> `ADJUST_BALANCE` for dssdfsdf shows `prevBalance` (X); add one more adjustment of `-(5,000,000 - X)` so the balance becomes X - 5,000,000.
- **Chargeback notification names the offer:** `buildChargebackNotification` / `getChargebackOfferLabel` in `backend/services/notifications/offerRewardMessage.js` ("<offer>" single step, "<offer> - <step>" multi-step, fallback description/provider/"an offer"). Used by `reversalService.js` (Conversions, Click Logs, direct offers), `offerwalls.js` auto-chargeback, and both admin chargeback routes. Title "Offer Chargeback", message `Your reward for "<label>" was charged back: -1.000 coins.`; `notificationLocalizer.js` translates it for de/fr/es/ur. Old notifications keep their old text.
- **Conversions filter by user:** `GET /api/admin/conversions?user=` accepts an ObjectId or part of a username/email (case-insensitive, max 50 users); new input "User (name, email or ID)" in `AdminConversions.jsx`.
- **Coin sound:** `NotificationContext.jsx` played the sound only for `offer_reward` and `custom_offer_approved`; Goodpicks/direct rewards (`direct_offer_reward`) were silent. Now `COIN_SOUND_TYPES` = offer_reward, direct_offer_reward, custom_offer_approved (also when the reward goes on hold), and the first earning notification of a user with no earlier notifications also sounds. Browsers only play audio after the user has clicked on the page once. Notifications are polled every 5 s.
- Tests: `backend/tests/phase41-negative-balance-chargeback-notice.test.js`, `frontend/tests/coin-sound-and-chargeback-text.test.js`. Totals: backend 606 / 602 pass / 4 fail; frontend 88 / 84 pass / 4 fail (all 8 pre-existing); build ok.
- Deploy: pull `0138cbb`, restart `taskmint-staging-backend`, rebuild frontend, restart `taskmint-ssl-frontend`.

### 5. `b29ed0d` Conversions filters apply while typing
- On staging the user filter looked broken: `AdminConversions.jsx` only applied filters (all of them, not just the new one) when **Refresh** was clicked. Filters now reload the list automatically, 350 ms after the last keystroke or select change. Frontend only. Tests: frontend 84 pass / 4 fail (pre-existing); build ok.

### Staging test result (2026-11-27, done by the user)
- `0138cbb` + `b29ed0d` deployed on staging and **all tests passed**:
  1. Minus balance: adjusting testtheway by more than its balance gives a negative balance (no floor at 0).
  2. Conversions user filter (name / email / ID; no match gives an empty list).
  3. Chargeback notification names the offer: "Radi Shadow Legends - Register" (multi-step) in EN and DE.
  4. Coin sound on Goodpicks/direct rewards.
- Still to confirm: dssdfsdf balance repair (`-(5,000,000 - X)`, see section 4) and the German message to Harun about these fixes.
- Nothing of this is on taskmint.me (`main` untouched).

### 6. `42f4d4d` Approve single steps of multi-step offers in Click Logs (Harun, 2026-11-27)
- Before: Click Logs refused multi-step offers ("approve from the Conversions page"), but Conversions only lists steps whose postback arrived, so a step could not be credited manually.
- Now: Approve on a multi-step click opens a "Step to approve" dropdown; credited / charged back / pending steps are disabled. Backend `POST /api/admin/click-logs/:clickId/approve` takes `goalKey`; one step per user + offer + step (`getDirectOfferRewardIdentity`, same as postbacks), amount from the click-time `goalsSnapshot`, credited via `processReward`, transaction id `manual:<clickId>:<goalKey>`. Click lists carry `goalSteps` (state per step) and show "x/y steps credited". Clicks created before the offer had steps cannot be step-approved. Chargeback of a click with several credited steps still goes through the Conversions page.
- Test `backend/tests/phase42-click-log-step-approve.test.js`. Totals: backend 609 / 605 pass / 4 fail; frontend 88 / 84 pass / 4 fail (all pre-existing); build ok.
- Deploy: backend restart + frontend build.

### Harun's VIP / daily bonus worry (answered; see section 7 for the follow-up)
- Double claim is NOT possible: `VipClaim` has a unique index on user + level ("Already claimed"); daily bonus is once per UTC day (`lastDailyBonusClaim`). After a chargeback only `totalEarned` drops (old behavior), so a level shows "Locked" again, but no second bonus is paid.
- Real gap: a user keeps a bonus reached with an offer that is later charged back. Proposal sent to Harun: on chargeback, cancel that user's VIP/daily bonuses that are still on hold. Waiting for his answer.
- Harun also wrote "the account still has 0 balance, no minus" while his own screenshot shows dssdfsdf at -39.950; asked which account he means.

### 7. `0a8769a` VIP notified once; charged-back offers leave the lists (Harun, 2026-11-27 evening)
- Harun: minus works (dssdfsdf went negative after HE adjusted it; our message wrongly said we did). Bonuses are never on hold (small amounts), so "cancel held bonuses on chargeback" is dropped. VIP progress going back after a chargeback is accepted.
- **VIP:** `processVipLevelUp` (`backend/utils/vipUtils.js`) skips levels already claimed (`VipClaim`) or already notified (`vip_level_up` notification with `metadata.levelKey`). No more "claim your 50 coins" for a level that cannot be claimed again.
- **Charged-back offers:** `resolveOfferLifecycle` (`offerGoalCompletion.js`) returns `reversed` for single-step chargebacks (as before) and now for multi-step offers with no step left to earn (every step credited or charged back; `groupOfferCreditState` collects `reversedGoalKeys`). Offers with an open step stay active. Frontend `isOfferClosed` (completed or reversed) hides them on Home/Earn/Goodpicks; Goodpicks History shows red "Chargeback" text (`goodpicks.chargeback` in all i18n files). `POST /api/direct-offers/click/:offerId` returns 409 without a link for reversed offers.
- Old tests that pinned "reversed stays resumable" (phase30/31/32) were updated to the new rule. New `phase43-vip-renotify-chargeback-offer.test.js`. Totals: backend 615 / 611 pass / 4 fail; frontend 89 / 85 pass / 4 fail (all pre-existing); build ok.
- Deploy: backend restart + frontend build.

### 8. `116d4e5` Daily bonus 100% after claim, VIP re-notify, single proof message (Harun, 2026-11-28)
- **Daily bonus:** after a claim, `GET /api/wallet/daily-bonus-status` returned tomorrow's gate with `earned` 0 ("0 / 1.200, earn more"), which looked like a reset after a chargeback. The streak never reset (`lastDailyBonusClaim` is untouched by chargebacks). Now, once claimed, today stays complete: `earned = required` (100%), `rewardToday` = claimed day, `rewardTomorrow` = day streak+1. Harun's rule: claimed stays 100%, user keeps going; users with many chargebacks get banned anyway.
- **VIP:** the "already notified" skip from `0a8769a` hid valid notifications (dssdfsdf had crossed levels before with the 5M test). Now only claimed levels are skipped.
- **Manual offer:** "Proof submitted" was shown twice; the success line is hidden while the submission is pending.
- Tests `phase44-daily-bonus-claimed-display.test.js`, updated `phase43`. Totals: backend 618 / 614 pass / 4 fail; frontend 89 / 85 pass / 4 fail (pre-existing); build ok.
- Still waiting for the user's go-ahead: offerwall chargeback reduces `totalEarned` (VIP progress) like Goodpicks, and an offerwall chargeback of a held reward must not deduct the wallet (`reverseLegacyOfferTransaction` in `offerwalls.js` ignores hold).

### 9. Offerwall chargebacks work like Goodpicks + Lootably simulation tool (home, 2026-11-27 evening; on `merge-main-test`)
- Harun: "offerwalls müssen genauso funktionieren wie goodpicks". `reverseLegacyOfferTransaction` (`backend/routes/offerwalls.js`) now uses the `processReversal` rule: `totalEarned` (VIP progress) always goes back; the wallet is debited only if the reward was `completed` and its coins reached the wallet (`walletApplied !== false` or `releasedAt` set). A reward still on hold is reversed without touching the wallet. Held linked (non-referral) rows no longer debit the wallet either. It reads the row with `new: false` to see the pre-chargeback status. Tests: 4 new in `phase25-offerwall-callback-atomicity.test.js`. Backend totals: 622 / 618 pass / 4 fail (pre-existing).
- `backend/scripts/simulate-lootably-webhook.js`: run ON the staging server in `backend/` to send a real-format Lootably webhook to `127.0.0.1:<PORT>` (secret header from `.env`, `X-Forwarded-For` = first allowed Lootably IP, which works because `trust proxy` is 1). Needs `--yes`, `--user <mongoId>`, `--event approved|rejected|pending`, `--txn <id>`, `--coins N` for approved, optional `--offer`, `--goal`/`--goal-desc` for multi-step. It really credits/charges back that user: staging test users only. Needs Lootably enabled in admin and `OFFERWALL_ADAPTER_LOOTABLY_ENABLED=true`.
- Security note: if backend port 5055 is reachable from the internet (not only via Nginx), anyone could fake `X-Forwarded-For`; they would still need the webhook secret. Check the firewall when convenient.

### Next steps (current)
0. Deploy the chargeback fix on staging, then run the Lootably simulation (credit, then chargeback; once with a held reward) and check wallet, VIP progress, daily bonus, notification and sound.
1. Send Harun the German summary of `0138cbb` / `b29ed0d` and ask him to retest on staging.
2. Open from before: disable dummy offerwalls (Admin -> Offerwalls, keep Goodpicks and Lootably); remove the admin "Featured Offers" section (waiting for the user's "kar do"); Lootably real-offer test; VIP claim double-request race (offered, not approved); new features (spin/packs/album) only after scope and payment are agreed.

## Session of 2026-11-28 (LATEST: read this first)

All on `merge-main-test` (worktree `C:\Users\farru\Documents\GitHub\GPT-merge-test`), pushed. `origin/merge-main-test` = `c7ce25a`. Staging deploy state unknown: check `git log --oneline -1` on the server.

### Answers given to Harun (code verified, no change)
- Everything (daily bonus progress, VIP progress, leaderboard, affiliate commission, bonus-code 7-day rule, Live Feed, coin sound, chargeback notice) uses `REAL_OFFER_EARNING_TYPES` = offerwall (`offer_reward`) + Goodpicks/direct + custom, so offerwall and Goodpicks count the same. Bonuses themselves never count.
- Held earnings count for leaderboard (statuses completed+hold) and VIP (`totalEarned` grows at credit, also when held).
- Leaderboard and chargeback: a reward counts in the period it was earned; on chargeback its tx becomes `reversed` and drops out of running daily/weekly/monthly rankings. Prizes already paid (period closed) stay. Harun decided: **no automatic take-back of leaderboard prizes**, and **admin adjustments stay in the feed as "Bonus"**.

### 1. `06e6fa3` Live Feed bonus chips + mouse drag
- `getBonusFeedDisplay` (`frontend/src/utils/earningDisplay.js`): Leaderboard / "Place N" (rank from metadata or description "Rank #N"), Daily Bonus / "Day N" (from "Streak: N"), VIP / level (from "VIP Bonus — Bronze I" or metadata tier+rank), "Bonus Code", "Affiliate Earnings", "Mission", "Bonus" (admin adjustment). No hover popup for these. English labels like the offer chips.
- `referral_reward` added to the public feed. `LiveEarningsBar.jsx`: desktop mouse drag scrolls the feed (pointer events, a drag does not open the profile); touch already swiped; older items load at the end.

### 2. `0fc357b` Withdrawal chips + privacy fix
- Chip shows only the payout name: Litecoin / PayPal / gift-card brand from `metadata.brand` (e.g. Amazon; old rows "Gift Card") / "Book"; hover only for books (book title). Harun wrote "Buch"; we used "Book" (ask if he wants German).
- **Privacy fix:** the public feed now sends withdrawals through `sanitizePublicWithdrawal` (`backend/utils/earningFeed.js`): only method, gift-card brand and book title. `main` does not have this yet; include it in the go-live (Harun was asked whether to bring it to main earlier on its own). Details in the chat history, not here.

### 3. Desktop logo blur (`cce9cbb`, `70deba1`, `bb63d6a`)
- First two attempts were wrong (removing a `rotate(0deg)` layer, then a 0.3 stroke on the wordmark; stroke reverted). Real cause, measured in headless Chrome on the real staging page via CDP: the logged-out Landing page has its own logo in `Landing.jsx`, drawn at `height=28.53` (98% of the 29 viewBox) at `y=25.73`. Fix: desktop logo box 161x30 with `viewBox 0 0 161 30` (logo 1:1 at y=25); logged-in Header logo group 29px. Measured gain is modest (~6% more solid pixels). Remaining softness is normal SVG anti-aliasing at 29px on 1x screens; options for Harun: bigger logo (e.g. 34px) or a screen-optimised logo from his designer; also ask about Windows display scaling. A Poppins text version was tested and rejected (shapes differ, colour fringes). Scratch tooling: `scratchpad/logo/cdp.js` (CDP screenshot + computed styles), not in the repo.

### 4. `c7ce25a` Real-time Live Feed for everything + offerwall sections
- One rule in `earningFeed.js`: `FEED_EARNING_TYPES` (offers + daily_bonus, admin_adjustment, promo_code, leaderboard_reward, vip_reward, referral_reward; completed/hold, amount > 0, not testOffer) and withdrawals (pending/completed, always sanitized). Used by both the REST feed and `buildNewEarningPayload`/`broadcastNewEarning`.
- Broadcast added after: daily bonus, promo code, withdrawal (`wallet.js`), VIP claim (`vip.js`), book order (`books.js`), admin adjustment (positive only), custom-offer referral commissions (2 places in `admin.js`), offerwall referral + signup bonus (`offerwalls.js`), Goodpicks/direct referral (`rewardService.js` side effects, referrer loaded by id). Leaderboard's own partial `io.emit` replaced by the shared broadcast.
- Offerwalls: `buildOfferwallSections` (`frontend/src/utils/providerOrder.js`) no longer adds Goodpicks to Surveys (Gaming & App only). Home hides the Surveys section + filter tab and Earn hides the Surveys tab (opens Gaming) when no survey wall is enabled. Admin Surveys tab unchanged (ordering only).
- **Manual step for the user:** in Admin -> Offerwalls (staging and later taskmint.me) disable CPX, Torox, Prime Surveys, Ayet, AdToWall, RevU, AdGem, AscendMedia (adscend); keep Goodpicks and Lootably.
- Updated old tests that pinned the previous rules (phase13, phase20 Goodpicks-in-Surveys; phase34 "withdrawal never broadcast"). New tests: `backend/tests/phase45-live-feed-withdrawal-privacy.test.js`, `frontend/tests/live-feed-bonus-chips.test.js`.

### 5. Later on 2026-11-28: logo snapping reverted, coin sound file, dummy offerwalls deleted
- `4867004` rounded the desktop logo path coordinates to whole pixels ("hinting"); it looked sharper only at exactly 100% zoom and distorted letters on zoomed/scaled screens. **Reverted in `b9c9648`**: original paths everywhere (shared in `frontend/src/components/brand/logoPaths.js`); the 1:1 whole-pixel placement from `bb63d6a` stays. Do not try more code tricks: offered Harun a bigger logo (34-36px) or a screen-optimised logo from his designer.
- Coin sound (`4867004`, kept): `playCoinSound` plays `/sounds/coin.mp3`, falls back to the old synthesized tone. **`02b6a5a` added the MP3**: `frontend/public/sounds/coin.mp3` = Pixabay "Cash Register (Kaching) - Sound Effect" by Modestas123123 (id 125042, 3 s, ~100 KB, Pixabay Content License). Downloaded via headless Chrome (pixabay.com blocks curl; the cdn URL itself is fine). Sound plays only for `offer_reward`, `direct_offer_reward`, `custom_offer_approved` notifications (confirmed with Harun).
- Admin has two pages: **Offerwalls** (ON/OFF per wall, drives the Earn page via `settings.offerwallProviders[].enabled`) and **Providers** (`provider-configs`, postback secrets only, no effect on Earn). Harun switched the dummies OFF himself.
- `2557e78`: the 8 design-only offerwalls (cpx, torox, primeearn, ayet, adtowall, revu, adgem, adscend) are removed from `Settings.js` defaults and from `getSingleton`'s backfill (which re-adds missing ids on every load). Existing DBs: run once `node backend/scripts/remove-dummy-offerwalls.js` (dry run) then `--yes` ($pull of those 8 ids only). Staging: pending; taskmint.me: at go-live. Postback routes/adapters and frontend logo maps were left untouched. To add a real wall later: put it back in the schema default + `stdProviders`, then integrate its adapter. Test `phase46-remove-dummy-offerwalls.test.js`; backend 633 / 629 pass / 4 fail (pre-existing); frontend 98 / 94 / 4.
- Fiverr order: Harun asked to extend by 1 week (the user does it on Fiverr).
- `f283ec3`: Home "Featured Offers" row had a wheel handler (also on main) that turned vertical wheel scrolling into sideways card movement; removed. The row still moves by mouse drag, trackpad swipe or Shift+wheel; lazy loading stays on `onScroll`. The Live Feed bar keeps its wheel-to-sideways scrolling (Harun asked for feed scrolling).
- Harun (good night message): he will test everything on staging tomorrow, then the work should go to taskmint.me. He thinks spin/packs/album will be quick; scope and price are still not agreed (no coding before that).
- Tests after `02b6a5a`: backend 633 / 629 pass / 4 fail; frontend 100 / 96 pass / 4 fail (all pre-existing); build ok.

### Test totals (after `c7ce25a`)
- Backend 629: 625 pass, 4 fail (pre-existing: offerwall provider name, admin USD form, reward/wallet untouched, frontend direct-offer start URLs).
- Frontend 97: 93 pass, 4 fail (pre-existing: locale registry, 2x Add Goal render, goal label/description). Build ok.

### Coin sound
- The current sound is synthesized (one sine tone in `playCoinSound`, `frontend/src/contexts/NotificationContext.jsx`), not a file. Harun wants a real "kaching". Suggested free sources: Pixabay sound effects, Mixkit. When Harun/user provides an MP3: put it in `frontend/public/sounds/coin.mp3`, play it with `new Audio`, keep the synth as fallback.

### Fiverr order
- Order has about 1 day left (2026-11-28). The user is asking Harun whether to extend again, what is still open, and for how many days (German message drafted in chat).

### 6. Main merged into `merge-main-test` again (2026-11-30, office)
- Harun: his developer added more on `main`. `merge-main-test` now contains `origin/main` = `7ab51a9` (merge commit `691b070`, tests follow-up `f19ef6d`; tip `f19ef6d`). New from main: admin Overview statistics (`6b451c4`: `/admin/user-activity`, reworked `overview-stats`, `SummaryMetricCards`, `UserActivityChart`) and community chat per language (`7ab51a9`: socket rooms `joinChatRoom`/`joinAdminChat`, `chatActivity` event, `ChatMessage.language`, `chatLang` cookie, `utils/chatLanguage.js`, `LanguageToggle` chat variant).
- No merge conflicts. Verified our work is intact: the merge changed only main's 18 files (`git diff bce85d3 HEAD`), our markers are all still present (coin sound, cron switch via `utils/cronSchedule.js`, Click Logs step approve, chargeback notice, daily bonus display, `isOfferClosed`, Conversions user filter).
- One test followed main's design: `phase30-locale-registry.test.js` now reads the 10-language list from `frontend/src/utils/chatLanguage.js` (main moved it out of `LanguageToggle.jsx`). Totals: backend 635 / 631 pass / 4 fail; frontend 100 / 96 / 4 (all pre-existing); build ok.
- Deploy: backend restart (server.js, chat.js, admin.js changed) + frontend build.

### 7. Lootably testing (2026-11-30 / 2026-12-01, no code change)
- **Simulation done on staging** with `backend/scripts/simulate-lootably-webhook.js` for test user testtheway (`6b0745a51d76a62d81ae0f35`). `sim-001` was sent approved with 500 coins, then rejected. Both returned HTTP 200 `1`. The balances before and after were not noted, so wallet/VIP/notification effects are not confirmed. The user decided Harun should test Lootably himself.
- Harun's questions and the answers drafted for him (German, points 1-5):
  - **How we tested:** a script on the server sends the same webhook Lootably sends.
  - **Conversion Webhooks:** our backend expects these (JSON body, header `X-Lootably-Webhook-Secret`, events approved / pending / rejected; pending is ignored). Staging URL: `https://taskmint.itskode.com/api/offerwalls/webhook/lootably`. The secret must equal `LOOTABLY_WEBHOOK_SECRET` in the backend `.env`.
  - **Currency Reward Rounding:** keep "Floor". `lootablyWebhook.js` rejects a non-integer `currencyReward`.
  - **Lootably support:** the test postback is sent from their publisher dashboard.
- **"Internal error while trying to load offers"** appears at the bottom of the Lootably list in our iframe. The cause is not known yet. Hypotheses:
  - the placement domain does not match on Lootably's side;
  - the iframe `sandbox` attribute in `frontend/src/components/offers/OfferwallModal.jsx:174` (`allow-scripts allow-same-origin allow-popups allow-forms allow-popups-to-escape-sandbox`). The wall URL is `https://desktop-wall.lootably.com/?placementID=..&sid=<userId>` (`frontend/src/utils/providerUrl.js`).
- **Test guide given to the user** (results pending):
  - **Test A:** on staging as testtheway, open DevTools → Network, filter `lootably`, and scroll to the bottom of the list. Screenshot the failing request (Headers and Response). Then open "Open Lootably in a new tab" and scroll there too:
    - error there as well: Lootably-side, Harun asks Lootably support;
    - no error there: our iframe is at fault; adjust `sandbox` on `merge-main-test`.
  - **Test B:** in the Lootably publisher dashboard, check the webhook URL and that the secret matches (do not share the secret). Send a test approved postback (sid testtheway, 100 coins), then a rejected one. Check:
    - Admin Postback Logs;
    - balance +100, then back;
    - notification and kaching sound.
  - **Warning:** if the webhook URL points to taskmint.me (live), switching it to staging sends real users' conversions to staging. Ask Harun first, or switch it back right after the test.

### 8. Lootably audit (2026-12-02, from Harun's dashboard screenshots; nothing deployed yet)
**Staging `.env` check (2026-12-02, masked grep by the user):** `LOOTABLY_WEBHOOK_ALLOWED_IPS` held PLACEHOLDER TEXT instead of IP addresses (so every real Lootably webhook and the dashboard Test button were refused with "Source IP is not in the configured Lootably allowlist"; our old simulator "passed" because it used that text as the forwarded IP), and `DISABLE_CRON_JOBS=true` was missing. `LOOTABLY_SECRET` is an unused leftover. The other Lootably variables were present. **Fixed in code by `ce522b6`**: `readAllowedIps` keeps only valid IPs and warns about the rest; with none, the adapter reports not configured (webhook 503, admin card shows it). Still to do on the server: put Lootably's real IPs in the variable (from Lootably's docs/support, or read `sourceIp` of a refused test in Admin -> Postback Logs and confirm it with Lootably), add `DISABLE_CRON_JOBS=true`, restart with `--update-env`.

**Lootably documentation audit (2026-12-02; pages: documentation.lootably.com `configuring-your-placement`, `conversion-webhooks`, `postbacks`, `offerwall-integration`):**
- **IPs:** the docs publish NO IP list. Only: "Conversion Webhooks are sent from a fixed set of Lootably egress IPs. If your system firewalls inbound traffic, please reach out to business@lootably.com to receive the latest list." So an IP allowlist is optional on Lootably's side; the documented authentication is the `x-lootably-webhook-secret` header (no HMAC). Our adapter currently REQUIRES a non-empty allowlist, which blocks everything until Lootably sends the list and would silently stop rewards if their IPs ever change. Recommended: ask business@lootably.com for the list AND make the allowlist optional (enforced only when set); secret + placement id + header/body checks remain.
- **Webhook spec matches our implementation:** POST JSON; headers `x-lootably-webhook-id|timestamp|secret|type` (type always equals body `event`); body `event` + `data` (`placementID`, `userID`, `transactionID`, `offerName`, `offerID`, `revenue`, `currencyReward`, `offerType` singlestep|multistep, `goalID`/`goalDescription` for multistep, `extraSubIDs`). Events: approved = passed fraud rules, pending = under review, rejected = fraudulent, will not be paid. Response: any `2xx` acknowledges, anything else (or a timeout) is a failure; up to 5 resends. Our handler answers 200 `1` on success/ignored/unknown user, 400 on failed verification, 503 when not configured.
- **Postbacks never send chargebacks** ("today, postbacks are only sent with a '1' status") and expect the body `1`; our server answers `0` on purpose. Only the `rejected` webhook reverses a reward, so the old Postback URL should be cleared. The docs do not say whether having both configured causes duplicates.
- **Embed:** the docs only show the snippet as an image; the dashboard's Integration Link/iFrame (wall.lootably.com, no sandbox, `allow="clipboard-write"`) is what we now use. The docs do NOT mention a Website URL/domain requirement, so the empty Website URL is only a weak hypothesis for the "Internal error" (ask Lootably).
- **Test buttons are not documented** (what userID/transactionID they send is unknown). Known gap: an approved webhook with `currencyReward` 0 (floor rounding of a tiny offer) is refused with 400 by `parseLootablyWebhook`, so Lootably would retry 5 times; it should be acknowledged without crediting (not changed yet).

**Done after the audit (commit `41c5196`):** the IP allowlist is now OPTIONAL. `LOOTABLY_WEBHOOK_ALLOWED_IPS` empty/unset = no IP check (secret, placement id, header/body checks still required); real IPs = enforced; text without any valid IP = fail closed (`getAllowlistMode` in `lootablyWebhook.js`). The user removed the variable from the staging `.env`. Also: an approved webhook with `currencyReward` 0 is acknowledged (200 `1`, no credit) instead of a 400 retry loop; fractions/negatives are still refused. When Lootably sends its IP list (email business@lootably.com), it can be added back. Tests: backend 642 / 638 pass / 4 fail (pre-existing).

**Lootably TEST RESULT (2026-12-02 night, staging, with the dashboard Test buttons; code `41c5196`, allowlist variable removed):** approved (userID = a real staging user, currencyReward 100, transactionID `lt-test-001`) -> Postback Logs `accepted`, coins +100, "Offer Credited" notification, kaching sound, Live Feed entry. Rejected (same userID + transactionID) -> `accepted`, mapped status `reversed`, balance back, "Offer Chargeback" notification. Lootably's webhooks came from at least TWO source IPs (`159.89.240.20`, `45.55.107.76`), so a fixed allowlist would have needed the full list from Lootably; keeping the allowlist optional was right. Findings from the test: (1) the test form added a trailing TAB to `offerName`, our sanitizer then dropped the whole title ("Offer details unavailable" in the Live Feed, "Lootably" in the chargeback text); fix = trim first (`sanitizeOfferTitle`, test `phase49`). (2) After the chargeback the header balance and the Live Feed entry did not update until a refresh: the offerwall reversal branch did not push the wallet update (the credit path did); fix = `emitWalletUpdate` after a winning reversal (test in `phase26`). Both fixes were committed in `745d6da`, deployed on staging and re-tested by the user the same night (credit shows the offer name, balance drops to 0 live on chargeback): **Lootably is functionally complete on staging.** Still open for Lootably: (a) in the Lootably dashboard clear the old Postback URL and set the Website URL, (b) reset the webhook secret / postback secret / API key (they were exposed) and put the new `LOOTABLY_WEBHOOK_SECRET` on the server, (c) confirm the "Internal error" is gone after the iframe fix (`35effd9`), else email business@lootably.com, (d) optional multistep Test (percentageComplete 50, goalName, goalID), (e) at go-live point the three webhook URLs at taskmint.me and set the same env on the live server. Known leftover: a charged-back reward stays in already-open Live Feeds until reload (the REST feed already excludes reversed rows).

**Code facts (verified in the repo):**
- Credit only through the JSON webhook `POST /api/offerwalls/webhook/lootably` (`backend/services/offerwalls/lootablyWebhook.js`, route in `routes/offerwalls.js`). Event comes from header `x-lootably-webhook-type` AND body `event` (must match): `approved` credits `data.currencyReward` as TaskMint coins (positive integer required), `pending` is acknowledged and ignored, `rejected` reverses (chargeback rules from section 9 of 2026-11-27). Identity: `transactionID` (+ `goalID` for multistep).
- The adapter is active only if ALL of these are set in the backend `.env`: `LOOTABLY_WEBHOOK_SECRET`, `LOOTABLY_PLACEMENT_ID` (must equal the placement id in Lootably), `LOOTABLY_CURRENCY_REWARD_IS_COINS=true`, `LOOTABLY_WEBHOOK_ALLOWED_IPS` (comma separated, exact Lootably source IPs; request IP is `req.ip`, `trust proxy` = 1) and `OFFERWALL_ADAPTER_LOOTABLY_ENABLED=true`. Otherwise the webhook answers 503 `0`. A wrong secret / IP / placement id answers 400 `0` and writes a rejected row in Admin -> Postback Logs with the reason.
- **Test results can mislead:** a callback for a user id that is not a Mongo user is logged as `ignored: User not found` but answered `200 1` (success). So Lootably's "Test" button can look green while nothing was credited. `data.userID` must be a real TaskMint Mongo `_id` (the iframe `sid` is `mongoUser._id`). Check Postback Logs, not only the Lootably result.
- The old GET `/api/offerwalls/postback/lootably` is deliberately disabled (answers 200 `0`, plus one admin alert per day "callbacks refused").

**What the screenshots show (Lootably placement, id in the iframe URL; secrets were visible in the screenshots and chat):**
- Currency: Coin/Coins, pre-split rate 1000 per $1, split to user 80%, rounding Floor, so a $1.00 offer pays 800 coins (matches TaskMint's 1000 coins = $1). We credit `currencyReward` directly; the admin "conversion ratio" of Lootably is not used for webhook credits. Change the user share in Lootably, not in our admin.
- Webhooks tab: approved / pending / rejected all point to `https://taskmint.itskode.com/api/offerwalls/webhook/lootably` (correct, because the type is read from the header). Webhook secret header is `x-lootably-webhook-secret`.
- **Postback tab still has the OLD postback URL** `http://<server ip>:5055/api/offerwalls/postback/lootably?user_id=...` (raw IP, plain http, internal port 5055). Our server refuses it by design, so Lootably sees failures and may retry, and the admin gets the daily "refused" alert. **Harun must clear it** (Lootably recommends webhooks anyway). Port 5055 should also be closed to the internet (only Nginx should reach it).
- General tab: **Website URL is empty**, name "Internal Placement". Possible cause of "Internal error while trying to load offers" (hypothesis, ask Lootably support). Set it to the real site URL.
- Official embed in the dashboard is `https://wall.lootably.com/?placementID=...&sid={USER_ID}` with an iframe WITHOUT sandbox and `allow="clipboard-write"`. We used `desktop-wall.lootably.com` with a sandbox: fixed in `35effd9` (wall.lootably.com default, old host mapped, no sandbox for Lootably only). Not yet deployed or verified in a browser.
- API tab: Lootably Offers API V2 (`POST https://api.lootably.com/api/v2/offers/get`, needs apiKey + user IP). Option for later: render Lootably offers in TaskMint's own design instead of the iframe. Not needed now. Promotions: none.
- Rotate after testing: webhook secret, postback secret and API key were exposed in chat/screenshots (use "reset" in the dashboard, then update `LOOTABLY_WEBHOOK_SECRET` on every server).

**How to test (for Harun, real flow):** sign up a new test account on staging, get its Mongo id from Admin -> Users, in Lootably Webhooks use the Test button for approved (userID = that id, small amount) and check Postback Logs, balance, notification, kaching sound, Live Feed; then rejected with the same transaction id (coins back). A real offer can take days (Lootably reports via approved after the partner confirms).

**Go-live for Lootably:** set the same five env vars on the live server, switch all three webhook URLs to `https://taskmint.me/api/offerwalls/webhook/lootably`, clear the old Postback URL, make sure the live code contains the adapter (main does).

### 9. Staging and taskmint.me share ONE MongoDB (found 2026-11-28/29, important)
- Staging `.env` `MONGODB_URI` points to the same cluster/database (`gpt-platform`) as the live site. Everything tested on staging (test users, balances, chargebacks) is in the live database.
- Live's older code re-adds missing standard offerwalls on every load (enabled). Therefore `remove-dummy-offerwalls.js --yes` is useless until live runs the new code; **do not run it now**. Switch the dummies OFF in Admin -> Offerwalls instead (OFF entries are not touched). Run the script at go-live.
- Both backends ran the midnight jobs (leaderboard prizes, referral hold release, streak warnings) on the same database, which can pay twice. `bce85d3` added `DISABLE_CRON_JOBS=true` (`backend/utils/cronSchedule.js`). **Staging `.env` must contain `DISABLE_CRON_JOBS=true`** (restart with `--update-env`); the log line `[CRON] DISABLE_CRON_JOBS=true ...` confirms it. Past nights may have double-paid: check leaderboard prize and referral release transactions since the first staging deploy.
- Recommended: give staging its own copy of the database. Waiting for Harun's decision.

### 10. Lootably finished on staging; how it was tested; go-live plan (2026-12-02/03)
- **Lootably is done on staging** (commits up to `745d6da`): approved and rejected Test webhooks from Lootably's own dashboard credited and reversed coins correctly, the offer name shows, the header balance updates live on chargeback, kaching sound plays. The user reset nothing yet: still open are clearing the old Postback URL (done by the user), filling Website Name/URL (staging URL while testing, `https://taskmint.me` at go-live), resetting the webhook secret (then `LOOTABLY_WEBHOOK_SECRET` on the server + restart + a new Test with a fresh transactionID), and the "Internal error" check after the iframe fix. A German "how to run the same test yourself" message for Harun was drafted in chat (new staging test account, copy its Mongo id from Admin -> Users, Test approved with transactionID X, then Test rejected with the same X and revenue > 0; do not press the Tab key inside the Lootably form).
- Signup on staging can fail with "Access denied. VPN, proxy..." (`middlewares/fraudCheck.js`, proxycheck.io). Admins and users with `fraudExempt` are never blocked; otherwise turn the VPN off or use another network.
- **Go-live plan (NOT started; the user will push to `main` only when Harun says so, never before):**
  - Checked with git on 2026-12-02: `origin/main` = `7ab51a9` is an ancestor of `merge-main-test`, so moving `main` to `merge-main-test` is a fast-forward (0 commits missing, 133 ahead, 210 files changed: frontend 62, backend 124). Frontend design files (Footer, Landing, Header, DailyBonus, Wallet...) are identical to `main`.
  - Recommended route: a Pull Request `merge-main-test` -> `main` that Harun/his developer approve, then Harun runs his usual `git pull` on the live server. Do not run the test branch directly on live (`main` would lag and his developer's next push could overwrite our work).
  - Before: Harun's developer stops pushing to `main` during the change; MongoDB backup (Atlas snapshot or `mongodump`; the database is shared with staging); a quiet hour.
  - Live `.env` additions: `LOOTABLY_PLACEMENT_ID`, `LOOTABLY_WEBHOOK_SECRET` (the new one), `LOOTABLY_CURRENCY_REWARD_IS_COINS=true`, `OFFERWALL_ADAPTER_LOOTABLY_ENABLED=true`, optional `LOOTABLY_IFRAME_URL`/`LOOTABLY_OFFERWALL_URL`, `PUBLIC_APP_URL` (base for the admin postback URL, `routes/admin.js` ~408). Do NOT set `DISABLE_CRON_JOBS` on live (staging only). `LOOTABLY_WEBHOOK_ALLOWED_IPS` stays empty/unset (the allowlist is optional; Lootably uses several IPs).
  - Deploy: pull, backend `npm install`, frontend `npm run build`, restart only the exact PM2 names (never `pm2 restart all`). Then `node backend/scripts/remove-dummy-offerwalls.js` (dry run, then `--yes`) once; never run `backfill-offerwall-identities.js` on live. Then in the Lootably dashboard: three webhook URLs and the Website URL to taskmint.me, old Postback URL empty.
  - Smoke test on live with a test user: login, Earn page (only Goodpicks + Lootably), Lootably wall scrolled to the bottom, Lootably Test approved/rejected with a new transactionID, a Goodpicks offer, Withdraw page, admin Overview and Postback Logs.
  - Rollback: back to `7ab51a9` (git reset/checkout + restart); database changes are additive, so old code runs fine. The old code re-adds the removed dummy offerwalls as ON, so switch them OFF in Admin -> Offerwalls after a rollback.
  - Things users will notice (all requested by Harun): Live Feed chips and real-time bonuses/withdrawals, Goodpicks only under Gaming and an empty Surveys section hidden, chargebacks also lower VIP progress, bonus holds, new admin pages (Direct Offers, Click Logs chargeback, Conversions, Postback Logs), direct-offer test mode, kaching sound only for offer rewards, the withdrawal privacy fix (live currently exposes withdrawal payout details through the public feed API until this ships).
  - Decide with Harun before go-live: what to do with the staging test accounts and test coins that live in the shared database (ban/delete).

### 11. Harun's feedback after the Lootably test (2026-12-03, commit `b66fa25` on `merge-main-test`)
- Harun confirmed on staging: Lootably credit and chargeback work, negative balance works, the "Internal error" is gone (it was the old `desktop-wall.lootably.com` host inside a sandboxed iframe; the official embed is `wall.lootably.com` without sandbox).
- **Label:** Live Feed / lists show only the provider ("Lootably", like "Goodpicks"), not "Offerwall: Lootably" (`getLiveFeedDisplay`, `earningDisplay.js`).
- **Daily Bonus bar live:** `NotificationContext` fires `taskmint:earnings-changed` (`utils/earningsEvents.js`) when a reward or chargeback notification arrives; `DailyBonusContext` refetches (debounced 600 ms). Before, it only loaded at login.
- **Chargebacks / admin Activity show the source:** the Profile Chargebacks tab rows are the reversed original reward transactions (`wallet.js` history, `status:'reversed'`), so `getTransactionText(tx)` is used there and in `AdminUsers.jsx` Activity. A separate `transactionType:'chargeback'` row (Goodpicks path only) still shows its description without a source (not changed: money path).
- **Manual hold release (new):** Admin -> Users -> Activity, a "Release now" button on held rows. `POST /api/admin/transactions/:id/release-hold` (`manage_withdrawals`) calls `releaseEarningHoldTransaction({force:true, releasedBy})` (`utils/earningHoldJob.js`: `force` only skips the `holdUntil` date; same idempotent claim, wallet credit once, `metadata.releasedBy = admin:<id>`), pushes the wallet live, audit log `MANUAL_HOLD_RELEASE_TX`. Referral holds are refused here. Before this, only "release ALL holds" in Admin Settings and the nightly job existed.
- **Postback Logs:** filters now apply by themselves (they only changed state before; the list reloaded only on Refresh); menus renamed; the page explains accepted / ignored / rejected / duplicate. It is a diagnostics page (why did a user not get coins); no actions there.
- **Conversions page** lists only `Conversion` rows = Goodpicks/direct offers (postback + manual proofs). Offerwall (Lootably) credits have no Conversion row; see Postback Logs and the user's Activity.
- **Cover image quality:** upload keeps 1200 px / webp 0.9 (was 800 / 0.85); cards show it at ~167 px. The image is never enlarged, so a small source stays blurry; the admin form now says to use a square image of at least 800x800 px. Existing offers keep their old stored image until re-uploaded. Note for later: covers are stored as data URLs inside the offer and sent in the offers list, so many large covers make that response big; hosting files would be the real fix.
- **New payout methods in the Live Feed:** a developer adds the id to `Transaction.method` enum (`models/Transaction.js`), adds the method in Settings (`withdrawalMethods`, admin UI), and optionally one line in `WITHDRAWAL_METHOD_LABELS` (`earningDisplay.js`); without a label the id is capitalised automatically. The feed itself does not filter by method.
- Tests: backend 651 / 647 pass / 4 fail, frontend 111 / 107 / 4 (pre-existing), build ok. Deploy: backend restart + frontend build.

### 12. `main` updated to `b66fa25` (2026-12-03, Harun's go-ahead)
- Harun relayed his developer: "tell him to merge it in main branch smoothly then push it". The user then said "ok push to main".
- Fast-forward only: `origin/main` `7ab51a9` -> `b66fa25` (`git push origin origin/merge-main-test:main`). No force, no merge commit, no conflicts.
- Checked before the push: frontend 111 tests / 107 pass / 4 fail, build ok; backend only the 4 known failures (some test files had to be run with `--test-force-exit` on the office PC because the process did not exit).
- **The live server deploy is NOT done or not confirmed.** It is not known whether taskmint.me deploys automatically from `main` (`frontend/vercel.json` exists), and the live folder / PM2 names have not been checked.
- Rollback: `7ab51a9`.

### 13. Live (taskmint.me) already deployed automatically + corrections (2026-12-04)
- Live server `217.160.51.219`, folder `/var/www/gpt-platform` (`backend/`, `frontend/`, `deploy.sh`, `webhook.js`, both untracked). The public checks show the push to `main` **auto-deployed**: the live frontend was rebuilt 2026-12-03 10:31 UTC and contains the new code; `api.taskmint.me` serves the new routes. So `webhook.js` almost certainly runs `deploy.sh` on a push to `main`: **every future push to `main` goes live immediately.**
- **Correction:** staging does NOT share the live database. Public totals: `api.taskmint.me` 20 users; staging and `gpt-platform-backend.onrender.com` (the Vercel preview `gpt-jet-one.vercel.app`) both 85. Sections 9, 10 and 12 that say "staging and live share one MongoDB" are wrong: staging shares with the Render preview.
- **Correction:** the live API is `https://api.taskmint.me`. `https://taskmint.me/api/...` returns the frontend HTML with 200, so a webhook pointed there would look successful and lose rewards. Lootably webhook URL for live: `https://api.taskmint.me/api/offerwalls/webhook/lootably`; `PUBLIC_APP_URL=https://api.taskmint.me`.
- **Done on live (2026-12-04):** removed `DISABLE_CRON_JOBS=true` (it had ended up in the LIVE `.env` and stopped all scheduled jobs; it belongs to staging only), added `PUBLIC_APP_URL=https://api.taskmint.me` (`BACKEND_URL` was already set), `.env.backup-<date>` kept on the server; backend `gpt-backend` (PM2) restarted, no crash loop. Lootably env variables are present. `webhook.js` now redeploys only for `refs/heads/main` (before, a push to ANY branch rebuilt and restarted live); original saved as `webhook.js.bak`.
- Live layout: `/var/www/gpt-platform`, PM2 `gpt-backend` + `webhook` (port 9000), `deploy.sh` = git pull main, frontend `npm install` + build (nginx serves it), backend `npm install --omit=dev` + `pm2 restart gpt-backend`. Live database: Atlas cluster `taskmint` (no database name in the URI), `mongodump` not installed.
- Live settings: Goodpicks ON, **Lootably OFF** (turn ON in Admin -> Offerwalls at go-live); 7 dummy offerwalls present but OFF (dry run done).
- **Done (2026-12-04):** database backup on the live server `/root/db-backup-2026-12-03T20-42-02` (434 documents, 21 users; contains user data, keep private); webhook filter verified (a push to `delivery-postback-clean` did not restart live); `www.taskmint.me` now 301-redirects to `https://taskmint.me` (line added in `location /` of `/etc/nginx/sites-enabled/gpt-frontend`, backup `/root/gpt-frontend.nginx.bak`; `/deploy` untouched); `remove-dummy-offerwalls.js --yes` run (7 removed; second run "Nothing to remove").
- **Open:** turn Lootably ON in live Admin -> Offerwalls; Lootably dashboard: three webhook URLs to `https://api.taskmint.me/api/offerwalls/webhook/lootably`, Website URL `https://taskmint.me`; live smoke test with a LIVE test user id (approved + rejected Test); then ban that test user; reset the exposed Lootably secrets (update `.env` + `pm2 restart gpt-backend`); delete the server backup once go-live is confirmed good.

### 14. GO-LIVE COMPLETE (2026-12-04)
- Lootably turned ON in live Admin -> Offerwalls; Lootably webhooks + Website URL point to live. Live tests passed (user confirmed "all ok"): wall opens and scrolls without the "Internal error", approved Test credited 100 coins, rejected Test charged them back.
- Remaining small items (user): ban the live test account used for the Lootably test; reset the exposed Lootably secrets (webhook secret -> live `.env` + `pm2 restart gpt-backend`; staging `.env` too if staging is still used); delete `/root/db-backup-2026-12-03T20-42-02` after a few quiet days; staging can be shut down (keep `DISABLE_CRON_JOBS=true` while it runs, its database is shared with the Render/Vercel preview).
- **Every push to `main` deploys to live automatically** (webhook.js, main only). Harun's developer must `git pull` first and never force push.
- Support promise sent to Harun (draft): bugs in our work are fixed after the order; new features, others' changes and third parties are not included.

### Next steps (current, 2026-12-04)
1. Harun tests taskmint.me (German message drafted in chat: what is new, please test login / Earn / Goodpicks / Lootably / withdrawal on PC and phone). Fix what he reports on `merge-main-test`; push to `main` only with the user's explicit OK (it goes live immediately).
2. When Harun is satisfied: user marks the Fiverr order delivered. Promised: bugs in our work are fixed afterwards; new features, others' changes and third-party problems are separate.
3. User's small items: ban the live Lootably test account; reset the exposed Lootably secrets (new webhook secret into live `backend/.env`, `pm2 restart gpt-backend`; staging too while it runs); after a few quiet days delete `/root/db-backup-2026-12-03T20-42-02` on live; shut staging down when no longer needed.
4. Later, agreed or open: Plarium direct offer together with Harun via the admin panel (no programming expected; he asks for postback info help), Harun's new landing page, spin reward feature (scope and price not agreed yet), admin "Featured Offers" removal (waiting for "kar do"), VIP claim race, cover images stored as files instead of data URLs.
5. Optional: sound check on live (coin sound plays only for offer rewards), Lootably "Internal error" stayed gone.

## Session of 2026-12-05 (LATEST)
- `origin/main` = `36138bd` (developer: new landing page, cookie banner, translations). `merge-main-test` was fast-forwarded to it.
- Commit `5914c7a` on `merge-main-test` (worktree `GPT-merge-test`): old admin "Featured Offers" removed (users only get already approved custom offers; start/submit answer 410); Goodpicks placeholder offers removed; new `OfferwallHeader.jsx` for all offerwall popups (provider logo box like Lootably, TaskMint logo centred).
- Pushed later the same day; push to `main` only with the user's explicit OK (deploys live).
- Tests: frontend 111 / 104 pass / 7 fail, backend 654 / 649 / 5, build ok. Same failures before and after this change. New since the developer's commit `6cd00c9`: two Live Feed tests (hover popups for bonus, withdrawal and single-step offers are back, reverting Harun's earlier request) and the logo paths test (new landing page). Not changed; ask Harun.
- Popups were checked in headless Edge with a temporary preview page (desktop and 360 px), not with a logged-in account.

## Cash Spin: how it is built, rules and procedures (2026-12-05)

### Status
- Agreed with Harun: **the spin only**. Pack opening and the collection album are a later, separately agreed part.
- Code is on `merge-main-test` (worktree `C:\Users\farru\Documents\GitHub\GPT-merge-test`), pushed. **Live since 2026-12-06** (see "Go-live of Cash Spin" below). New work is still tested on staging first; `main` only when the user says it is OK.
- Commits: `5914c7a` (old Featured Offers and Goodpicks placeholders removed, one offerwall popup header; not part of the spin), `6aa8dfb` (Live Feed bonus popups removed again), `5f0c056` (Cash Spin), `2031a4b` (design match, live spin count), `c47db38` (Harun's feedback: header restored, TaskMint design, admin statistics).
- Staging deploy of `5f0c056` was done and tested by the user. `c47db38` was deployed and checked by the user on 2026-12-05 (menu, page, statistics with 2 spins). **`0f063ef` (admin heading white in dark mode) and `9b8f95a` (never "$0.00 more" to the next spin) need a frontend rebuild on staging unless done.** Harun on 2026-12-05: bar looked full (cause: 69,998 coins, 2 short of the next spin; count was right); no sound on his iPhone (sound works on PC; silent switch suspected, not confirmed); asked whether spins expire one by one (yes).

### Product rules (Harun)
- 1 spin for every $5 (5000 coins) of **offer** earnings (`offer_reward`, `custom_offer_reward`, `direct_offer_reward`). No daily spin, no limit, amounts accumulate ($2 + $3 = 1 spin). Held earnings count immediately. Admin balance adjustments and bonuses do not count.
- Reversal / chargeback takes spins away. If they were already used, the count goes negative (e.g. -1) and has to be earned back. Money already won is not taken back.
- Spins expire after 30 days (added after the price was agreed). The page shows the number of spins and the expiry.
- The page shows dollars; the wallet is credited in coins (1000 coins = $1). Spin wins can go on hold like other bonuses. A spin win is a bonus: it does not raise `totalEarned` (VIP, leaderboard).
- Live Feed: only wins from $1, labelled "Cash Spin".
- No demo spins. **No win probabilities and no "What you can win" list on the user side.**
- 10 languages (en, de, fr, es, it, pl, pt, ru, tr, ur).
- The server alone decides the result; reel cards are random each time.

### Design rule (replaces the earlier "identical to spin.html" rule)
- Harun, after seeing staging on 2026-12-05: **do not change the header**; Cash Spin is its own page, linked in the profile menu next to VIP Status; fonts and design must be TaskMint's, not the demo's; the current spin count must be visible, also when negative; admin statistics.
- User's decision: page frame, headings, fonts, colours as on the VIP page (Bricolage Grotesque / Poppins); reel, cards, coin, animation, popup, confetti and sounds stay as in the designer's `spin.html`, with TaskMint fonts.
- Width (Harun, 2026-12-05): the Cash Spin page is as wide as the Daily Bonus page (1328px), not the narrow VIP banner.
- Live Feed (Harun, same day, `bc83cc2`): popup shows only the step (multi-step offers) or the book title, without "Earnd" and amount; name and amount share one baseline (older layout, not caused by the spin work). **`bc83cc2` needs a frontend rebuild on staging.**
- The designer's package is `TaskMint_CashSpin.zip` in the `GPT-main` folder (untracked, do not commit).
- `Header.jsx` equals `36138bd` except for the added "Cash Spin" menu entries.

### Reward table (default odds, admin can change)
| Reward | $0.01 | $0.02 | $0.05 | $0.10 | $0.20 | $0.50 | $0.75 | $1 | $2 | $5 | $10 | $25 | $50 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| % | 32 | 24 | 17 | 12 | 7 | 4 | 1.6 | 1.2 | 0.7 | 0.3 | 0.13 | 0.05 | 0.02 |

Average about $0.15 per spin (target 15-20 cents; Harun chose this table). Levels: Common up to $0.75, Rare $1-$5, Legendary $10-$25, Jackpot $50.

### How it works
- `backend/utils/cashSpin.js`: constants (rewards, default weights, 5000 coins per spin, 30 days, feed minimum 1000), weight validation (13 numbers, max 2 decimals, total exactly 100), average, `resolveSpinConfig(settings)`.
- `backend/services/spin/spinLedger.js` (pure): state = `counted` earnings, unused spin `lots` with expiry, `debt`. New completed/hold earnings add `floor(new total / 5000) - floor(old total / 5000)` spins (debt is paid first). A counted earning that is no longer completed/hold removes spins: its own unused ones (also expired ones), then the newest available, then debt. The spin that expires first is used first.
- `backend/services/spin/spinService.js`: **the ledger is synced lazily** when status or spin is requested, so reward, hold and reversal code is untouched. A spin runs in one transaction (`runAtomic`): account saved first with a version check (a double click gets `busy`), reward from `crypto.randomInt`, hold decision (`getEarningHoldDecision`), wallet, `Transaction` (`spin_reward`, `sourceType: 'spin'`, `walletApplied: false` when held), `SpinPlay`.
- Models: `SpinAccount` (one per user), `SpinPlay` (log of every spin with the weights used). `Settings.cashSpin = { enabled, startAt, weights }`. `spin_reward` is in `BONUS_HOLDABLE_TYPES`, so the existing hold job releases it.
- API (`routes/spin.js`, mounted at `/api/spin`, login required): `GET /config` (enabled?), `GET /status` (rewards, spins, nextExpiry, expiringNext, progressCoins, coinsPerSpin), `POST /` (uses one spin; returns amount, status, holdDays, balance, new counts; error codes `no_spins`, `busy`). The request body is ignored. The Live Feed broadcast is delayed 9 s so it does not reveal the result before the reel stops.
- Admin (`routes/admin.js`): `GET/PUT /api/admin/cash-spin`, primary admin only, audit log `UPDATE_CASH_SPIN`. Page `pages/admin/AdminCashSpin.jsx` (on/off, 13 odds, total check, average per spin).
- **Off by default.** `startAt` is set at the first switch-on and kept afterwards; only earnings from then on give spins.
- Frontend: `pages/CashSpin.jsx`, `pages/CashSpin.css` (generated once from the design, scoped under `.tm-spin`; edit with care), `utils/spinReel.js` (cards, near miss, confetti, sounds), `hooks/useCashSpinEnabled.js`, route `/dashboard/cash-spin`, `public/assets/spin/coin_spin.webp`. Texts in `i18n/*.json` under `spin` (translations written by the agent, not checked by native speakers). Labels for `spin_reward` in `earningDisplay.js`, `TransactionHistory.jsx`, `Profile.jsx`, `Landing.jsx`, `AdminUsers.jsx`.
- The spin count refreshes on balance change, on window focus and every 15 s (never during a spin).
- Menus: "Cash Spin" right after VIP Status in the desktop profile menu, the mobile profile menu and the mobile "More" popup (third row of tiles). No top bar link. Entries and page are hidden when the spin is off.
- Statistics: `services/spin/spinStats.js` (read-only), `GET /api/admin/cash-spin/stats?range=1d|7d|30d|custom&from=&to=` (primary admin), `pages/admin/CashSpinStats.jsx` below the settings. In the period: spins used, total won (paid / on hold), how often each amount came up. "Now" (independent of the period): open spins and minus spins with user counts, computed in memory from all earnings because the ledger is only saved when a user opens the page. This reads all earnings since `startAt` on every request; revisit if it gets slow.

### Harun's feedback of 2026-12-05, third round (`3625072`)
- Subtitle styled like Daily Bonus (12/14px, text colour). Heading already matched.
- Admin page: settings left, statistics right from 1280px; new box "Average win per spin" (chosen period and all time).
- **Staff permission `manage_cash_spin`** ("Cash Spin (odds + statistics)", given on the Staff page by the primary admin) now guards all three `/api/admin/cash-spin` routes and the menu. It replaces "primary admin only" above. Whoever holds it can change odds; changes are in the Audit Log. `GET/PUT /api/admin/settings` no longer include `cashSpin`.
- **Security, found on the way:** `GET /api/books/debug` returned all platform settings without a login. Removed on `merge-main-test`. **It is still on `origin/main` (live)** until the next push to `main`.
- Deployed on staging by the user (`3625072`).
- Test odds Harun asked for (staging only, set in the admin): $0.01-$5 = 1 each, $10 = 30, $25 = 30, $50 = 30. **Restore afterwards** to the default table above ($0.01 32, $0.02 24, $0.05 17, $0.10 12, $0.20 7, $0.50 4, $0.75 1.6, $1 1.2, $2 0.7, $5 0.3, $10 0.13, $25 0.05, $50 0.02). Test spins are counted in the staging statistics.

### After the third round (2026-12-05/06)
- Harun tested on staging: everything works ("klappt alles").
- **Test odds: restore not confirmed.** Check Admin > Cash Spin on staging: "Average per spin" must show $0.151 (the test odds show $25.596). Must be checked before going live.
- Harun: the site cannot go live while pack opening is missing.
- Harun asked for a new feature, "Goodsurveys": own survey offerwall like Goodpicks (design reused), surveys fetched from survey providers by API, including every survey offerwall integrated later. **Not agreed, no code.** A German reply limiting the scope was drafted; not known whether it was sent.

### Go-live of Cash Spin (2026-12-06)
- On the user's go-ahead, `main` was fast-forwarded `36138bd` -> `3625072` (9 commits). Rollback: `36138bd`.
- Live auto-deploy confirmed on the server: commit `3625072`, "Deploy complete", `gpt-backend` online (restart count 289 -> 290), `GET /api/books/debug` 404 (security hole closed on live), `GET /api/spin/config` 401.
- **The spin is off on live** until switched on in the live admin. Do not switch it on before Harun says so. Live odds are separate from staging; check "Average per spin" shows $0.151 before switching on.
- Not yet confirmed: browser check on live (login, Earn page, Admin > Cash Spin).
- Seen in the live backend error log, not changed: CORS refusals for origin `https://217.160.51.219:443` (requests via the bare IP) and "[FraudCheck] Failed to save fraud log: userId is required". `npm install` reports 27 vulnerabilities.
- Harun offered to have two survey offerwalls added the same night; **postponed**: they will be integrated together with the pack opening work (he will send names, access and postback docs then). His other developer continues on `main` meanwhile and must `git pull` first and never force push. After that developer's work, bring the new `main` into `merge-main-test` before starting the packs.
- Offerwall popup header (`5914c7a`, one header for all offerwall popups) is part of what went live.
- **2026-12-07, update from Harun:** his developer pushed `840972d` to `main` (landing page CSS only: mobile animation; four old files in `docs/` were deleted in that commit). `main` deploys to live by itself, so live already has it (to check on the server: `git log --oneline -1` in `/var/www/gpt-platform` shows `840972d`). "Update your server" meant the live server, not staging. `merge-main-test` was fast-forwarded to `840972d` and pushed; updating staging is optional (frontend build only).
- **Survey offerwalls** (planned here; TheoremReach is built, see "TheoremReach survey wall" below): TheoremReach first, then CPX Research (Harun has publisher accounts for both; his logins are NOT stored here, they need an e-mail code and are handled by the user). Agreed separately from the spin and the packs. Needed from each dashboard: postback/webhook format with all parameters, how the request is signed (secret/hash), source IPs, currency settings (conversion rate, split), test button. Follow the Lootably pattern: adapter in `backend/services/offerwalls/adapters.js`, env variables on live, `https://api.taskmint.me/api/offerwalls/webhook/<id>` style URL, test approved + rejected with a new transaction id. Harun should change the shared password afterwards.
- **Answer given to Harun (split):** the server credits the reward the provider sends (Lootably `currencyReward`, coins, `LOOTABLY_CURRENCY_REWARD_IS_COINS=true`). Conversion rate and the split to the user (Lootably shows 80%) are computed in the provider's dashboard, so the split is changed there with no server change. The pre-split rate must stay 1000 (1000 coins = $1); a change only affects new conversions. A new offerwall still needs its own adapter.
- Pack opening: rules are being collected (1 pack per $5, 3 cards, 100 cards in 3 rarity levels, duplicates allowed, one-time $250 for the full set held like other large amounts, about $8-9k of earnings on average to complete, packs never expire, admin settings and statistics). Design files expected in 1-2 weeks. No code yet.

### Deploy on staging
```bash
cd /var/www/taskmint-staging && git status -sb && git fetch origin
git checkout merge-main-test && git pull --ff-only origin merge-main-test
cd backend && npm install            # only needed if backend files changed
cd ../frontend && npm install && npm run build
pm2 restart taskmint-staging-backend  # only if backend changed
pm2 restart taskmint-ssl-frontend     # never pm2 restart all
```
Then Ctrl+Shift+R. Staging: `https://taskmint.itskode.com/`.

Going live (only with the user's explicit OK): every push to `main` deploys taskmint.me by itself (see the go-live section above for the layout). After it, the spin is still off until switched on in the live admin.

### Test procedure on staging (never on live)
1. Admin > Cash Spin: switch on, save, reload.
2. Admin > Users > test user: copy "User ID (MongoDB)". On the server:
```bash
cd /var/www/taskmint-staging/backend
node scripts/simulate-lootably-webhook.js --yes --user USER_ID --event approved --coins 15000 --txn spin-test-1   # 3 spins
node scripts/simulate-lootably-webhook.js --yes --user USER_ID --event rejected --txn spin-test-1                 # chargeback
```
Use a new `--txn` for every new test. The reward may go on hold (Admin > Users > Activity > "Release now"); releasing must not add spins.
3. Check: spin, Collect, balance, History "Cash Spin", Live Feed only from $1, negative count after using spins and charging back, German and mobile.
4. Header unchanged with the spin on and off; Cash Spin in all three menus; Admin > Cash Spin > Statistics for each range.

Done by the user on 2026-12-05: 3 spins from a held 15,000 reward; release added no spins; one spin won $0.01 (balance 15,000 to 15,010, not in the feed); chargeback plus a new 10,000 left 1 spin; balance 10. **Not yet seen on staging:** the negative count screen, a win of $1 or more in the feed, a held spin win, German/mobile, changing odds in the admin.

### Tests in the repo
- Backend: `cd backend && node --test --test-force-exit` (plain `npm test` does not exit on this PC). Last: 672 / 668 pass / 4 fail: "offerwall reward shows the provider name", "admin form explains the USD fields", "reward calculation and wallet code are untouched", "frontend direct-offer start only opens backend returned URLs". New: `tests/phase48-cash-spin.test.js`.
- Frontend: `cd frontend && node --test tests/*.test.js` and `npm run build`. Last: 111 / 106 pass / 5 fail: locale registry, logo paths, Add Goal render (English, German), goal label/description state.
- Database behaviour was also checked on an in-memory MongoDB replica set (parallel requests give one spin, chargeback to -1 and earning it back, held win credited once). That script was temporary and is not in the repo.

### Open
- Harun to confirm: only earnings after switch-on count; an expired unused spin costs nothing on a later chargeback; "near miss" stays.
- Restore the staging test odds (see above).
- Seen, not changed: `earning_released` is missing in the Notification model enum (hold release notification fails); header menu overlaps the logo at 1024-1100 px also without the spin; admin page headings are white on light.

## TheoremReach survey wall (2026-12-07, Harun: "jetzt schon", 70 %)
- Developer's `840972d` is on `main` (landing.css, and it deletes 4 files in `docs/`); `merge-main-test` was on it.
- Built on `merge-main-test`: `services/offerwalls/theoremReach.js` (signature checked against the dashboard's published example), adapter in `adapters.js`, route `GET /api/offerwalls/postback/theoremreach`, signed wall link per user in `routes/wallet.js` `/settings`, provider `theoremreach` (default OFF, category surveys), logo-less card shows the name. Script `backend/scripts/simulate-theoremreach-callback.js`. Test `phase51-theoremreach.test.js`.
- Env (backend/.env): `THEOREMREACH_API_KEY`, `THEOREMREACH_SECRET_KEY`, `THEOREMREACH_CALLBACK_URL` (exactly the dashboard callback URL), `OFFERWALL_ADAPTER_THEOREMREACH_ENABLED=true`.
- Dashboard app "TaskMint" (App ID 26190, login contact@taskmint.me): exchange rate 700, Coin/Coins, Server-side, Include Reversals = Enabled, callback URL staging `https://taskmint.itskode.com/api/offerwalls/postback/theoremreach`; for live `https://api.taskmint.me/api/offerwalls/postback/theoremreach`.
- A reversal takes back the whole original reward of that `tx_id`.
- Tests: backend 679 / 675 pass / 4 fail, frontend 111 / 106 / 5 (known), build ok. Deployed on staging afterwards (next line). `main` untouched.
- Staging (2026-12-07, user): deployed, env set, dashboard Test Callback 200 with security passed, provider switched ON, wall opens in the popup with rewards in coins (surveys locked until the user does the Profiler). User reported the steps done; the simulated credit/chargeback output was not shown to the agent.
- Open: logo file from Harun; Harun tests on staging; go-live only with the user's OK: live `.env` (4 variables, callback `https://api.taskmint.me/api/offerwalls/postback/theoremreach`), dashboard callback URL to live (one URL per app, staging then stops receiving), push to `main`, switch ON in live admin, "Request to go live" in the dashboard.
- A German status message for Harun (test it on staging, logo question, live only after the OK) was drafted in chat; no reply yet.
- `c8f85b5` (2026-12-07): Harun asked for the TheoremReach logo: `public/coins/theoremreach.svg` (their wordmark, navy text) and `theoremreach-white.svg` (dark mode cards), checked in headless Edge. Staging needs a frontend rebuild.
- `26c740f` (2026-12-08, Harun): large gap between "Gaming & App Offers" and "Surveys" on the dashboard closed (`Home.jsx`: removed `minHeight: 337px`; section gap now equals the space above Gaming: 32 / 40 / 56px). Checked in headless Edge with fake login and data; frontend 111 / 106 / 5 (known), build ok. Staging needs a frontend rebuild; not on `main`.
- Next wall: CPX Research (Harun, 2026-12-07; he sends the login code). No CPX work yet; old CPX leftovers in the code: route without adapter, hardcoded app id in `providerUrl.js`.
- Waiting on the user: staging frontend rebuild for `c8f85b5`; CPX login with Harun's code, then screenshots of the CPX integration/postback settings (secret hidden). A German answer for Harun ("fully integrated and tested?": test callback ok, credit/chargeback simulated, no real survey completed yet, TheoremReach approval still needed) was drafted in chat.

## CPX Research survey wall (2026-12-08)
- From home (night of 2026-12-07/08): `26c740f` on `merge-main-test` closes the large gap between Gaming offers and Surveys on Home (client request).
- The user logged in to publisher.cpx-research.com and put `CPX_APP_ID` (32283), `CPX_HASH_KEY`, `OFFERWALL_ADAPTER_CPX_ENABLED=true` in the staging and local `.env` (local file has the first two twice, same values).
- Done (`25885c1` and the popup logo fix): server-signed wall link (`services/offerwalls/cpx.js`, `secure_hash = md5(userId-key)`, set in `/api/wallet/settings`), hardcoded link removed, provider `cpx` default OFF in Surveys, removed from the dummy-cleanup list. Existing logos used. Test `phase52-cpx.test.js`. Backend 682 / 678 pass / 4 fail, frontend 111 / 106 / 5 (known), build ok.
- **NOT done: postback crediting.** There is no `cpx` adapter, so `/api/offerwalls/postback/cpx` refuses callbacks; do not switch CPX on for users yet. Public docs describe no postback. Needed: screenshot of the dashboard "Postback Settings" (parameters, hash formula, server IPs, test tool; secret hidden). If the hash does not cover amount and user, require CPX's IP allowlist.
- Then: adapter, simulate script, dashboard currency Coins 700 per $1, staging test.

### CPX: where it stands (end of 2026-12-08 update)
- Branches: `merge-main-test` = `13724a0` (pushed). `origin/main` = `840972d`, untouched; nothing goes to main until Harun says so.
- The user was given the staging deploy commands (pull to `13724a0`, restart `taskmint-staging-backend`, rebuild frontend, restart `taskmint-ssl-frontend`). **Not yet confirmed as run.** This build also carries the TheoremReach logo and the Home gap fix.
- Waiting on the user: (1) after deploy, Admin -> Offerwalls -> CPX on (staging only), open it under Earn -> Surveys, do not complete a survey (no coins would arrive); check the old `cpx` entry shows under Surveys. (2) Screenshot of dashboard app 32283 -> Postback Settings with the secure hash hidden; set currency Coins, 700 per $1. (3) Remove the duplicate `CPX_APP_ID` / `CPX_HASH_KEY` lines in local `backend/.env`.
- Next code step after the screenshot: `cpx` adapter in `adapters.js`, disabled response, `offerwallConversion.js` note, phase26 adapter list, `scripts/simulate-cpx-postback.js`, tests, then give the exact staging postback URL. The expected parameters (status 1/2, `trans_id`, md5 hash) are unconfirmed; do not code them from assumption.

### CPX postback built (2026-12-09, `1101d34`; supersedes "NOT done" above)
- Spec from the dashboard's Postback Settings: `status` 1 completed / 2 canceled, `trans_id`, `user_id`, `amount_local`, `type`, `hash = md5(trans_id-appSecureHash)`; CPX sends only from `157.90.97.92` and `2a01:4f8:d0a:30ff::2`.
- `cpx` adapter (`services/offerwalls/cpx.js`, `adapters.js`): hash AND source address are both required (the hash covers neither user nor amount). Optional `CPX_POSTBACK_ALLOWED_IPS` replaces the two addresses. Reward = `amount_local` in coins; one credit per `trans_id`; status 2 reverses; other status is refused. Script `scripts/simulate-cpx-postback.js` (run on the server only).
- Tests: backend 685 / 681 pass / 4 fail (known), frontend 111 / 106 / 5 (known), build ok. Also checked over real HTTP on an in-memory MongoDB: foreign and spoofed addresses refused, credit, repeat, chargeback, no re-credit.
- Staging postback URL (dashboard "Main Postback URL"): `https://taskmint.itskode.com/api/offerwalls/postback/cpx?status={status}&trans_id={trans_id}&user_id={user_id}&amount_local={amount_local}&amount_usd={amount_usd}&type={type}&hash={secure_hash}`. Live later: same with `https://api.taskmint.me`. Expert postback fields stay empty.
- Waiting on the user: **set a new Security Hash** in the CPX app (the old one was visible in a screenshot) and put it in staging and local `.env` (and live at go-live); Currency Factor 700 (it was 1000 in the screenshot, bonus factor 700); deploy staging; enable CPX there; test with the dashboard's "test Postback" button using a staging test user (it may credit real coins), check Admin -> Postback Logs. Whether staging sees CPX's real address through Nginx is not yet verified.
- Not on `main`.
- 2026-12-09, staging: the user reports both simulations (credit and chargeback with test user `6ac1540db2a7be8f606fc843`) done; the output was not shown to the agent. The dashboard's test button needs CPX's account manager ("test mode must be enabled"), so a call from CPX's real servers is still untested. Payment details are missing in the CPX account (Harun's job).

## Earn page: counter removed, header and Live Feed stay on top (2026-12-09, `d5573db`)
- Harun asked: remove the Total Users / Total Paid counter from the Earn page (landing page keeps it), no big gap there, and keep header + Live Feed at the top on desktop like on mobile.
- `pages/Home.jsx`: counter block and its `/public/stats` call removed; `pt-5 lg:pt-8` above "Featured Offers".
- `components/layout/DashboardLayout.jsx`: header/feed wrapper is `lg:sticky` (mobile stays `fixed`); the root uses `lg:overflow-x-clip` because `overflow-x: hidden` stops sticky from working. Applies to every dashboard page.
- Checked in headless Edge with a fake login (1920/1440/1024/390 px, scrolled, dark mode, profile dropdown, the other dashboard pages). The Live Feed had no real entries there, so its popups were not clicked. Frontend tests 111 / 106 / 5 (known), build ok. Backend unchanged.
- On `merge-main-test`, not on `main`. Staging needs only a frontend rebuild.

## Working rules used in this project
- **Keep this file updated continuously (user, 2026-12-09):** add every key item (Harun's messages, decisions, commits, test totals, deploy results, open questions, risks) in the same turn it happens, commit and push to `delivery-postback-clean`; never skip an item.
- The user writes Roman Urdu; answer in Roman Urdu. Messages for Harun: German, informal "du", short, ready to paste, **no opening greeting** (user, 2026-12-05).
- Never change design unless told (Harun), the header least of all. New pages use TaskMint's own design and fonts, not a demo's; name every deliberate difference.
- New features: test on staging (`merge-main-test`) first; `main` only when the user says it is OK.
- Check a feature in a browser before reporting it; say clearly when a fake login or fake data was used.
- This PC: Node is at `C:\Program Files\nodejs` (not on PATH); git works in Git Bash; no git identity is configured (commit with `git -c user.name=... -c user.email=...` as in earlier commits); pushing `merge-main-test` worked on 2026-12-05 with `GIT_TERMINAL_PROMPT=0 git push origin merge-main-test`.
- Commit and push tested work to the working branch (`merge-main-test`) without waiting to be asked (user, 2026-11-26). Never push to `main` without an explicit go-ahead, and ask the user right before each push (2026-12-03). Server deploys are run by the user.
- Do not touch reward calculation, holds, reversal/idempotency, click identity, or manual-offer logic unless that is the task.
- Report test results with exact totals and name remaining failures.

## Harun feedback 2026-12-14 (slow start, picture button)

- Harun: Cash Spin and pack opening start slowly after click; wants the profile-picture button on the drawn cards (like the demo).
- Cause: both waited for the server answer before any motion. Fix (merge-main-test, frontend only): Cash Spin pulls back at once (wind-up), pack charges/shakes at once, HTML image preload capped at 600 ms; person-icon button per card in "You got" (PUT /auth/profile, toggle off). Tests 123 / 118 pass (5 known), build ok. Server time itself not changed; not yet checked in a browser or on staging.

- Harun 2026-12-14: album counter (x / 100) and pack count changed before the reveal, spoiling the suspense. Fix (merge-main-test, CollectionPack.jsx): counters held in pendingStatusRef and applied in finish() (also after Skip). Tests + build ok; not yet checked in a browser/staging.

- Harun video 2026-12-14 (Aufzeichnung 141433.mp4): pack opening and Cash Spin still wait ~5 s after click. Frames show it is the server answer (POST /api/collection/open and /api/spin ~5 s on staging), not the animation. Cash Spin: wind-up works, then reel sits still until the answer, then strip was rebuilt (visible jump) -> now only the won card is swapped. Added timing log '[timing] ...' (pm2 logs taskmint-staging-backend) for requests over 1 s: shows auth/setup/play ms. NEXT: user reads the log after one spin and one pack, then fix the slow part (suspects: loadSynced scans all offer transactions of the test user; DB transaction; auth). ArcScale logo replaced with official https://arcscalemedia.com/promo/logo-wordmark-dark-bg.png (1428 px, recolored for white background); SVG would be in ArcScale dashboard Promo assets.

## Stand 2026-12-14 Abend (User geht nach Hause) - WEITERMACHEN HIER
Alles auf merge-main-test (letzter Code-Commit 9d95e24), NICHTS auf main.
Fertig, aber noch NICHT auf Staging deployed / nicht im Browser geprueft:
1. Pack opening: Shake sofort beim Klick, Counter (x/100, Packs, Progress) erst nach dem Reveal (pendingStatusRef in finish), HTML-Preload max 600 ms.
2. Cash Spin: Wind-up beim Klick; beim Ergebnis nur Gewinnerkarte getauscht (kein Strip-Neuaufbau mehr = kein Sprung).
3. Profilbild-Button (Person-Icon) bei jeder Karte in 'You got' (PUT /auth/profile, Toggle).
4. ArcScale Logo: offizielles PNG (arcscalemedia.com/promo/logo-wordmark-dark-bg.png), fuer weissen Hintergrund umgefaerbt, scharf. SVG evtl. im ArcScale Dashboard unter Promo assets.
5. Timing-Log '[timing] collection/open|spin total/auth/setup/play' bei Requests ueber 1 s.
OFFEN / NAECHSTE SCHRITTE:
- Staging deployen (Backend + Frontend): cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
- Je 1 Spin und 1 Pack oeffnen, dann: pm2 logs taskmint-staging-backend --lines 50 --nostream | grep timing -> Ergebnis an Claude. Video-Analyse: ~5 s Wartezeit nach Klick bei /open UND /spin (Server, nicht Animation). Verdacht: loadSynced scannt alle Offer-Transactions des Testusers (collectionService.js:45) / DB-Transaction / Auth. Erst nach den Zahlen fixen.
- ArcScale Site name im Dashboard auf TaskMint setzen (Placements -> Site name -> Save name).
- Harun-Antworten (Deutsch) fuer Video-Feedback sind formuliert (Server-Wartezeit, Zaehler, Logo).
- Weiter offen: Affiliate-Hold (Frage an Harun: Offer ohne Hold = Affiliate sofort?), Payout-Deal Tremendous/Krypto ($125, nicht bestaetigt), CPX Testmodus zurueck auf Inactive + neuer Security Hash, Go-live nur auf ausdrueckliches 'push main'.

## Slow open/spin diagnosis (2026-12-15)
- Timing log from staging (user): every spin and pack open spends 4.3-7.7 s in `play` (the service call); auth about 0.15 s and setup about 0.3 s are fine. Both go through `runAtomic` (Mongo transaction on Atlas), so the transaction path is the suspect, not the draw or the animation.
- My PC could not connect to the Atlas cluster (no primary / network access), so no local measurement. Added diagnosis-only logging on merge-main-test: `[timing] transaction total/session/operation/commit/runs/attempt` (atomicRunner.js, any transaction over 1 s) and `[timing] openPack steps load/save/createPackOpen`. No behaviour change. Backend 728 / 724 / 4 known.
- NEXT: user deploys, opens 1 pack + 1 spin, runs `pm2 logs taskmint-staging-backend --lines 80 --nostream | grep timing`; then fix the slow part (suspects: commit wait on Atlas majority write concern, many sequential round trips to a far DB, transaction retries).
- Timing result (staging, 2026-12-15): commit only 0.13-0.2 s; openPack steps load=2027 ms (findOne account + find offer transactions), save=2554 ms (one updateOne), createPackOpen=131 ms, `transaction operation` 4.8-5.5 s. So an insert is fast (~130 ms round trip) but the reads/update inside the transaction are slow: suspects = big account document (counted/lots arrays), slow Transaction.find, or something about reads in transactions. Added read-only `backend/scripts/diagnose-collection.js <email>` (writes nothing; times each query plain and inside a transaction, prints account size and counts). NEXT: user runs it on staging for the test user, then fix.
- fktest and user 6b0f296c... are fast on staging (every query ~130-170 ms, whole transaction 0.5-0.7 s, account 4.9 KB), so the 4-7 s spin/open belongs to another account or another cause. `diagnose-collection.js top` lists the biggest users/accounts. For testing, `backend/scripts/grant-test-packs.js <email or id> --packs N --spins N [--confirm]` (staging only, dry run without --confirm, lots named welcome:test-* so a chargeback never removes them) gives a user packs and spins; requested for user 6b0f296c... on 2026-12-15 (this is the user's own test tool, not an admin feature for Harun).

## ArcScale status 2026-12-15 (told to Harun as finished on staging)
- Confirmed by screenshots (user, 2026-12-15 00:56-00:57): wall shows "Earn rewards on TaskMint" / "TaskMint Offerwall" (ArcScale site name already changed, Harun's own name gone), official sharp ArcScale logo in the modal header, Postback Logs row 12/14 2:50:24 PM arcscale "ignored" (ArcScale test conversion, wallet unchanged). Three sim-001 rows (credit, duplicate, chargeback): the "reversed" status of the third row was not opened.
- Told Harun the offerwall is done and tested on the test site; live only with the go. His two open decisions: longer hold for casino/betting offers, age/country rules. Not tested: a real conversion + real chargeback (check on the first real one after go-live; if "original not found" appears, compare conversion ids).
- At go-live: live `.env` ArcScale token + postback secret + `OFFERWALL_ADAPTER_ARCSCALE_ENABLED=true`, ArcScale postback URL `https://api.taskmint.me/api/offerwalls/postback/arcscale` (Save & create secret, test conversion), ArcScale on in the live admin.

## Slow open/spin: cause found (2026-12-15)
- `diagnose-collection.js top` on staging: Harun's test account "Ahad" has 19,922 unused PACKS and 19,986 unused SPINS (1 counted entry each, probably one huge test earning); all other accounts have 0-19. Every open/spin reads and writes this whole ~1 MB account over a 130 ms link, so 4-7 s. fktest (5 KB) and the other test accounts are fast. Harun's complaint "still slow with the Ahad account" matches.
- Not a code bug for normal users (average album about 1,600 packs = about 100 KB). Possible hardening later (NOT built): store lots grouped as {txId, expiresAt, count} instead of one entry per pack/spin; this touches the shared spin ledger, so only with a clear go.
- Fix for the test account: `backend/scripts/trim-test-lots.js <email or id> --packs 3000 --spins 100 [--confirm]` (staging only, dry run without --confirm, keeps the longest-lived lots). Harun needs about 1,600-3,000 packs to fill an album.

## Affiliate hold = hold of the offer (2026-12-15, Harun's rule; built, NOT on staging yet)
- Harun: the affiliate earning has exactly the same hold as the offer earning it comes from (no hold = credited at once; 60 days on Lootably = 60 days; chargeback of the offer = chargeback of the affiliate earning). No general affiliate hold.
- Built on merge-main-test (commit after `a9f2a3d`): `backend/utils/referralHold.js` (`referralHoldFromOffer(offerTx)` copies status + holdUntil of the offer; `holdDaysLeft`). Used in all four places that create a referral commission: `routes/offerwalls.js` (all offerwalls; now also credits the referrer at once when the offer has no hold), `services/rewards/rewardService.js` `createReferralReward`, `routes/admin.js` custom offer approval and proofs-hub approval. The global `referralConfig.holdDays` is no longer read for real commissions (field removed from Admin > Settings, note shown instead; backend PUT still tolerates it; affiliate-stats no longer returns `holdDays`; admin manual TEST commission uses a fixed 30-day test hold). Chargeback cascade, release crons (same date for offer and referral), signup bonus (flat, instant, first offer only, default 0) unchanged.
- Tests: backend 735 / 731 pass / 4 known; frontend 125 / 120 / 5 known; build ok. New: `phase57-referral-follows-offer-hold.test.js` (helper + source pins), two end-to-end tests in `phase6` (no offer hold = referral completed and credited even with an old global hold of 30; held offer = same holdUntil, then reversed together).
- Not built / note for Harun: admin "release now" on the OFFER row does not release the linked referral row (it waits for the same date). Existing referral rows keep their old dates (staging test data only).
- To verify on staging after deploy: referrer + referred test user; provider/offer with hold -> referral row shows the same end date; offer without hold -> referral coins in the wallet at once; chargeback reverses both.

## Cash Spin "Open again" not smooth + affiliate amount rule (2026-12-15, merge-main-test; frontend NOT on staging yet)
- Harun (video, Ahad account): first spin fine, second spin starts then stutters mid-spin. The Ahad trim (--confirm) was done by the user. Cause in the code (second spin only): after a result the reel rests on card 55 with class `done` (63 cards dimmed, each with an opacity transition); on the next click all of them faded back at once while `windUp` slid the strip back about 50 cards in 300 ms.
- Fix (frontend only, no design change): CSS `.case[data-state="spinning"] .card{transition:none}`; `resetToStart()` in `CashSpin.jsx` copies the visible cards onto the start position before the spin (no visible jump, no long rewind); a console line `[spin] frames=... over50ms=... worst=...ms` is logged after a spin that had slow frames. If it still stutters on Harun's machine, ask for that console line (next step would be a design decision about the per-card infinite animations, not done silently). Tests: frontend 128 / 123 / 5 known, backend 737 / 733 / 4 known, build ok.
- Affiliate: Harun clarified the amount does not matter (global hold starts at 5000 coins, affiliate earnings are small): the affiliate earning follows the offer's hold whatever its size, and has none when the offer had none. This is how `referralHoldFromOffer` already works (copies status + holdUntil of the offer, never looks at the affiliate amount). Added two tests: a held offer holds a 38-coin referral even with a 500-coin global threshold; an offer without hold gives an instant referral even for a very large amount.
- Deploy for the spin fix: frontend only (`cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`), then hard refresh and spin twice.

## UPDATE 2026-12-15: pack opening and Cash Spin start at the click (frontend only)
Harun wants no lag at all (like the designer's demo). Cause: the demo only fetches images, we waited for the server answer (about 1.1 s) and the card pictures before the animation started.
- Pack (CollectionPack.jsx): when Rive is ready the `open` trigger fires at the click; the answer and the 3 pictures arrive during the 1.9 s deal. Constant `START_BEFORE_ANSWER` at the top: set to false to get the old order back. If the request fails, the stage is reset and the error text shows.
- Cash Spin (CashSpin.jsx): `beginSpin()` moves the reel at the click, `deliver(result)` swaps the won card when the answer arrives; the reel waits at 38 percent of the ease if the answer is late. Jackpot re-plans the rest of the motion.
- Backend, odds, prizes, ledger, holds: not touched. Commit f777958 on merge-main-test.
- Tests: new `pack-spin-start-at-click.test.js`; two older source tests updated. Frontend 131 tests, 126 pass, 5 known failures (Add Goal x3, logo paths, locale registry). Build ok.
- Deploy (frontend only): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`.
- To check on staging: 3 packs in a row, 3 spins; card backs look right before pictures arrive (else set the constant to false); console lines `[pack] answer=.. pictures=..`, `[pack] opening: ..`, `[spin] ..` if still stutter.

## UPDATE 2026-12-15 (everything since 12-14, one list)
All on `merge-main-test` (staging branch), nothing on `main`. Staging deploys are run by the user.
1. **Claimed-users section** (admin): own page `CollectionClaims.jsx`, shows hold date "On hold until <date> (N days left)". Commit 90eef85.
2. **Slow open/spin diagnosis:** timing logs (`[timing]` in atomicRunner and openPack), scripts in backend/scripts: `diagnose-collection.js` (read only), `grant-test-packs.js` (staging only), `trim-test-lots.js` (staging only). Cause: the test account "Ahad" had about 19,900 pack lots and 19,900 spin lots, so every action read and wrote about 1 MB. Normal accounts are fast. Trim was run on staging (Done). Atlas is far from the staging server (about 130-170 ms per query): for live, put Atlas in the same region as the API server.
3. **Affiliate hold = hold of the offer** (Harun's rule): new `backend/utils/referralHold.js`. Offer on hold: the commission has the same hold date. Offer without hold: commission is credited at once, whatever the amount. No general hold for affiliates any more; the "Holds Duration" field is removed from admin settings. Chargeback of the offer still removes the commission. Commit 1bb86f4, tests phase57 and phase6.
4. **Cash Spin second spin stutter fix:** CSS transition storm on dimmed cards and 50-card rewind removed (`resetToStart`). Commit fbebbda, test `cash-spin-second-spin.test.js`.
5. **Pack and spin start at the click** (see the section just above): Rive `open` trigger fires at the click, answer and pictures arrive meanwhile; spin reel moves at the click (`beginSpin`/`deliver`). Flag `START_BEFORE_ANSWER` to go back. Commit f777958. Not yet seen in a real browser.
6. **ArcScale:** logo added, test postback seen as "ignored" (test only); the wall popup name is Harun's ArcScale site name setting. Real conversion/chargeback test still open.
7. **Tests now:** backend 737 tests, 733 pass, 4 known failures (admin form USD fields, frontend direct-offer start, offerwall reward provider-name, reward calculation untouched). Frontend 131 tests, 126 pass, 5 known failures (Add Goal x3, logo paths, locale registry). Build ok.
8. **Harun's messages today:** video of slowness with the Ahad account (answered: ledger cause), "how do you trim packs" (answered), affiliate earnings rule (done), second spin stutter (done). Draft for Harun about the start-at-click change: only after the user deployed and tested.
9. **Still open:** user to deploy frontend and test 3 packs + 3 spins and send console lines `[pack] ...` / `[spin] ...` if it still stutters; Harun's decisions (casino hold, age/country); CPX Test Mode back to inactive + new Security Hash; TheoremReach "Coins" plural and a real survey test; payouts (Tremendous + crypto); landing page text (other developer); old HANDOFF section "Harun's messages seen 2026-12-11, 11:55" still contains prices (should be removed); go-live only on an explicit "push main" (ask right before). The two zips (CashSpin, PackOpening_Step2) are untracked design packages, never commit them.

## UPDATE 2026-12-15 afternoon: wrong spin card, spin jerk, pack lag (commit 5828b61, merge-main-test, frontend only, NOT on staging yet)
- **Harun's messages:** "es kommt 10 cent du bekommst 10 dollar"; the spin jerks at the start, the demo (https://timirna.github.io/taskmint-demo/spin.html) does not and ours did not two days earlier; packs lag when opening, on different accounts and browsers. He was right on all points.
- **Wrong card (our bug, since 9d95e24 on 12-14, never on main):** `deliver()` moved two cards out of a live list, the length check then replaced the whole row, so the FIRST spin after each page load stopped on a random card. Seen in the user's video: card $0.10, popup $10.00. The credited amount was always right (server decides, popup shows it).
- **Spin jerk:** the 0.3 s pull-back (wind-up) and the replaced row. Both removed, also `resetToStart()`. The spin is now the designer's run again, started at the click; only card 55 and 56 change, while off screen. Late answer (from about 1.5 s): the reel glides slower instead of stopping. Logic in `frontend/src/utils/spinReel.js` (`wonCards`, `createRun`).
- **Pack lag (NOT caused by picture decoding, that guess was wrong):** the Rive canvas was always drawn at 2x resolution or more, also on normal screens; the graphics card stopped 0.3-0.8 s during shake and tear, in the 12-13 version too. Now screen resolution, at most 900,000 pixels (`drawScale`), plus one invisible warm-up opening after the page has loaded (`warmUp`). `START_BEFORE_ANSWER` stays true.
- **Measured in real Edge (headless, Intel UHD 620, page with FAKE API answers):** spin 36 of 36 runs card = popup, no step back, no visible card change (answers 0.1 / 1.1 / 4 s; widths 390, 1868, 2560), error case ok. Packs: 2nd and 3rd opening no stop over 50 ms (before 300-430 ms); first opening worst stop 100-150 ms in 5 A/B runs (267-633 ms without warm-up). Still slow: a click within about 1 s after the page opens (up to 2.8 s, before up to 4.4 s), and on a 4x slowed CPU.
- **Tests:** frontend 137 / 132 pass / 5 known; build ok; backend not touched, not rerun. New `spin-reel.test.js` RUNS the reel code (older tests only read the source text, that is why the bug got through).
- **NEXT:** user deploys the frontend to staging, hard refresh, 5 spins (the first after a reload matters most) + 3 packs, then sends Harun the German reply with a new video. Do not tell Harun "the developer's file was put back": the code is ours, with the designer's animation.

## UPDATE 2026-12-15: first Cash Spin after the page loads had a jerk (commit ec0cfb5, merge-main-test, frontend only, NOT on staging yet)
- User tested 5828b61 on staging: first spin jerks once at the start, then smooth.
- Cause (measured): in the moment of the click the page stopped about 170 ms (sound system and 64 new cards were made), then the row jumped 138 px back before it ran.
- Fix: sound system made 0.3 s after the page is ready (`prepare()`, the click only starts it); the first spin runs the row already on the page from where it stands; one invisible warm-up row (`warmUpReel`) so gold/jackpot graphics are already drawn. Speed and design unchanged.
- Measured (real Edge, headless, fake API answers, median of 6-8 fresh pages): page stop at the click 168 -> 6 ms, reel moves after 210 -> 41 ms, jump back 138 -> 0 px. Short stops while starting remain, about 50 ms (second spin about 20 ms); one single 468 ms stop was seen in about 40 runs. 36 of 36 spins card = popup; sound starts with a real mouse click.
- Tests: frontend 140 / 135 pass / 5 known; build ok; backend not touched.
- If a jerk is still visible: next idea is a soft start (about 0.2 s to reach full speed). That differs from the demo, so ask the user first.
- NEXT: user deploys the frontend, checks the FIRST spin after Ctrl+F5 and 3 packs, then sends Harun the reply and a new video (not before).

## UPDATE 2026-12-15: Cash Spin sometimes jumps forward (commit 7d82609, merge-main-test, frontend only, NOT on staging yet)
- **Harun (on ec0cfb5, staging):** "funktioniert teilweise, manchmal bei einem Spin glitcht das Rad nach vorne und laeuft nicht fluessig, passiert nicht bei jedem Spin".
- **Cause (our logic):** when the server answered later than about 1.4-1.5 s the reel slowed down and got faster again after the answer (2 s: +37-75 %, 3 s: about +100 %). The answer time differs per spin, so it was not every spin.
- **Fix:** `createRun` in `spinReel.js`: no slow-down; up to about 2.2-2.5 s the run is exactly the demo's; later the reel keeps one speed, cards are added behind (`moreCards`), the won card moves back by whole cards (`winAt` in `CashSpin.jsx`) and the normal end follows. Rule: the reel keeps its speed or gets slower, never faster.
- **Checked (real Edge, headless, fake API, random answers 0.3-4 s):** new code 32 spins wide + 8 mobile: never faster, never back, card = popup, no visible card change; old code in the same test: 4 of 8 spins got 72-151 % faster. Error during a long wait ok. Tests frontend 140 / 135 pass / 5 known; new test covers answers 0-12 s at four widths, with and without jackpot. Build ok.
- **Diagnosis line** in the browser console only when something was slow: `[spin] answer=..ms longest stop=..ms` (big answer = server, big stop = browser/graphics). Ask for it if Harun still sees a jump. The real page also has live feed and chat, which the measurement did not have.
- Staging answers slowly: an empty request from the office PC takes 1.6-2.9 s on a new connection (real spin time for Harun not known). For live: database in the same region as the server.
- Test spins: iamitskode has 50 (done by the user); command for 50 to "Ahad" (69cb31fcdaa34d2937325a70) given, result not reported yet.
- **NEXT:** user deploys the frontend, runs 15-20 spins in a row, then sends Harun the German reply.

## UPDATE 2026-12-15: small glitch when the answer arrives (commit 8975b0d, merge-main-test, frontend only, NOT on staging yet)
- 7d82609 is on staging (checked in the deployed file). The user still sees a small glitch and says it comes from the server answer (the demo has no server).
- Found: when the answer arrived, `setStatus` drew the whole page again (header, live feed, chat) in the middle of the spin. Now this happens when the reel stands still (`finish`). Page redraws caused by the answer while the reel runs: 1 -> 0.
- NOT proven that this was the visible glitch: on the office PC no stop was measurable before or after (17-21 ms frames); with a 6x slowed CPU the numbers were too noisy to tell.
- The prize stays decided by the server; never move that to the browser. A wait for the server does not have to cause a glitch.
- NEXT: user deploys, 15-20 spins; if it still glitches we need the console line `[spin] answer=..ms longest stop=..ms` or a video. If no such line appears, nothing was slow in the browser. Next idea: keep header/feed/chat from redrawing at the click as well (memo in DashboardLayout; touches every page, so only with evidence).
- Tests: frontend 141 / 136 pass / 5 known; build ok.

## UPDATE 2026-12-15: pack order and waiting time (commit 0c7546e, merge-main-test, BACKEND + frontend, NOT on staging yet)
- **Harun:** why were wrong amounts credited; a mouse click opens the card on the far right first; packs take extremely long to open; both were smooth a day or two before.
- **Wrong amount (answer):** no wrong amount was credited, only the wrong card was shown. Server picks one amount (`rewardCoins`), books it and sends it to the popup (read in the code, not compared in the database). Cause: our animation change 9d95e24 (12-14 18:29), fixed in 5828b61 (12-15 13:03), never on live. Not caused by the user's security work: the drawing code did not change.
- **Right card first:** a click on the left or middle card opened that card in every test (3 screen sizes); the right one opened first only when the click was in the right part of the stage, also above or below the card. The best card is always on the right, so the surprise was gone. Now every click turns the next card from left to right. This differs from the designer's demo (there the clicked card turns).
- **Waiting:** after a late answer we paused another 0.9 s; now counted from the click. A click before the answer is remembered. A card counts only once in the HTML stage too. `/collection/open` and `/spin` read settings and user at the same time; pack opening does not read the registration date again (by calculation about 0.13-0.26 s less for packs, 0.13 s for spins, not measured on staging).
- **Checked (real Edge, headless, fake API answers):** left to right in all runs at 1400 and 390 px; answer after 3.5 s: first card after 3.9 s (before 4.7), after 5 s: 5.4 s (before 6.2); skip, second pack and error case ok. Tests: backend 738 / 734 / 4 known, frontend 143 / 138 / 5 known, build ok.
- **Still slow because of the server:** every database question takes about 130 ms (database far away from the server), they run one after the other. Biggest gain: database in the server's region (decision before live). "Ahad" still has about 2,969 packs, so it stays slower than a normal user.
- **NEXT:** user deploys backend + frontend, opens 5 packs and 5 spins, sends the console line `[pack] answer=...`; then the German reply to Harun.

## UPDATE 2026-12-15: check of the won card, no clicks on pack cards (commit 041e56d, merge-main-test, BACKEND script + frontend, NOT on staging yet)
- **Harun:** is the wrong amount 100% fixed, it must never be booked or shown wrongly; mouse clicks anywhere open the pack cards faster, that must not happen, there is the Skip button.
- **Won card:** every card carries its amount (`data-coins`, invisible). `checkWonCard` in `CashSpin.jsx` compares the won card with the server's amount before the reel stops, puts the right card in if it differs and writes `[spin] wrong card corrected` to the console (should never appear; if it does, look for the bug).
- **Booked amounts:** server code not changed. New test phase58: all 13 rewards x 200 spins, with and without hold: answer = history = audit record = wallet change. New READ-ONLY script `node scripts/check-spin-amounts.js` compares every old spin (SpinPlay) with its history entry (Transaction); it does not recalculate wallet balances. NOT run on staging yet.
- **Known case, not changed:** if the internet breaks after the server booked a spin, the user sees an error although the (right) amount was credited and is in the history.
- **Pack:** clicks on the cards do nothing (Rive and HTML stage); this replaces the click part of 0c7546e. Cards turn by themselves from left to right, only Skip is faster. Texts `tapToReveal` and `revealCard` removed in all 10 languages. This differs from the designer's demo, on Harun's wish.
- **Checked (real Edge, headless, fake API):** 40-53 clicks per pack: same time as without clicks (7.3 s; 8.1 s with an answer after 3.5 s) at 1400 and 390 px; skip and error ok. 12 of 12 rewards card = popup with answers of 0.3-4 s, 0 corrections; a card broken on purpose was corrected. Tests: backend 740 / 736 / 4 known, frontend 144 / 139 / 5 known, build ok.
- **NEXT:** user deploys backend + frontend, runs the check script on staging and sends the result. Only if it says OK, send Harun the reply that says the database was checked.

## UPDATE 2026-12-15: spin amounts checked in the staging database
- User ran `node scripts/check-spin-amounts.js` on staging (database `gpt-platform`): 187 spins, 187 history entries, 0 problems. Every spin was booked with exactly the drawn amount, so the wrong card was only a display bug. (The script does not recalculate wallet balances.)
- NEXT: user checks 5 spins + 3 packs after Ctrl+F5, then sends Harun the German reply (fixed, database checked, card check added, clicks on packs do nothing).

## UPDATE 2026-12-15: first spin after opening the page still lags briefly (known, NOT being fixed for now)
- Harun: only the first spin after newly opening the page lags for a moment at the start, every later spin is smooth.
- User's decision: no more work on it now, only explain it to Harun (design page alone vs. our full page with backend).
- Not the server checks: they run on every spin, and the later ones are smooth. Likely the browser preparing graphics and sound for the first time while the full page (live feed, chat, account data) loads; measured earlier: short stops of about 50 ms on the first spin, about 20 ms on the second. Not proven on Harun's PC. Open idea if it is picked up again: soft start of the reel (about 0.2 s, differs from the demo), fewer redraws in DashboardLayout.

## UPDATE 2026-12-15: Harun wants the first-spin lag fixed
- Harun: two days ago the first spin was smooth too, he does not think the lag is normal and asks for a fix.
- He is right about the change: until 12-14 (before 9d7e754) the reel only started after the server answer, so sound and graphics were prepared during that wait. Since then it starts at the click, at the same moment as the preparation (likely cause, not proven on his PC). No security check was added to the spin in these days, so do not tell Harun that.
- Proposed fix, waiting for the user's go: prepare everything first, then start the reel a moment later / softly (about 0.2 s), only on the first spin.

## UPDATE 2026-12-15: careful start of the first Cash Spin (commit 6952c69, merge-main-test, frontend only, NOT on staging yet)
- User gave the go for the fix Harun asked for.
- **First spin after opening the page only:** the button reacts at once, the reel starts when the browser has shown 3 even frames (`createReadyCheck`, at most about 0.3 s) and reaches full speed in 0.2 s (`softStart` in `createRun`, small difference from the demo). Later spins are unchanged.
- **All pages:** `DashboardLayout` no longer draws header, live feed, footer and chat again when a page changes its own state (they still update themselves). At the click on "Open": 4 redraws -> 0. After the deploy look once at chat open/close, live feed and language switch.
- **Measured (real Edge, headless, fake API, 14 old/new pairs in turns, real layout with stand-ins for header/feed/chat; PC was at 100 % CPU because of another project's dev server, so the numbers are rough):** longest stop while the reel moves: median 43 -> 37 ms, worst 174 -> 102 ms; start after the click 85 -> 133 ms. An improvement, NOT proof that the lag is gone on Harun's PC.
- **Checked:** 16 of 16 spins (first and second, answers 0.05-4.5 s, 1868 and 390 px) card = popup, no step back, no visible card change; error cases ok. Frontend 147 / 142 / 5 known, build ok. Backend not touched. Amounts and the won card check unchanged.
- **NEXT:** user deploys the frontend, reloads 5 times and looks at the first spin each time; if it still lags, send the console line `[spin] answer=..ms longest stop=..ms`. Then the reply to Harun.

## UPDATE 2026-12-15: Harun still reports a first-spin jerk after reload (commit 9731283 pushed; staging version unconfirmed)
- **Harun's feedback (German):** he reloaded the page and waited a long time, but the first spin still jerks. He expects the same smoothness as the demo, says this is not professional, and is understandably upset about the money spent.
- **Our latest change:** `9731283` on `merge-main-test` gates the spin button until sound/card warm-up completes, removes the click-time cancellation of that warm-up, and restores the demo's original first-frame easing. Focused spin tests and build passed. This did NOT resolve Harun's report; do not describe the issue as fixed.
- **Deployment status is not confirmed:** verify staging is serving the build containing `9731283` before interpreting the result. Harun said he reloaded, but did not confirm a deploy or mention the temporary “Preparing…” button label.
- **Cause remains unresolved:** first-use graphics/audio work was a measured earlier cause, but the warm-up gate did not eliminate the reported jerk. Do not dismiss his comparison with other backend-backed sites or claim security checks are responsible; the reward/security path was not changed by `9731283`.
- **Next:** verify deployed frontend revision, then reproduce a fresh first spin on Harun's exact browser/device. Ask for browser/version, OS/device, and a new short recording. Capture a browser Performance trace and `[spin] answer=..ms longest stop=..ms` console line to separate a main-thread/frame stall from an animation or state transition. Keep the server authoritative for the reward and do not change security logic as a performance shortcut.
- **Suggested reply to Harun:** “Hallo Harun, danke, dass du es nach dem Neuladen und langem Warten erneut geprüft hast. Du hast recht: Ein Ruckler beim ersten Spin ist nicht akzeptabel. Unser letzter Warm-up-Fix hat dein Problem nicht gelöst, deshalb möchte ich nicht weiter spekulieren oder es auf den Server schieben. Ich prüfe jetzt zuerst, welche Version auf der Testseite läuft, und messe den ersten Spin auf deiner Browser- und Gerätekombination. Die Sicherheits- und Gewinnlogik bleibt dabei erhalten. Kannst du mir bitte noch Browser/Version und Gerät nennen und, wenn möglich, eine kurze neue Aufnahme schicken? Ich melde mich erst wieder, wenn ich die Ursache gefunden und den ersten Spin reproduzierbar flüssig getestet habe. Entschuldigung, dass der Fehler noch besteht.”

## UPDATE 2026-12-15: remove a forced layout from Cash Spin's animation loop (commit bfbe9e1 pushed; staging check pending)
- Harun reports the glitch is smaller but still visible; goal remains no perceptible hitch on the first spin, with the same motion as the demo and no security compromise.
- The reel loop previously read `marker.offsetWidth` on every card change to restart the marker tick animation. That forces synchronous layout on the main thread, including on the initial card. It now seeds the current card index before animation and uses the Web Animations API for marker ticks, with no layout read in the frame loop.
- The first spin now logs click-to-first-frame, click-to-first-movement, API answer time, and largest animation-frame gap, so a small hitch can be investigated even below the prior 60 ms log threshold. Backend, server reward selection, and authentication/security logic are unchanged.
- **Checked locally:** 23/23 focused spin and pack tests pass; frontend production build succeeds. This identifies/removes avoidable synchronous work but does not yet prove the reported glitch is gone.
- `bfbe9e1` is pushed to `origin/merge-main-test`. **NEXT:** deploy frontend only to staging, hard reload, run 5 first spins (one after each fresh load), and capture the `[spin] first-frame=... first-move=... answer=... longest-frame=...` console line if any hitch remains. Confirm whether the button showed “Preparing…” to verify which frontend build is deployed. No backend restart is needed.
- **Client wording / security clarification:** it is accurate to say Harun reports the hitch is much smaller, but do not claim that server-side reward handling makes further smoothing impossible. The reel animation runs in the browser; the server still exclusively decides and books the reward. UI animation can be optimized without moving reward selection or balance updates to the client. Do not promise zero jank on every device before staging tests.

## UPDATE 2026-12-16: live feed shows a new profile picture at once (frontend only, merge-main-test, NOT on staging yet)
- **Harun:** when a user changes the profile picture, the live feed chips should update without reloading the page.
- **Cause:** the feed keeps its own copy of every user (name, picture) per row, loaded once; changing the picture only updated `mongoUser` in AuthContext.
- **Fix:** `LiveEarningsBar.jsx` patches all rows of the logged-in user when `mongoUser` changes (helper `frontend/src/utils/feedUser.js`, `patchOwnFeedRows`; same array back if nothing differs; writes the global feed cache too, so it stays across pages). `UserAvatar.jsx` tries again when the picture URL changes (before, one failed load kept the letter badge).
- **Not included:** another user's change is seen by others only after a reload; that needs a backend socket event on `PUT /auth/profile`, only if the user asks.
- **Tests:** new `live-feed-own-picture.test.js`; frontend 150 / 145 pass / 5 known failures; build ok; backend not touched. The local worktree was 9 commits behind origin and was brought up to date first.
- **NEXT:** user deploys the frontend, changes the picture in the album and the name on the profile page, looks at the feed chips, then the German reply for Harun.

## UPDATE 2026-12-16: Cash Spin now runs exactly like the designer's page (frontend only, merge-main-test, NOT on staging yet)
- **Harun:** the spin lags while the reel runs (video 12-15 15:22, not viewable here) and he wants it exactly like https://timirna.github.io/taskmint-demo/spin.html. The user confirmed staging had the newest code at that time, so the lag is in our code.
- **What the demo does:** `open(amount)` is called when the result is already known (the demo's own note says: fetch /api/spin, then `TaskMintSpin.open(amount)`). It builds the 64 cards once, then runs ONE ease (1-(1-k)^4.2 over 6.4 s, jackpot 5.6 over 8.2 s) and changes nothing in the row until the end.
- **What we did wrong:** since 12-14 the reel started at the click, before the answer. That forced changes to the moving row (`insertAdjacentHTML` of 12 cards, `outerHTML` of the won card, moving `winAt`, re-planned ease, soft start). Every fix added more of it.
- **Now:** click -> "Opening..." at once -> `/spin` -> `startReel(result, keepRow, answerMs)` in `CashSpin.jsx`: first spin keeps the row on the page and swaps only the won card + neighbour (still, off screen), later spins build a new row; then the demo's run (`reelX` in `spinReel.js`). `createRun`, soft start, `moreCards` in the loop, `deliver`, `beginSpin` are removed. Kept: sound prepare after page load, invisible warm-up row, tick/marker/`data-hot`, won-card check before the stop (`checkWonCard`), amounts and server untouched.
- **Price:** the reel starts after the server answer (about 1-1.6 s on staging because the database is far from the server). Real fix for that: database in the server's region before live (optional: the two setup reads of `/spin` in `Promise.all`, about 0.13 s, only if the user agrees).
- **Not measured in a real browser this time** (the earlier measuring harness is not in the scratchpad any more); tests RUN `reelX` and check that the loop has no row changes. Frontend 149 tests, 144 pass, 5 known failures; build ok; backend not touched.
- **NEXT:** user deploys the frontend, 5 spins (first after Ctrl+F5), tells how the wait before the start feels and sends the console line `[spin] answer=..ms longest-frame=..ms` if something is still slow; then the German reply to Harun.

## UPDATE 2026-12-16 (later): first spin waits a moment and has a jerk at the start; second spin smooth (commit after 91d8251, merge-main-test, NOT on staging yet)
- **User tested 91d8251:** first spin takes a while to start, then a jerk at the start; the second spin is smooth.
- **Not measured, so these are the likely causes, not proven:** (1) the first request after the page has been idle may pay for a new connection or a login token refresh (earlier measurement: an empty request on a new connection took 1.6-2.9 s on staging); (2) the first oscillator of the audio system and the first `animate()` call of the marker are made in the first spin.
- **Done:** after the page loads (with the warm-up row) one almost silent oscillator is made (`warm()` in `createSpinSound`), the marker animation is called once, and `getIdToken()` is called, so none of it happens in the first spin. The first spin after a page load now always writes ONE console line: `[spin] first spin: token=..ms answer=..ms start-stop=..ms longest-frame=..ms` (token = login token wait, answer = click to server answer, start-stop = longest stop in the first 0.5 s of the reel, longest-frame = whole run).
- **NEXT:** user deploys the frontend, Ctrl+F5, first spin, and sends that console line: a big answer = server/connection, a big start-stop = browser. If the answer is big, the fix is on the server side (connection, database in the server's region).

## UPDATE 2026-12-16 (night): everything since the last list, in one place
All code on `merge-main-test` (last code commit 996dbc7), frontend only, nothing on `main`. Staging deploys are run by the user.
1. **Live feed own picture/name (aefaebc):** `patchOwnFeedRows` (`frontend/src/utils/feedUser.js`) patches all feed rows of the logged-in user when `mongoUser` changes; `UserAvatar` retries when the picture URL changes. Another user's change is seen by others only after a reload (would need a backend socket event on `PUT /auth/profile`; only if wanted). **Open:** the user changed the picture in the album on staging and the feed chips of that user still showed the letter badge. Cause not found in the code (REST and socket rows both carry `_id`, `PUT /auth/profile` returns the user). Most likely staging did not have aefaebc yet or a cached bundle; ask the user to check `git log --oneline -1` on the server (should show 996dbc7 or later), Ctrl+F5, and change the picture again. If it still fails: console, and compare the feed row `userId._id` with `mongoUser._id`.
2. **Harun, spin lags while the reel runs (video 12-15 15:22, not viewable here):** he wants it exactly like the designer's page https://timirna.github.io/taskmint-demo/spin.html. I read the demo's full script: the result is known before `open(amount)`; it builds 64 cards once, runs ONE ease (4.2, jackpot 5.6 and 8.2 s) and changes nothing in the row until the end. Ours started the reel at the click and had to change the moving row (`insertAdjacentHTML`, `outerHTML`, moving `winAt`, re-planned ease, soft start). **Commit 91d8251:** click -> "Opening..." -> `/spin` -> `startReel(result, keepRow, timing)`; first spin keeps the row and swaps only the won card and its neighbour (off screen), later spins build a new row; `reelX` in `spinReel.js` is the demo's curve. Removed: `createRun`, soft start, `moreCards` in the loop, `deliver`, `beginSpin`. Kept: sound, warm-up row, tick/marker, won-card check, error path. Server, odds, amounts untouched.
3. **Price of 2:** the reel starts after the server answer (about 1 s, staging database is far from the server). Fix is on the server side: database in the server's region before live (optional `Promise.all` of the two setup reads of `/spin`, about 0.13 s, only if the user agrees).
4. **User tested 91d8251:** first spin waits a moment and has one jerk at the start; the second spin is smooth. **Commit 996dbc7:** after the page loads (with the warm-up row) one almost silent oscillator (`warm()`), one marker `animate()` and `getIdToken()` are done so the first spin does not pay for them. The first spin after a page load always writes `[spin] first spin: token=..ms answer=..ms start-stop=..ms longest-frame=..ms` to the console. These causes are guesses, not measured. **NEXT:** user deploys, Ctrl+F5, first spin, sends the line: big `answer` = server/connection, big `start-stop` = browser.
5. **Security check of the spin (read only, no change):** `POST /spin` ignores the body, reward from `crypto.randomInt` on the server, `verifyToken` (banned/blocked users stopped), spin used first in one atomic transaction with version lock (parallel requests -> 409 busy), spins only from real offer earnings, chargeback -> debt, hold decided by the server, feed shows the win 9 s later. Staging database check (12-15): 187 spins, 187 history entries, 0 problems. Notes: no separate rate limit on `/spin` (the spin count is the limit; a small limit + parallel-request test can be added), spin sources depend on the offer/postback logic (not reviewed now), if the internet breaks after booking the user sees an error but the amount was credited (known).
6. **Harun's messages (not answered yet):** "what exactly was improved", "the spin lags now", "before only the first spin jerked, now every spin", "are you working on it", profile picture in the live feed. Draft reply (German) was given to the user: the spin now runs like the design page, the wait of about 1 s is because the server decides and books before the reel starts (the demo has no server), first-spin preparation done, picture/name update in the feed for the own change. Send only after the user deployed 996dbc7 and checked a spin and the feed chip.
7. **Tests:** frontend 149 tests, 144 pass, 5 known failures (Add Goal x3, logo paths, locale registry); build ok; backend not touched this round. New/changed tests: `live-feed-own-picture.test.js`, `spin-reel.test.js` (runs `reelX`, loop has no row changes), `spin-first-start.test.js`, `pack-spin-start-at-click.test.js`. The local worktree `GPT-merge-test` was 9 commits behind origin and was brought up to date before the feed work.
8. **Still open (unchanged):** deploy of 0c7546e, 041e56d and later on staging is the user's job; Harun's decisions (casino hold, age/country); ArcScale real conversion/chargeback test; CPX test mode back to inactive + new Security Hash; TheoremReach "Coins" plural and a real survey; payouts (Tremendous + crypto); landing page text (other developer); the old section "Harun's messages seen 2026-12-11, 11:55" still contains prices (remove, waiting for the user's answer); database in the server's region before live; go-live only on an explicit "push main" (ask right before). The two zips (CashSpin, PackOpening_Step2) are untracked design packages, never commit them.

## UPDATE 2026-12-16: "send proofs via support live chat" in a manual offer popup (no code change)
- Harun asked why the popup still says to send proof via live chat and whether it is because the offer is older than the fix.
- Cause: it is the offer's own "Proof Instructions" text, typed in the admin when the offer was created (not in the code). Answer for Harun: edit the offer in Admin > Direct Offers > Proof Instructions, in every language it is filled in. Nothing to deploy.

## UPDATE 2026-12-16: Harun after testing (spin better, packs ok, daily bonus question)
- Harun: the spin runs better but the pictures still stutter a bit while it runs; pack opening is fine again; asked what happens to the daily bonus on a chargeback.
- Staging was checked at that moment: it still does NOT serve 996dbc7 (no `first spin: token` in the bundle), so his spin test was on the older build. NEXT: user deploys the frontend, spins, sends the `[spin] first spin: ...` console line; no "fixed" message to Harun before that.
- Daily bonus + chargeback (read in `routes/wallet.js`): before the claim the charged-back offer no longer counts, so progress drops and the bonus can lock again. After the claim the bonus stays (a held bonus is not cancelled either), the streak stays, today stays at 100 %, no second claim that day; the next day needs new earnings. No code change.

## UPDATE 2026-12-16: live feed shows other users' earnings without a reload (commit d3939a9, merge-main-test, BACKEND + frontend, NOT on staging yet)
- **Harun:** the live feed must show other users' earnings at once, not only after a reload; very important to him (motivation for users).
- **Cause (reproduced in real Edge, real component, local socket server):** the socket push works (staging socket connects), but events missed during a disconnect, while the user was on a page without the feed, or for rows booked without an event were never loaded: the feed cached its rows and only fetched when the cache was empty.
- **Fix:** `LiveEarningsBar.jsx` merges the newest 20 rows (`utils/feedMerge.js`) on mount, on every socket connect, when the tab comes back / goes online and every 20 s while visible. `GET /api/public/recent-earnings` returns spin wins only when older than 9 s (`SPIN_FEED_DELAY_MS`), otherwise the refresh would show the win before the reel stops.
- **Checked:** before the fix 3 of 3 cases missing, after it all visible (also live again after the reconnect). Backend 742 / 738 / 4 known, frontend 153 / 148 / 5 known, build ok. Not tested on staging with two real users yet. Feed rules unchanged: spin wins only from $1.
- **NEXT:** user deploys backend + frontend, tests with two browsers (earn or claim with user A, watch the feed of user B without reloading), then the German reply to Harun.

## UPDATE 2026-12-16: can several users spin or open packs at the same time? (question, no code change)
- Harun asked whether there are problems when several users spin or draw packs at the same time.
- Answer (read in the code): different users have their own `SpinAccount` / `CollectionAccount` (unique per user). The same user in two tabs cannot use one spin or pack twice: version lock in `saveState` plus one Mongo transaction for use + draw + booking. Tests exist for two parallel pack opens and two parallel album claims (phase53); there is no separate parallel test for the spin (same lock). No real load test was done; under heavy traffic the risk is speed (database far from the server, ~130 ms per query).

## UPDATE 2026-12-16: the animation designer's 4 performance points (commit 51b9d6c, merge-main-test, BACKEND + frontend, NOT on staging yet)
- **Harun** forwarded 4 points: API 1-1.7 s + production mode, card images downloaded 2-3 times, notifications polled too often, gzip/cache missing (CDN suggested). Checked: all four are true.
- **1. API (code):** `verifyToken` sets `req.userRecord` (spin/pack routes no longer read the user again), settings are read during the login check, and outside a transaction `loadSynced` reads account + earnings in parallel. Nothing changed inside the transaction. New times NOT measured yet (measure after the deploy). Biggest remaining effect: database in the server's region.
- **2. Images (code):** each card picture is fetched once (`cardPicture` in `CollectionPack.jsx`), "You got" uses the same bytes, fallback pictures only render in fallback mode. Measured in Edge with fake API: 9 requests -> 3, screen identical, fallback stage works.
- **3. Notifications (code):** `models/Notification.js` emits `notificationsChanged` (no content) to the user's sockets after create; `NotificationContext` fetches on it, on reconnect, on tab return and on panel open; polling 5 s -> 60 s, visible tab only. Edge test with the real provider and a local socket: 0 requests in 45 s idle (before 9), coin sound 0.54 s after a push, push for another user ignored.
- **4. gzip/cache (server, not code):** staging has gzip but `no-cache` on everything and uncompressed wasm; live has neither gzip nor cache (JS 2.5 MB). NEXT: user runs read-only commands (NODE_ENV + nginx site config), then exact nginx commands, staging first, **live only after Harun's yes**. Cloudflare later (Harun's DNS decision; `api.taskmint.me` must not go behind it: CPX IP check + fraud IP check).
- **Tests:** backend 746 / 742 / 4 known (new phase60), frontend 155 / 150 / 5 known (new performance-requests), build ok.
- **Security finding, reported, not fixed (waiting for the user):** socket `sendMessage` in `backend/server.js` trusts the client's `userId` (IDs are public in the live feed: anyone can post chat as any user or admin); `identify`, `joinSupportRoom` and the admin join events have no auth check. Fix before live.

## UPDATE 2026-12-16: polling replaced by socket push (commit e713e9e, merge-main-test, BACKEND + frontend, NOT on staging yet)
- **Harun / designer:** replace the polling for notifications, live feed and profile updates with Socket.io or SSE.
- **Notifications:** no timer at all (the 60 s backup from 51b9d6c is gone); load on `notificationsChanged`, reconnect, tab return, panel open.
- **Live feed (dashboard bar + landing page):** no timer. New `backend/utils/feedPush.js`: Transaction hooks and User name/picture/privacy hooks trigger one query 1.5 s later and emit `feedRows` to all pages only if the feed changed (spin wins: second look after 10 s). The feed query moved from `routes/public.js` into that file and is shared by the endpoint.
- **Spin / pack / album pages:** the 15 s status polling is gone; they reload on a pushed notification or balance for the user (`utils/userDataEvents.js`) and on tab return. Changes made by a script outside the backend process are not pushed (seen after tab return or reload).
- **Bug fixed on the way:** the wallet socket in `AuthContext` did not identify again after a reconnect, so balance push stopped after a server restart.
- **Still polling on purpose (60 s, small):** leaderboard page, landing page stats, admin panel counters.
- **Checked:** real LiveEarningsBar + real models + temporary local MongoDB + headless Edge: 0 requests in 60 s idle; new earning, admin approval and another user's rename visible after 1.7 s; spin win after 10 s. Notifications: 0 requests in 75 s idle, sound 0.55 s after a push. Backend 749 / 745 / 4 known (new phase61), frontend 156 / 151 / 5 known, build ok.
- **NEXT:** user deploys backend + frontend on staging, tests with two browsers. Point 4 (gzip/cache) still waits for the user's nginx output; socket `sendMessage` security hole still waits for the user's answer.

## UPDATE 2026-12-16: proof instructions field removed, proof upload translated (commit 111fd60, merge-main-test, frontend only, NOT on staging yet)
- **Harun:** delete the field where the admin types proof instructions (the fixed "Upload Proof / Upload screenshots..." text is enough) and translate the proof area into all languages.
- **Done:** no field in Admin > Direct Offers, no "Proof Instructions" box in the offer popups (also gone for old offers; the saved text stays in the DB, backend untouched). `ProofUploadView` uses `offers.proof.*` in all 10 languages, known submit errors from the server are shown translated.
- **Also:** offer popup keys that were still English in es/pt/ru/pl/tr translated; the Turkish offer and Goodpicks texts contained a lot of Italian, replaced with Turkish.
- **Checked:** real modal in headless Edge (fake offer with old instructions text): es desktop incl. error + successful submit, de and ur on mobile width. Backend 749 / 745 / 4 known, frontend 157 / 152 / 5 known, build ok.
- **NEXT:** user deploys the staging frontend, then the German reply to Harun.

## UPDATE 2026-12-16: database distance measured, live vs staging (no code change)
- **Harun:** "which database? it should already all be in the same region". He is right for live.
- **Measured** from the office PC (read-only GETs, ~25 pairs, reused connection, median): `/api/health` (no DB) against `/api/public/r/ZZZZZZZZ` (one `User.findOne`). **Live** `api.taskmint.me`: 190 ms vs 195 ms = **about 5 ms server to DB**. **Staging** `taskmint.itskode.com`: 193 ms vs 359 ms = **about 166 ms server to DB**.
- **This corrects the older notes in this file:** "database far away / move the database into the server's region before live" is true for **staging only**. Live needs no database move. Slow API times measured on staging do not carry over to live.
- **Also clarified:** Harun's multi-user question was about many different users using spin/packs at once (no problem by design, own accounts per user; real load test still not done, offered before launch), not about double use. The user wants Harun told that the same user in several tabs is protected too.
- German reply with all three points given to the user (not known yet whether sent).

## UPDATE 2026-12-16: Harun asks what is missing for taskmint.me (no code change)
- **Harun:** what is still missing until everything goes to taskmint.me, payouts must be done too, and does everything still update without a reload? Also asked what Cloudflare is (explained: free account + nameserver change, not urgent, he should not switch anything himself).
- **This is NOT a go-ahead for `main`.**
- **List given to the user for Harun:** staging deploy + his test; chat security fix; gzip/cache; load test; ArcScale real conversion + chargeback; CPX test mode off + new Security Hash; TheoremReach real survey; keys and postback URLs on live; his decision on casino hold / age-country rules; landing text (other dev); payouts (Tremendous + crypto, separate job). Asked him whether to go live before or after payouts.
- **Without reload:** notifications, balance, live feed, profile picture/name, spins/packs by push; leaderboard about every minute.

## UPDATE 2026-12-16: Harun's follow-up questions to the open-items list (no code change)
- He asked: which chat security hole, which casino-hold / country decision (says it was never discussed), which landing page text, what about the payout system, are requests still sent every 1-2 s per user, and do WebSockets need an account.
- Answer drafted: casino hold / age-country is only an optional suggestion from the ArcScale feed (many casino offers), **not a blocker for live**; landing text = the section about pack opening from the other developer; payouts today are manual by the admin, planned: Tremendous + one crypto provider with admin approval, needed from him: Tremendous account/sandbox key and the crypto provider; Socket.io is a free library on our own server, no account. No price in the message.

## UPDATE 2026-12-16: Harun's decisions and requests (hold, landing, payouts, album list; nothing built yet)
- **Hold:** no special casino hold (hold follows how long ArcScale takes to pay him). **No age verification** for now, maybe later when the site is big.
- **Landing page:** the pack-opening part is animated, not text; the other developer had not started because we told him to wait. Harun asks if they can do it now and we merge (answer: yes, own branch from `merge-main-test`, never push to `main`).
- **Payouts, his requirements:** automatic via the Tremendous API; admin setting for the amount up to which a payout is automatic, above it manual approval (this replaces "admin approves every payout"); every payout needs a unique transaction id so double clicks cannot pay the same coins twice.
- **Album list, his request (important to him, $999 reserves):** admin list of users with their card count (e.g. 87/100), sorted from closest to 100 down to fewest. Exists already: Admin > Card collection > Statistics with counts per missing-cards group and the claims list (`collectionStats.js`). Missing: the per-user list.
- **He asks:** can Tremendous start now? Yes, needs his Tremendous sandbox account; crypto provider still not named. Price for payouts still not confirmed.

## WEITERMACHEN HIER (2026-12-16, user goes home and continues there)
The last thing on the table: I asked "Shall I build the album card list in the admin panel and also fix the chat security hole, test both and push to `merge-main-test`?" The user answered: will do it at home. **Neither is started.**

In order:
1. **Admin list of users with their card count** (87/100 etc., closest to 100 first, down to fewest), in Admin > Card collection next to the existing Statistics. Harun says it is very important ($999 reserves).
2. **Chat security hole:** socket `sendMessage` in `backend/server.js` trusts the client's `userId`; `identify`, `joinSupportRoom` and the admin join events have no auth check. Before live.
3. **Payouts (Tremendous):** automatic below an admin-set amount, manual approval above, unique transaction id against double payouts. Needs Harun's sandbox account; crypto provider not named; **price not confirmed (last $125, scope is bigger now)**, user decides before starting.
4. **Staging deploy (user, PuTTY), still pending as far as known:** merge-main-test up to `111fd60`, backend + frontend. Then two-browser test of live feed / push.
5. Server: gzip/cache (needs the user's nginx + NODE_ENV output, staging first). Later: load test, rest of the list for Harun above. Landing animation: other developer, own branch from `merge-main-test`.

German reply to Harun's last message was drafted (hold/age, landing, auto payouts, card list, Tremendous); not known whether sent. Never push to `main` without the user's explicit go-ahead.

## UPDATE 2026-12-17: chat security fix (commit 22fb50a, merge-main-test, BACKEND + frontend, NOT on staging, NOT on main)
- **Fixed:** socket `sendMessage`, `identify`, `joinSupportRoom`, `joinAdminChat`, `joinAdminSupport` now require a verified Firebase token (ban/blocked and 2FA checked, `backend/utils/socketAuth.js`; client helper `frontend/src/utils/socketAuth.js`). Also found and fixed: `supportTicketUpdate` was broadcast to every socket (now staff room only) and public `GET /api/chat/history` returned chat users' email addresses (removed).
- **Checked:** new phase62; the real `server.js` run locally with fake DB/Firebase and a socket client (posting as another user refused, foreign balance push refused, own push works, empty payloads fine). Backend 755 / 751 / 4 known, frontend 157 / 152 / 5 known, build ok. Not clicked through on staging yet.
- **URGENT:** the same holes are on `main` = live taskmint.me. Going to live needs the user's explicit go-ahead. Backend and frontend must be deployed together; tabs that were open before need one reload.
- **NEXT:** deploy staging (backend + frontend), test: chat message, support chat user <-> admin, admin chat page, coin notification/balance push, a 2FA account. Then ask the user about live.
- **Harun's messages (12-16 evening / 12-17):** he sent the Tremendous logins (sandbox + production) in Discord (credentials NOT stored here; payouts not started) and two requests from the animation designer, not started: (a) dashboard top bar: logo and "Earn" overlap at about 1025-1180 px (gap, tighter menu, or mobile menu below 1200); (b) landing logo blurry on 1x screens (whole-pixel size and position, maybe without the header's backdrop-filter). He asked twice whether the user is working on it.

## UPDATE 2026-12-17: header overlap + landing logo (commit daaa5bf, merge-main-test, frontend only, NOT on staging yet)
- **Header (designer's point 1):** measured in headless Edge with the real Header, all 10 languages. Before: menu ran up to 82 px into the logo at 1024-1180 (Russian up to ~1270, profile button 175 px off screen). Fix: CSS in `index.css` (`.tm-desk-*`): at 1024-1199 no left shift, tighter gaps, 14 px text; Russian up to 1327. After: at least 20 px gap in every language, nothing off screen, other languages unchanged from 1200 up.
- **Landing logo (point 2):** was 140 x 25.58 at y 24.2. Now height 26, y 24, and x on a whole pixel at 9 tested widths 1024-1920 (CSS `round()`). The header's backdrop blur is unchanged (only to be tried if it still looks soft).
- **Found on the way:** `Landing.jsx` cleanup still called `clearInterval(pollId)` after e713e9e removed the variable -> ReferenceError when leaving the landing page. Fixed (was only on merge-main-test, not on main).
- Frontend 160 / 155 pass / 5 known, build ok; backend not touched.
- **NEXT:** staging deploy (backend + frontend, the chat security fix 22fb50a needs both), then the reply to Harun. Live only on the user's explicit go-ahead; the chat holes are still open on live.

## STATE end of 2026-12-17 (continue here)
- **merge-main-test is at `daaa5bf`.** New since the last recorded deploy: chat security fix `22fb50a` (backend + frontend) and header / logo / landing fix `daaa5bf` (frontend). Neither is confirmed on staging.
- **1. Deploy staging (user runs it):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`
- **2. Test after Ctrl+F5:** dashboard header at ~1100 px; landing logo; public chat message; support chat user <-> admin; admin chat page; coin notification / balance updates without reload; one account with 2FA.
- **3. Also still to look at:** profile picture in the live feed chips (seen not updating once on staging); first Cash Spin start (console line `[spin] first spin: ...` not received yet).
- **4. Then Harun:** German reply is drafted in the chat (header + logo done, chat hole closed, asks Harun to test chat and support). Not to be sent before the deploy.
- **5. Then live:** the chat / socket holes are still open on taskmint.me. Push to main only on the user's explicit go-ahead, backend + frontend together.

## UPDATE 2026-12-17: Tremendous sandbox key in place (no payout code yet)
- Harun gave the Tremendous logins in Discord (sandbox testflight + production app, same login; **credentials NOT stored here**). The user created a sandbox API key (Read and write, any IP) and put it in `backend/.env` (git-ignored) and in the **staging** server `.env`: `TREMENDOUS_API_KEY`, `TREMENDOUS_BASE_URL=https://testflight.tremendous.com/api/v2`.
- **Checked:** read-only GETs `/funding_sources` and `/products` with the key answer HTTP 200 (key works, sandbox only). Nothing was sent, no payout code exists yet.
- **Rules:** production key only on go-live day, with "only specific IP addresses" = live server IP, into the live `.env` only, never in chat or repo. Tell Harun later: stronger password + 2FA on the Tremendous account.
- **Still open before building payouts:** price not confirmed (last $125, scope grew: auto below an admin amount, manual above, unique transaction id); Harun's answer which methods (PayPal, gift cards) and which countries; crypto provider not named.

## UPDATE 2026-12-17: payout price settled
- The user says Harun agreed to pay **$125** for the payouts (Tremendous). Scope as agreed in chat: automatic below an admin-set amount, manual approval above, unique transaction id, plus a crypto provider.
- Questions for Harun drafted (methods, countries, crypto provider, default auto limit, what happens to the existing manual methods, minimum payout). Answers pending; building starts with the sandbox key already in `.env`.

## UPDATE 2026-12-17: new landing page + designer's mobile fixes v9 (just received, being checked)
- **Other developer:** says he updated the new landing page and it is **in `merge-main-test`**; "tell the other developer later to merge it with the main branch so it becomes live". **Do NOT merge into `main`** (auto-deploys live); only the user's explicit go-ahead.
- **Harun asks:** (1) check/merge the new landing page (into `merge-main-test`), (2) fix the mobile pack opening problems from the designer's list https://github.com/timirna/taskmint-demo/blob/main/collection/MOBILE_FIXES_v9.md (open-pack button was put at the bottom because of the bottom menu; bugs in the card view), files in `TaskMint_v9.1_changed_files.zip` (untracked in GPT, never commit it).

## UPDATE 2026-12-18: Tremendous plan in phases (given to the user; no payout code yet)
1. **Backend core:** Tremendous client (sandbox), order with `external_id` = withdrawal transaction id, status change `pending` -> `processing` atomically before sending (today `/admin/withdrawals/:id/approve` reads then saves, so two clicks can both pass), failed send = back to pending or refund; never a second send on a timeout without checking the order. Tests.
2. **Admin:** on/off switch, auto limit (below = sent at once, above = manual approve), which products and countries; approve button really sends.
3. **User withdrawal page:** choose PayPal / gift cards by country, 10 languages; design stays as it is.
4. **Status and test:** Tremendous webhooks / status check, sandbox end-to-end on staging, then Harun; production key only at go-live.
- **Crypto:** separate, provider not named.
- **Need from Harun before phase 2/3:** methods, countries, keep the old manual methods or replace them.

**Unfinished, only on the office PC (not committed):** designer's mobile fixes v9 in `GPT-merge-test` (`Collection.css`, `CollectionAlbum.jsx`, `CollectionPack.jsx`). Frontend tests 160 / 155 / 5 known, build ok. Pack page checked at 390x844 in headless Edge: touch scroll, scroll-into-view and no canvas redraw on resize work; **the Open button is still below the fold** because the buy panel is tall (next: move the button to the top of the panel on phones). Album viewer not tested in the browser yet.

## UPDATE 2026-12-18: Tremendous phase 1 built (commit 997e17d, merge-main-test, BACKEND only, NOT on staging, NOT on main)
- **New:** `services/payouts/tremendousClient.js` (key/URL from `.env`; live API blocked without `TREMENDOUS_ALLOW_LIVE=true`), `payoutService.js` (`sendPayout(txId, { productId })`: atomic claim, `external_id` = transaction id, state in `metadata.payout`), `scripts/tremendous-sandbox-check.js`. **Nothing in the app calls sendPayout yet**; wiring comes with phase 2.
- **Bug fixed:** two quick clicks on admin Reject could refund a withdrawal twice (approve had the same race). **Still open on live.**
- **Checked:** sandbox with the real key: order EXECUTED, same id again 201 same order, other amount 409, lookup by our id works. Temporary MongoDB: 10x reject = 1 refund, approve/reject mix = 1 winner, 10x send = 1 order, no reject while sending. Backend 763 / 759 / 4 known.
- **For phase 4:** a retry after an order with status FAILED was not tried in the sandbox (same external_id may return the failed order; reject stays possible). A payout left 'unknown' blocks reject on purpose until a resend/lookup resolves it.
- **Staging deploy (backend only):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend`
- **Phase 2 needs from Harun:** PayPal / gift cards / both, countries, keep the old manual methods or replace them. Update message for Harun drafted.
- Mobile fixes v9 still uncommitted in `GPT-merge-test` on the office PC (Open button below the fold, album viewer untested).

## WEITERMACHEN HIER (2026-12-18, user continues at home)
In order:
1. **Finish the designer's mobile fixes.** The unfinished code is on branch **`wip-mobile-v9`** (one commit on top of `997e17d`; pushed, never deploy it as it is). At home: `git fetch && git switch wip-mobile-v9`. Open: (a) on phones the Open button is still below the fold, because the buy panel is tall; planned: put `.tm-btn` at the top of the panel at <=900px (CSS order only, design otherwise unchanged); (b) album viewer not tested in the browser (lock, touch tilt, scroll restore; test script `mob.mjs` is only in the office scratchpad); (c) then tests + build, merge into `merge-main-test`. Fix list: https://github.com/timirna/taskmint-demo/blob/main/collection/MOBILE_FIXES_v9.md (the zip `TaskMint_v9.1_changed_files.zip` is only on the office PC).
2. **Staging deploy (user):** `merge-main-test` at `997e17d` (new landing page `9a8499d` + Tremendous phase 1), backend + frontend. Check the new landing page with Harun.
3. **Send Harun** the phase 1 update (drafted), with the questions: PayPal / gift cards / both, countries, keep the old manual methods?
4. **Tremendous phase 2** (admin settings) after his answers. At home the `.env` needs `TREMENDOUS_API_KEY` and `TREMENDOUS_BASE_URL` for sandbox runs (not in git).
5. Still open: album card list per user (87/100) for Harun; gzip/cache; the chat hole and the double-refund bug are **still open on live** (push to `main` only on the user's explicit go-ahead).

## UPDATE 2026-12-18: Harun's answers for Tremendous (decisions for phase 2 and 3)
- **Automatic up to $5**, above that manual approval.
- **Methods:** PayPal, bank payout, Visa, gift cards. Everything through Tremendous; **nothing of the old manual payouts stays**. Crypto later (he has no provider yet).
- **Countries only:** US, DE, GB, FR, IT, CA, AU, ES, NL, PL, BE, TR.
- **Minimum per option** (each gift card / method has its own min, max or fixed amounts).
- **Fees:** gift cards none; PayPal and bank have a payout fee; Visa he is not sure.
- **Geo:** no country selection; the user directly sees the options for their IP country; keep the current design; label the country on the card (e.g. Amazon US / Amazon DE) because of VPN users.
- **Checked in the sandbox (read-only):** gift cards exist in all 12 (TR only 6). PayPal and Visa: all except TR (none). Bank: US ("Bank Transfer", ACH), DE/FR/IT/ES/NL/PL/BE (EUR), GB, AU, CA; not TR. Products have their own currency and min/max in `skus` (phase 2 must send/convert correctly).
- **To ask him:** Litecoin and book withdrawals disappear then, ok?; fee for PayPal/bank/Visa (today 5 %); TR only gift cards ok?; countries outside the list see what?
- Scope is larger than at the $125 agreement (bank, Visa, geo-targeting, per-option minimums): user's decision.

## UPDATE 2026-12-18 (leaving the office)
- **Nothing sent to Harun after his answers** (reply drafted only). All code is pushed; continue at home with the "WEITERMACHEN HIER (2026-12-18)" list, plus his answers above (phase 2 can start).

## UPDATE 2026-12-19: Tremendous payouts phase 2 built (commit 4983ddd, merge-main-test, BACKEND + frontend, NOT on staging, NOT on main)
- **Harun (12-19):** existing design, no new design; all options of the user's IP country shown directly; Litecoin and books stay; user pays the fee. CSV export of all payouts for German tax records asked for (NOT built, to be decided).
- **Built:** switch in Admin > Settings "Tremendous Payouts" (default OFF = old behaviour). On: the Withdraw page shows PayPal, bank, Visa, gift cards (listed brands) and Litecoin as tiles; country by IP (`geoip-country`, GeoLite2 data by MaxMind); limits, fixed amounts and currency from Tremendous (`/products`, `/forex`); 10 languages. Files: `services/payouts/{catalog,withdrawal}.js`, `components/wallet/PayoutOptions.jsx`.
- **Automatic rule:** up to the per-request limit AND within a per-user 24 h cap (added by us so the limit cannot be split into many requests; 0 = no cap), no fraud flag; else admin approves and the click sends through Tremendous.
- **Checked:** backend 771 / 767 / 4 known, frontend 163 / 158 / 5 known, build ok; tiles and amount screen in headless Edge. **Not checked against the real Tremendous catalogue** (no key on this PC): category names, bank/Visa products, images, currencies.
- **Staging deploy (backend + frontend):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`
- **Then:** `cd /var/www/taskmint-staging/backend && node scripts/tremendous-catalog-check.js DE` (read-only). Testing from a country without payouts: add `TREMENDOUS_TEST_COUNTRY=DE` to the staging `.env` (ignored with a production account), restart, switch on in Admin.
- **Open:** users outside the 12 countries see only Litecoin (ask Harun); real Tremendous fee rates; old pending requests stay manual; status webhooks not built.

- **12-19, after the first staging catalogue run (DE, 8 options):** PayPal showed in AUD (Tremendous states its limits in AUD); fixed in 874c550 (backend only). Sandbox DE: no Steam/Spotify/Apple, Netflix from 50 EUR, Visa limits stated in USD.

- **12-19 staging test:** tiles work (DE). Automatic $1.90 PayPal was refused: the Tremendous sandbox e-mails only team members. Fixed in 62a4f49: sandbox uses LINK delivery; a retry after a refused order gets a new external_id (<txId>-rN), id written before sending. Backend 773 / 769 / 4 known. Still to verify on staging: Approve on the two pending test withdrawals.

- **12-19 staging: automatic payout works** (PayPal, $1.90, state Completed) when the recipient is the Tremendous account e-mail. With other addresses the sandbox refuses ("delivered by email ... members of your organization") although our request asks for LINK; a direct LINK order to an example.com address executed (USD and EUR). Sandbox-only message; test with team member e-mails. Still to verify: Approve above $5, Reject refund.

- **12-19 staging tests passed:** automatic payout below the limit, admin Approve above $5 (Completed), Reject refunds the coins. NEXT: Harun tests on staging (recipient must be a Tremendous team member e-mail in the sandbox). Before live: production key (live server IP only), `TREMENDOUS_ALLOW_LIVE=true` on the live server only, funding in Tremendous, merge to main only on the user's explicit go-ahead.

## UPDATE 2026-12-19: Harun after the first payout test (built, commit c782794, merge-main-test, NOT on staging yet, NOT on main)
- PayPal, bank, Visa: every country Tremendous lists (no 12-country limit any more, Turkey rule dropped); gift cards follow each product's country list, own currency; Litecoin for everyone.
- Books are single tiles with their cover (same preview / address windows, same German-IP rule). Admin already adds books one by one.
- Notifications: "Withdrawal Pending" on request, approved as before, "Daily automatic limit reached" when the 24 h cap holds a payout.
- Backend 773 / 769 / 4 known, frontend 163 / 158 / 5 known, build ok. To see books from outside Germany on staging: Admin > Books, Germany-only off (switch back after).

## UPDATE 2026-12-21: Harun's follow-ups (withdraw page in sections, fee line, pack size) (built, commits 7f19d15 and 68639bf, merge-main-test, NOT on main)
- **Harun's messages (12-20 / 12-21):** wants PayPal / bank / Visa as one group, gift cards one group, books one group (his picture: "Auszahlen" row + "Geschenkkarten"); the user must see the fee ("5 % Gebühren", number from the admin setting); asked where the payout settings are in admin, how to add other gift cards, how he can test geo targeting without a VPN, and whether the minimum payout was entered; sent the designer's pack size fix (zip `TaskMint_SmallerPack_Fix_v9.2.zip` in GPT-main, untracked, never commit); asked three times "any progress?".
- **Built:** Withdraw page now has three sections (Withdraw: PayPal / bank / Visa / Litecoin, Gift cards, Books), same tiles; the fee percent (from the admin fee per method) is under PayPal / bank / Visa tiles and in the form before an amount is chosen. New keys `withdraw.poSecPay/poSecGift/poSecBooks/poFeeNote` in 10 languages.
- **Pack opening:** designer's v9.1 mobile work (branch `wip-mobile-v9`) merged and v9.2 desktop fix ported: `--tm-stage-max` 480px, the pack box fits the window (the page measures the space above the box in `CollectionPack.jsx`, sets `--tm-desktop-chrome`), compact side panel on low windows, text parts of the buy panel hidden after the opening, probabilities folded after the opening; on phones the Open button is at the top of the panel directly under the pack (CSS order only). Checked in headless Edge: 1366x768 pack bottom 740, 1280x720 fits, 390x844 Open button at 782-834. Not tested: the album card viewer (designer's v9.1 changes), a real opening on a phone.
- Frontend 163 / 158 / 5 known (logo paths, Add Goal x3, locale registry), build ok.
- **Answers still owed to Harun (not built, scope for the user to decide):** payout settings are in Admin > Settings > "Tremendous Payouts" (switch, auto limit, daily cap, fee per method, gift-card brand list = add other brands by name); geo test: admin "country preview" would be NEW work; minimum payout is a fixed code value (1 USD after fee), an admin field would be NEW work.

## FULL STATE FOR THE OFFICE LAPTOP (written 2026-12-21, night; read this first tomorrow)
The user (writes Roman Urdu; answer in Roman Urdu, questions in simple English) did NOT send Harun the reply below yet. Tomorrow: pull, deploy staging, check, then send.

### What happened since the last "Deine Punkte sind jetzt auf der Testseite" message (sent 12-20 00:10)
Harun (German, informal "du") answered over the next hours:
1. **12-21 01:23:** "Can you make PayPal, bank transfer and Visa ONE category, gift cards one category and books one category? Everything is thrown together, it does not look good. Like in this picture, nothing big or special." His picture: heading "Auszahlen" with a row of tiles (PayPal, Visa, Bank, Solana, Litecoin, Dogecoin), then heading "Geschenkkarten" with gift-card tiles (Google Play, Amazon, supermarket cards, Roblox, Penny, PlayStation, Nintendo eShop). "But sorted."
2. **Questions from him (same time):** where in the admin are the payout settings? how do I add other gift cards? how do I know geo targeting works and which gift cards exist for which countries (he cannot use a VPN in many countries)? did you enter the minimum payout values yourself?
3. **01:49 (forwarded from the designer):** desktop pack-opening size fix, zip `TaskMint_SmallerPack_Fix_v9.2.zip` (only `collection/pack.html` and `tm.css`; `--tm-stage-max` 860px -> 480px; the box always fits in the window). Harun: "the pack is extremely big, now the designer fixed it, pls adjust it". The zip is in `GPT-main` (untracked, never commit it).
4. **04:35:** the user cannot see fees at PayPal and bank. Important: the user must see and know why they get less than they withdraw; in the design the fee was shown. To keep the design simple: just a small info "5 % fees", and the number must follow the admin setting (changes if the fees change).
5. Then "gibts Fortschritte?" (15:38), "?" (21:57), "noch da?" (12-21 01:51). He is waiting: answer him quickly.

### What I built for it (all on `merge-main-test`, pushed; NOT on `main`)
- `7f19d15` Withdraw page in 3 sections: "Withdraw" (PayPal, bank, Visa + Litecoin), "Gift cards", "Books"; same tiles, no new design. Fee percent (admin fee per method) under PayPal / bank / Visa tiles and in the form before an amount is chosen. New i18n keys `withdraw.poSecPay`, `poSecGift`, `poSecBooks`, `poFeeNote` in 10 languages. File: `frontend/src/components/wallet/PayoutOptions.jsx`.
- `68639bf` Pack opening: merged the designer's unfinished v9.1 mobile work (old branch `wip-mobile-v9`, now merged, can be ignored) and ported v9.2: `--tm-stage-max:480px` (`Collection.css`), stage width uses `--tm-desktop-chrome` (`CollectionGenerated.css`), `CollectionPack.jsx` measures the space above the box (effect + ResizeObserver on `.tm-col .banner`), compact panels on low windows, panel texts hidden and probabilities folded after the opening (desktop), on phones the Open button is at the top of the buy panel directly under the pack (CSS `order`).
- Checks: frontend 163 tests / 158 pass / 5 known fails (logo paths, Add Goal x3, locale registry), `npm run build` ok; headless Edge: Withdraw page 1200 and 390 wide without overflow; pack page at 1366x768 (bottom 740), 1280x720, 390x844 (Open button at 782-834 of 844).
- NOT tested: the designer's album card viewer (v9.1 changes, now in this branch), a real pack opening on a phone, the fee line on the real staging wallet. Please test these on staging.
- Local worktree `GPT-merge-test` has a leftover local branch `pack-v92` (same commits, can be deleted); work on `merge-main-test`.

### Staging deploy (user runs it, server 81.17.100.61, `/var/www/taskmint-staging`)
```
cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
```
Never `pm2 restart all`. Commit `c782794` (all-country options, book tiles, notifications) was already on staging when Harun wrote; `7f19d15` and `68639bf` are NOT deployed yet (as far as known).
Checks after deploy: Withdraw page shows the 3 sections and "5% fee"; books tiles (Admin > Books, "Germany only" off for the test from Pakistan, switch back after); a withdrawal gives the "Withdrawal Pending" notification; pack page on desktop fits the window, on a phone the Open button is under the pack; album card viewer opens and closes on a phone. Optional: `cd backend && node scripts/tremendous-catalog-check.js TR` (does Turkey list Visa?).

### Draft reply for Harun (NOT sent yet; send after deploy and check; German, informal "du", no greeting)
```
Die Auszahlungsseite ist jetzt sortiert: PayPal, Bank, Visa und Litecoin oben, dann Gutscheine, dann Bücher. Bei PayPal, Bank und Visa steht die Gebühr (z.B. "5% Gebühren") direkt am Feld und im Fenster, der Wert kommt aus der Einstellung im Admin. Die neue Packgröße vom Designer ist auch drin, auf dem Handy liegt der Öffnen-Button jetzt direkt unter dem Pack.

Zu deinen Fragen: Die Einstellungen findest du im Admin unter Einstellungen > "Tremendous Payouts" (Schalter, Auto-Limit, Tageslimit, Gebühr pro Methode, Liste der Gutschein-Marken). Weitere Gutscheine fügst du dort über den Markennamen hinzu. Das Mindestlimit ist aktuell fest im Code (1 USD nach Gebühr), das habe ich nicht im Admin einstellbar gemacht.
```
A short holding message ("bin dran, melde mich gleich") is fine if he asks again before the deploy.

### Open decisions for the user (do NOT agree to these in drafts without asking the user)
- **Country preview in admin** (Harun cannot test geo without a VPN): small admin tool, enter a country code, see the options offered there; built on `optionsFor` in `backend/services/payouts/catalog.js`. NEW scope, not built.
- **Minimum payout as an admin field** (now a code constant `MIN_USD` in `backend/services/payouts/withdrawal.js`, 1 USD after fee). NEW scope, not built.
- Book tiles were also new scope: the user wanted to discuss extra payment with Harun before saying "done". Payout CSV export for German tax records is NOT built (price/decision pending).
- Litecoin is in the first row ("Withdraw") because Harun's picture has crypto next to PayPal/Visa; change only if he asks.

### Before going live (unchanged)
Production Tremendous key only on go-live day, restricted to the live server IP, only in the live `.env`, never in chat/repo; `TREMENDOUS_ALLOW_LIVE=true` only on the live server; Tremendous account funded; tell Harun to use a stronger password + 2FA on the Tremendous account; merge to `main` only on the user's explicit go-ahead (backend and frontend together; every push to `main` auto-deploys live). The Tremendous sandbox only e-mails Tremendous team members (test with the team e-mail). Exact fee rates to confirm with Harun (default 5 % PayPal/bank/Visa, 0 gift cards; he said 3-5 %). Status webhooks not built. Still open on live taskmint.me: chat security holes and the double-refund bug (fixed only on the working branch). Other open items: first Cash Spin start delay, live-feed picture check, gzip/cache nginx, landing animation by the other developer.

### Rules to keep (project instructions)
Commit and push tested work to `merge-main-test` without being asked; never push to `main` without explicit go-ahead and ask right before; the user runs server deploys. Do not touch reward calculation, holds, reversal/idempotency, click identity, manual-offer logic unless that is the task. No design changes without Harun asking (header least of all). No prices, passwords, keys, other people's e-mails or user IDs in HANDOFF. Drafts for Harun: German, informal "du", short, copy-paste block, no opening greeting, first line `Written for: Harun (German, informal "du").`, never say something is on the test site before the user deployed, never accept new work in a draft without asking the user. Report test results with exact totals and name the failing tests.

## UPDATE 2026-12-21 (night): Harun's three requests, part done (commit 19c1243, merge-main-test, frontend + backend, NOT on staging yet, NOT on main)
- **Done:** pack title "Taskmint" (10 languages); withdraw first heading "Payment methods" (10 languages; user chose it); **own min and max per method in admin** (Admin > Settings > "Tremendous Payouts": PayPal/bank/Visa/gift cards, USD, 0 = only Tremendous' limit). The server narrows the same options the form shows (`applyAdminLimits` in `services/payouts/withdrawal.js`). Empty or 0 = no change.
- **Answers for Harun (user's questions):** numbers are automatic from Tremendous (amounts, currency, brands list, `/products` and `/forex`); typed by admin: fee per method, auto limit, 24 h cap, brands, own min/max. The settings card is in Admin > Settings (last menu item, main admin only).
- **Checked:** backend 778 / 774 / 4 known (new phase64 + phase63 13/13 pass), frontend 163 / 158 / 5 known, build ok. Worktree needed `npm install` in backend (new `geoip-country` dependency from the pull).
- **NOT done: mobile bottom menu under the pack.** Harun says it still disappears under the pack opening on mobile. CSS check: nav is `z-40` (Header), pack elements are below it, panel is static on phones, so no obvious stacking conflict. **Not reproduced yet**: the test harness stubs the Header, so it must be run with the real Header on 390x844. Ask Harun for phone model and a short screen recording if it does not show in the browser.
- **Open question for the user:** the heading for PayPal/bank/Visa is now "Payment methods"; tile names stay as Tremendous gives them (PayPal International, Bank Transfer (EUR), Virtual Visa). Harun may mean these tile names by "category names": ask him.
- **Harun's Discord (12-21):** asked three times for progress; the holding message the user sent at 18:13 said the mobile version was done, which it is not verified. Send the real update after the mobile check.
- **Still open:** deleted file `taskmint-offerwall-race-fix.patch` in local git (not deleted by us; ask the user). Live: chat holes and double-refund bug still open, fix only on working branch.
- **Staging deploy (user):** backend + frontend, `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`

## UPDATE 2026-12-21 (late): mobile check done with the REAL header (commit 89059fe, merge-main-test, frontend CSS only, NOT on staging, NOT on main)
- **Method:** headless Edge 390x844, touch, real `Header` (only Header's data hooks stubbed: notifications, daily bonus), project Tailwind/postcss, pack page and album page. Harness in the office scratchpad (`anim/build_hdr.mjs`, `navcheck.mjs`).
- **Bug found and fixed:** the site's bottom menu was covered by the pack page on phones (at scroll 0, scroll 133 and during the pack opening, 14 of 14 samples). Cause: the mobile buy panel kept `z-index: 30` from the desktop CSS; the menu sits in a z-30 header wrapper, so the panel painted over it. Fix: `.tm-col .buy{z-index:auto}` on phones only (Collection.css). After: menu on top at every position and during opening (14/14).
- **Album viewer on phones:** page locked (body fixed, scroll restored on close: 600 -> 600), touch tilt without transition while the finger moves, eases back on lift, blur removed on phones (minifier had dropped the unprefixed `backdrop-filter:none`; now written alone).
- **Still open (design decision, not changed):** on 390x844 the pack takes the full width, so the Open button sits at 818-870 px, partly under the 69 px bottom menu (menu top 775). `--tm-mobile-chrome` does not change it at this width. Options for Harun: smaller pack on phones, or accept scrolling ~90 px. **Do not change the design without Harun.**
- **Checks:** frontend 163 / 158 / 5 known, build ok.
- **Staging (user):** frontend only for this commit: `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`

## STAGING DEPLOY LIST (2026-12-21, read first; both commits must go to staging together)
Latest `merge-main-test` = `89059fe`. Since the last staging deploy it contains: `19c1243` (backend: own min/max per method in admin; frontend: "Taskmint" pack title, "Payment methods" heading) and `89059fe` (frontend CSS: phone menu on top, album viewer without blur). Earlier commits from 12-21 (`7f19d15`, `68639bf`, `c782794`) are in it too, not deployed yet as far as known.

**Full command (backend + frontend, user runs on PuTTY):**
```
cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
```
`npm install` in backend is required (new dependency `geoip-country`). Never `pm2 restart all`.

**Checks after deploy (Ctrl+F5):** Withdraw page: headings "Payment methods", "Gift cards", "Books", "5% fee" under PayPal/bank/Visa. Admin > Settings > "Tremendous Payouts": new min/max fields per method, save and reload (values stay). Pack page on phone: menu visible at the bottom during and after opening. Album card viewer on phone: opens, card moves, closes, page back where it was. Pack title says "Taskmint".

**Open:** phone pack size (Open button partly under the menu at 390x844), needs Harun's decision; books/Visa real checks on staging; mobile real-device check by the user if possible.

## Harun's messages 12-21 and the reply
- Asked three times for progress; asked for the pack title "Taskmint"; asked for a mobile fix of the menu under the pack; asked that PayPal/bank/visa get a category name ("payout is not a category"); asked where the payout settings are; asked for the maximum payout per option.
- **Sent by the user at 18:13:** "Auszahlungsseite ist jetzt sortiert ... Packgroesse drin" (that message said the mobile part was done before it was checked; the reply below corrects it).
- **Reply drafted 12-21 night, NOT sent yet** (send after the staging deploy and the checks above). German, informal "du", no greeting.

## UPDATE 2026-12-22: Harun's messages of 12-21 19:23-21:55, four fixes built (commit 44eb454, merge-main-test, backend + frontend, NOT on staging, NOT on main)
- **What Harun wrote (after the 18:43 update):** "Zahlungsarten" is wrong (it covers everything): PayPal/bank/Visa need their own category name (real money) and crypto its own category (4 coins are coming); phone: the page slides down when the pack is opened, fix it (pack size on phones is fine as it is); do the amounts have to be typed by hand? (no, they come from Tremendous); asked whether typing a brand name is enough ("only the name and the logo comes"), whether "Amazon" is then offered in every country Tremendous serves, and whether a campaign must be created in Tremendous for the gift cards (payout must work without friction); wants: delete the old payout settings in admin and make an extra, bigger area for this function (the brand box shows only 2-3 names), search box for gift cards, books before gift cards, books only for German IPs; order in Germany: bank / PayPal, crypto, books, gift cards; outside Germany: bank / PayPal, crypto, gift cards; remove the manual min/max (Tremendous' own limits are enough); asked "noch da?"; asked why the live feed shows "DE DE" (picture: "adidas DE DE").
- **Built (44eb454):** (1) sections now: Cash (PayPal, bank, Visa), Crypto (Litecoin), Books, Gift cards; new key `withdraw.poSecCrypto`, `poSecPay` = "Cash" / "Bargeld" in 10 languages; (2) manual min/max removed again (admin card, settings model, route, `applyAdminLimits`, test file `phase64-payout-limits`); old values in the database are ignored; (3) feed label `brand` no longer doubles the country ("adidas DE", not "adidas DE DE"; entries already stored stay as they are); (4) phone: pack page no longer scrolls automatically when "Open pack" is pressed (`showStage` removed in `CollectionPack.jsx`).
- **Checks:** backend 773 / 769 / 4 known (admin form USD fields; frontend direct-offer start; offerwall reward provider name; reward calculation untouched); frontend 163 / 158 / 5 known; build ok; Withdraw page at 1200 and 390 wide, no overflow, order as above. The phone pack page without the scroll is NOT checked on a real phone: the pack may sit partly above the screen when the user presses Open; check on staging.
- **Answers for Harun (no code):** amounts, currency, countries, logos and the brands list come from Tremendous automatically; fee, auto limit, daily cap and the brand names are typed by the admin. A brand name such as Amazon shows each user the Amazon product of their country where Tremendous lists one (name match, so "Amazon" also finds "Amazon.de"). No Tremendous campaign needed: each payout is ordered through the API with the product id (to confirm once with a real sandbox gift-card order; the production account must have the products enabled). Books show only for German IPs while "Germany only" is on in Admin > Books (it was switched off for tests; switch it back on).
- **NOT built, needs the user's decision before agreeing with Harun:** search box above the gift cards; own bigger admin area for Tremendous payouts (brand list readable at once); removing the old payout settings in admin (check first what they still control: Litecoin and the Tremendous-off fallback; show the list before deleting).
- **Staging deploy (user, backend + frontend):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`. Checks: Withdraw page headings Cash / Crypto / Books / Gift cards in that order; admin card has no min/max fields; Open pack on a phone does not slide the page; a new gift-card payout shows the feed label without "DE DE".

## SCOPE DECISION 2026-12-22 (SUPERSEDED, see the last section: the user later told Harun "am doing whatever you requested now")
(old text, kept for history)
- The user's scope is the **Tremendous integration**: payout through the API, country options by IP, fee, auto limit and daily cap, admin approve / reject, notifications, admin settings. This is done and on `merge-main-test` (on staging after the user's deploys). Questions about Tremendous itself stay in scope.
- **Out of scope (design / layout; Harun should let his own developer or designer do it):** headings, section order, gift-card search box, a separate bigger admin area for the payout settings, admin layout, removing old admin settings for layout reasons, pack-opening size and phone layout of the pack page. What was already built on the side (withdraw sections Cash / Crypto / Books / Gift cards, book tiles, pack v9.2 port, phone fixes) stays as it is.
- **Do not start the following unless the user says so:** gift-card search box, bigger admin payout area, removing old payout settings (check Litecoin and the Tremendous-off fallback first), further pack / phone layout changes. If Harun asks for them again, send him to his own developer; if the user wants to take them, agree on price first.
- **Message for Harun (German; the user decides when to send it, after the staging deploy):** "Die Tremendous-Integration ist fertig: Auszahlung per API, Länder, Gebühr, Limits und Admin-Freigabe. Bei allem, was mit Tremendous zu tun hat, kannst du dich weiter bei mir melden. Design-Themen (Überschriften, Reihenfolge, Suchfeld, Layout, der Admin-Bereich) sind nicht mein Teil, bitte lass sie von deinem eigenen Entwickler machen. Zu deinen Fragen: Beträge, Währung, Länder und Logos kommen automatisch von Tremendous. Amazon wird in jedem Land angezeigt, in dem Tremendous es anbietet, eine Kampagne brauchst du dafür nicht."
- **Still in the Tremendous scope:** confirm one real gift-card order in the sandbox (also answers "is a campaign needed"), go-live (production key for the live server IP only, `TREMENDOUS_ALLOW_LIVE=true` on the live server only, funding, merge to `main` only on the user's go-ahead), exact fee percent with Harun, status webhooks (not built).
- Harun said earlier there is no designer any more: he may ask who does the design; the user decides the answer.

## UPDATE 2026-12-22 (day): Harun's 22 Dec requests done in code (commit cca268c, merge-main-test, backend + frontend, NOT on staging yet, NOT on main)
The earlier SCOPE DECISION above is OUT OF DATE. The user told Harun they will do the whole payout area (page + admin). Harun's requests, status:
- **Done (cca268c):** admin "Tremendous Payouts" brands are a list with remove buttons and an add field (duplicates ignored). The old "Payout Methods" card is removed; Litecoin minimum and fee are now two fields in the new card (they write `withdrawalMethods[litecoin]`, same as before). Gift card search box on the withdraw page (`withdraw.poSearch`, 10 languages).
- **Done (cca268c):** the coin deduction and the withdrawal record are ONE MongoDB transaction (`services/payouts/withdrawal.js`). The manual refund in the catch is removed (a rollback returns the coins; a refund on top would pay twice). Real replica-set test (scratchpad `push/withdraw-race.cjs`, mongodb-memory-server): 10 parallel withdrawals of 2000 coins from 5000 -> 2 succeed, 8 get 409, balance 1000, 2 records.
- **Already in 44eb454 (not on staging yet):** sections Cash / Crypto / Books / Gift cards, manual min/max removed, "DE DE" feed fix, no auto scroll on phone when "Open pack".
- **Still open:** payout CSV export. Columns must come from Harun first (German question drafted in the plan file; the user decides when to send). Litecoin in the new card is not yet checked in the browser.
- Checks: frontend 163 / 158 pass / 5 known fails; build ok. Backend 773 / 769 / 4 known fails. Phase64 + phase63 payout tests 18/18. NOT yet checked in a browser (admin card, search box): do this on staging after deploy.

### Staging deploy (user runs it, PuTTY, `/var/www/taskmint-staging`; latest `merge-main-test` = cca268c)
```
cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
```
Never `pm2 restart all`. Checks (Ctrl+F5): Admin > Settings > "Tremendous Payouts": brand list add/remove works, no "Payout Methods" card, Litecoin min/fee fields save and reload. Withdraw page: search box filters gift cards; sections Cash, Crypto, Books, Gift cards.

### Message for Harun (German, NOT sent; send only after staging deploy and the browser check)
Draft is in the plan file (`C:\Users\farrukh.saleeem\.claude\plans\image-1-qr-code-calm-spring-of-2ab3fac2-e834-41fb-94d1-20fdfecee3cc.md`). Before sending, correct it: the transaction and the parallel test ARE done now (say so only after the deploy); do not promise the export columns before he answers.

## UPDATE 2026-12-22 (evening): Harun's new message (export, Visa, cookies, answers) built on merge-main-test (commit see `git log`, NOT on staging, NOT on main)
- **Payout export:** `GET /api/admin/withdrawals/export?from=YYYY-MM-DD&to=YYYY-MM-DD` (CSV, UTF-8 BOM, both days UTC included, max 366 days, more than 20000 rows -> 422 instead of a cut file, formula cells get a leading apostrophe). Admin > Withdrawal Requests: From/To date fields + "Export CSV". Helpers `services/payouts/export.js`, test `tests/phase65-payout-export.test.js`.
- **Virtual Visa:** default fee 0% (`DEFAULT_FEES.visa`), tiles now under "Gift cards" (search box applies). **ACTION AFTER STAGING DEPLOY:** the admin fee for Visa was saved as 5 before; the saved value stays. Set Visa fee to 0 in Admin > Settings > Tremendous Payouts.
- **Facts checked in the sandbox (read-only product list):** Amazon.de countries = AT BE BG CH CY CZ DE LT LU LV; Amazon.fr = CH FR LU; Amazon.it = CH IT. Our catalog shows a product for a user's country if that country is in its list, so a Swiss user sees Amazon.de, Amazon.fr and Amazon.it. This is Tremendous's list, not our choice. Virtual Visa: 2 products (Virtual Visa covers ~200 countries, Physical Visa only US). Physical Visa also lands under gift cards now (0% fee).
- **Harun's questions, answers in short:** campaign: our orders need no campaign id (only funding source BALANCE + product); production not tested yet. Double click / 2 tabs: atomic balance check + one DB transaction; test 10 parallel = 2 paid, 8 refused, balance 1000. Failure: Tremendous refusal -> payout state failed, transaction stays pending for the admin; admin reject refunds the coins once; unknown result (timeout) is never paid or refunded blindly. Fraud: limits $5/request and $10/24h, only for users with clean fraud status, country by IP. Do not call it fully fraud-proof.
- **Cookies / storage the site sets (checked in code 22 Dec evening, for the cookie policy):**
  - Server cookie `__tm_did` (device id): HttpOnly, 12 months, SameSite=Lax, set by `routes/auth.js` (essential). Also kept in localStorage `__tm_did`.
  - Browser cookies (JS, 1 year unless noted): `taskmint_cookie_consent` (consent choice, also localStorage), `taskmint_theme`, `i18nextLng` (language), `chatOpen`, `chatLang` (chat language, also localStorage), `ref` (referral, 30 days; `pending_ref` in sessionStorage for the session).
  - localStorage only: `twoFactorToken` (2FA, login), `hasUnreadChat`, `tm-spin-sound` (Cash Spin sound on/off).
  - Login: Firebase keeps its own auth storage. Google Fonts loads from fonts.googleapis.com (third-party request).
  - Tremendous and the payout code set nothing in the browser (server calls only). Pack opening: no own cookie found. Offerwall iframes (CPX / ArcScale / TheoremReach) may set their own cookies: NOT checked.
  - The public cookie list is in the admin "Cookies" section (`CookieItem`), where Harun writes the text.
- **"DE DE" was NOT fully fixed in 44eb454; fixed now:** the country was still appended to names with a domain ("Amazon.de DE"). Rule now (`brandLabel` in withdrawal.js, same rule in the tile title of PayoutOptions.jsx): country added only to plain names. Old feed entries keep the old text.
- **Browser check of the admin and withdraw page (headless Edge, stubbed auth and fake API data, 22 Dec evening):** Settings: brand chips with remove + Add, no "Payout Methods" card, Litecoin minimum / fee fields. Withdraw: sections Cash (PayPal, Bank), Crypto (Litecoin), Gift cards (Virtual Visa, Amazon.de, Netflix, Google Play DE), search box, tile titles without doubled country. Withdrawals: From / To + Export CSV. Export handler run against a real MongoDB with boundary dates (both included, outside excluded, formula cell escaped, bad / too long range 400).
- **Checks:** backend 777 / 773 / 4 known fails; frontend 163 / 158 / 5 known fails; `npx vite build` ok; phase63/64/65 payout tests 22/22. NOT yet checked in the browser (export button, Visa under gift cards, admin brand list).
- **Staging deploy (user, PuTTY):**
```
cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend
```
Then set Visa fee 0 in the admin settings, check the export with a range that has a test payout.
- **Harun message:** German draft to be written after the staging check (plan file). Open for the user: whether Harun's export columns differ from the suggested list; a bigger brand text box if he still wants it.

## UPDATE 2026-12-22 (night): staging deployed (user), points to check, open items
- **Staging:** the user ran the deploy after `663d409` (screenshots of the admin pages on staging show the export button and the brand chips, so the code is there). Check every point below on https://taskmint.itskode.com (Ctrl+F5).
- **Export (Admin > Withdrawals):** From and To = the first and last day (both included). Dates are UTC: a payout at 00:30 German time on 1 Dec is listed under 30 Nov. Export includes ALL statuses in that range; the status buttons (All / Pending / Completed / Rejected) do not affect it. Max 366 days; more than 20000 rows -> error (narrow the range).
- **Visa fee:** still 5 on staging (screenshot). ACTION: Admin > Settings > Tremendous Payouts > Fee Visa = 0, save. Virtual Visa tiles are under Gift cards (not seen on a screenshot yet).
- **Old feed / admin entries** still show the old label, e.g. "Gift Card (adidas DE DE)". Only new payouts get the new label. Old rows are not rewritten (ask the user before any data change).
- **Harun's check list (German message sent by the user):** Settings brand list, Litecoin fields, no old Payout Methods card; Withdraw page: search box, Virtual Visa under Gift cards, no "DE DE" in tiles; Export CSV with a range; cookie list (sent separately, text from the "Cookies" section of this file).
- **Still open:** Harun may want a big text box for brands (we have chips + Add); CSV columns to be confirmed by Harun; cookie list text to be written for the admin Cookies section; go-live steps (production Tremendous key only on the live server, funding, merge to main only on the user's go-ahead).

## UPDATE 2026-12-23: answers to Harun's 12-22 18:36 message and three small fixes (commit see `git log`, merge-main-test, backend only, NOT on staging, NOT on main)
- **Harun's 18:36 message:** Litecoin "still the same"; Visa still shows a fee; wants a very big gift-card brand field (many brands, everything visible); CSV export looked chaotic in OpenOffice (screenshot). Also 18:44 (will adidas show in every country where it exists? e.g. a Swiss IP), a sandbox approve error screenshot, 19:00 logo job (zip `TaskMint_Header_Logo_Sharp.zip`, he offers a fixed fee for the extra work and the logo; NOT done, zip not on this PC, money is the user's decision), LTC address request (only the user answers), 19:08 export wants EUR amounts and the blockchain tx id, nowpayments.io opinion (new scope), 20:22 two-tab race question.
- **Checked in the code:** Litecoin user flow unchanged (min and fee still from `withdrawalMethods[litecoin]`, only the admin fields moved into the Tremendous card). Visa: code default 0 but the saved admin value 5 wins (tiles show the saved percent); the model default was still 5. Brand list: chips grow downward, all visible; the cap was 50. Brand match: product name contains the typed text AND the user's country is in the product's country list. CSV: the old file was comma separated; his import split at SPACES (screenshot cell B1 `(UTC),Auszahlungs-ID,Tremendous`), and old Litecoin / book rows had line breaks inside the "Empfänger" cell.
- **Built (user approved the three):** CSV now `;` separated, decimal comma for the two money columns, line breaks inside a cell replaced by a space (BOM, CRLF, formula escape stay); `Settings.js` Visa default 0 (saved values untouched); brand cap raised to 500 (each name max 80 chars). Test `phase65-payout-export` updated. Backend 778 / 774 / 4 known fails (admin form USD fields; frontend direct-offer start; offerwall reward provider name; reward calculation untouched).
- **ACTION (user, staging admin):** Fee Visa still saved as 5: Admin > Settings > Tremendous Payouts > Fee Visa = 0, save. Staging deploy (backend only): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend`.
- **Not built (waiting for the user):** EUR column and blockchain tx id column in the export (plan: EUR exact when the payout currency is EUR, otherwise with an EUR rate saved at payout time; tx id from the admin approve note), logo swap (needs the zip and the price), nowpayments.io view, cookie text for Harun.
- **Answers for Harun (German draft given to the user in chat, not sent):** Litecoin unchanged, Visa fee 0 in admin, brands list shows all (cap now 500), CSV: import with UTF-8 and separator Komma only (or the new file opens directly with `;`), adidas shows only where Tremendous lists the country, sandbox error = random e-mail (use a Tremendous team e-mail on staging), 2-tab race is covered by the database transaction (test 10 parallel = 2 paid, 8 refused).

## UPDATE 2026-12-23 (logo): Harun's header logo job (merge-main-test, frontend only, NOT on staging, NOT on main)
- **Harun's ask (19:00):** use the designer's zip `TaskMint_Header_Logo_Sharp.zip` (in GPT-main, untracked, never commit): replace `/coins/logo final.svg`, optionally make the logo bigger with `h-[24px] sm:h-9 max-w-[130px] sm:max-w-[200px] object-contain`. He offers a fixed fee for this and the other extra work (money: the user decides, nothing agreed here). He also asked for an LTC address: only the user answers that.
- **Found in the code:** the site header does NOT use that file; it draws the logo as inline SVG from `components/brand/logoPaths.js` (161x29, whole pixels; this was already done earlier to stop the blur). The file `logo final.svg` is only used by `OfferwallHeader.jsx` and `AdminLayout.jsx`. The designer's new SVG has IDENTICAL path data (icon and wordmark) to the old one; the only real difference is the wordmark colour `#383F47` -> `#262C33` (darker). "Bolder" in his note is not true in the paths.
- **Done:** file `public/coins/logo final.svg` replaced by the designer's file; both wordmark fills in `Header.jsx` (desktop header and the mobile menu logo) now `#262C33` in light mode (white in dark mode, unchanged). Footer logo still `#383F47` (Harun spoke of the header only; one line in `Footer.jsx` if he wants it the same).
- **NOT done on purpose:** the bigger size. His class is for an `<img>`; ours is a fixed inline SVG on whole pixels, and a bigger logo would push the header links (the header is tight on small desktops, we fixed an overlap before). Do it only if Harun asks again after seeing the darker logo; needs a header check at 1024-1440 in all 10 languages.
- Checks: frontend 163 / 158 / 5 known (the logo test fails because the landing page does not use the shared paths, same before this change), build ok.
- Staging deploy (frontend only): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`, then Ctrl+F5.

## FULL STATE 2026-12-23 (read this first on the office laptop; everything below the last "UPDATE 2026-12-22" sections is new)

### Commits since the 12-22 night staging deploy (all on `merge-main-test`, none on `main`)
- `ac984e4` backend: CSV export with `;` as separator, decimal comma in the two money columns, line breaks inside a cell replaced by a space (`services/payouts/export.js`, test `phase65-payout-export`); `Settings.js` Visa default fee 0 (saved admin value untouched); gift-card brand cap 50 -> 500, each name max 80 characters (`routes/admin.js`, `tremendousPayouts.brands`). Backend 778 tests / 774 pass / 4 known fails.
- `a83cd67` frontend: designer's logo (see the logo section above): `public/coins/logo final.svg` replaced, header wordmark `#262C33` in light mode (two places in `Header.jsx`). Frontend 163 / 158 / 5 known fails, build ok.
- Earlier today (already in HANDOFF): `663d409`, `9b935ae`, `cca268c`, `44eb454`, `89059fe`, `19c1243`.
- The user said "message 1 is fully done", i.e. they consider the CSV / Visa / brands part handled for Harun. If staging does not show the new CSV (separator `;`), the backend deploy is missing: `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend` (and frontend for the logo: `cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`, then Ctrl+F5). Never `pm2 restart all`.

### Harun's questions of 12-22 and the answers (German message 1 as given to the user; the user marked it done)
- **Campaign in Tremendous?** No. Each payout is ordered through the API with the product id; funding source BALANCE. Amounts, currency, countries and logos come from Tremendous; fee, auto limit, daily cap and brand names are typed in the admin.
- **Brand and country:** the admin types a name; a product is offered when its name CONTAINS that text (case-insensitive, `optionsFor` in `services/payouts/catalog.js`) and the user's IP country is in the product's Tremendous country list. Amazon.de covers AT BE BG CH CY CZ DE LT LU LV, Amazon.fr CH FR LU, Amazon.it CH IT (checked in the sandbox list). A German adidas gift card shows to a Swiss IP only if CH is in that product's list.
- **Double payout (2 tabs, same millisecond):** coin deduction and withdrawal record are one MongoDB transaction; test 10 parallel withdrawals of 2000 from 5000 -> 2 paid, 8 refused (409), balance 1000.
- **Failure:** Tremendous refusal -> payout state `failed`, the request stays pending for the admin with the reason; admin Reject refunds the coins once; an unknown result (timeout) is never paid nor refunded blindly.
- **Fraud:** automatic only up to 5 USD per request and 10 USD per 24 h (admin settings), only for clean fraud status, country by IP, VPN / proxy blocked on withdrawal by the existing `fraudCheck`. Not to be called fully fraud-proof.
- **Litecoin "unchanged":** correct. Min and fee still come from `withdrawalMethods[litecoin]` (`routes/wallet.js`), only the admin fields moved into the Tremendous card.
- **Visa shows a fee:** the saved admin value was 5 (wins over the code default 0). ACTION: Admin > Settings > Tremendous Payouts > Fee Visa = 0, save.
- **Brand list:** chips, grows downward, all visible, cap now 500.
- **CSV chaos:** the old comma file was fine; his import (OpenOffice/LibreOffice) split at SPACES (screenshot cell `(UTC),Auszahlungs-ID,Tremendous`), and old Litecoin / book rows had line breaks inside "Empfänger". New file: `;`, decimal comma, no line breaks. If it still looks wrong: Datei > Öffnen, Unicode (UTF-8), separator only Semikolon.
- **Approve error screenshot** ("Sandbox rewards delivered by email can only be sent to ... members of your organization"): sandbox only, he typed a random e-mail; use the e-mail of the Tremendous account on staging; not a limit of the live account.
- **"adidas DE, DE" in the approve popup:** old stored label; new payouts get "adidas DE" (`brandLabel` in `withdrawal.js`). Old rows are not rewritten (needs the user's OK for any data change).
- Closing line of message 1: "Zu Export in Euro, Blockchain-Transaktions-ID, Logo, nowpayments und Litecoin-Adresse melde ich separat." So Harun waits for those.

### Cookie list for Harun's privacy policy (message 2, German; NOT confirmed sent): contents
Necessary: `__tm_did` (server cookie, 12 months, HttpOnly, SameSite=Lax, device id; also localStorage), `taskmint_cookie_consent` (cookie + localStorage, 1 year), `twoFactorToken` (localStorage), Firebase's own auth storage. Functional: `taskmint_theme`, `i18nextLng`, `chatOpen`, `chatLang` (cookies, 1 year; chatLang also localStorage), `hasUnreadChat`, `tm-spin-sound` (localStorage). Referral: `ref` (cookie, 30 days), `pending_ref` (sessionStorage). Third party: Google Fonts (fonts.googleapis.com request); the offerwall iframes (CPX, ArcScale, TheoremReach) may set their own cookies: NOT checked. Tremendous and the payout code set nothing in the browser; pack opening has no own cookie. The public list lives in the admin "Cookies" section (`CookieItem`), where Harun writes the text.

### Open items and who decides
1. **Export in EUR** (tax office in Germany) and **blockchain transaction id column**: NOT built, waiting for the user. Plan: column "Betrag EUR" exact when the payout currency is EUR, otherwise converted with an EUR rate saved at payout time (new field `metadata.tremendous.eurRate` from `catalog.rates.EUR` in `withdrawal.js`; older rows blank / "geschätzt"); tx id column from the admin approve note (`metadata.note`, the box "Optional Note / Transaction Reference (e.g. TxHash)"). Harun was also asked which export columns he needs besides the current 23.
2. **Logo:** done as far as the code allows (darker wordmark; geometry identical to before). Not done: bigger size (see logo section). Harun's money offer (a fixed fee for the logo and other extra work, instead of the first agreed price): the USER decides; nothing was agreed in code or chat by Claude.
3. **LTC address:** Harun asks for it to send money in advance (his crypto provider will take time). Only the user answers; Claude does not handle payment details.
4. **nowpayments.io** (his opinion question about crypto payouts, with API and tx ids): not looked at; integration would be NEW scope (Litecoin stays manual for now); the user decides first.
5. **Visa fee 0 in staging admin** (user action), **old feed entries** with "DE DE" stay unless the user allows a data change.
6. **Scope:** the user told Harun they do the whole payout area (page + admin); the "design is not my scope" decision of 12-22 is superseded.
7. **Before go-live (unchanged):** production Tremendous key only on the live server (IP-restricted), `TREMENDOUS_ALLOW_LIVE=true` only there, account funded, stronger password + 2FA on Harun's Tremendous account, confirm the exact fee percent, one real sandbox gift-card order to confirm the order flow, merge to `main` only on the user's explicit go-ahead (backend + frontend together; every push to `main` auto-deploys live). Status webhooks not built. Still open on live taskmint.me: chat security holes and the double-refund bug (fixed only on the working branch).
8. Other open items: first Cash Spin start delay, live-feed picture check, gzip/cache nginx, landing animation by the other developer, phone pack size (Open button partly under the bottom menu at 390x844: Harun's decision; he said the size on phones is fine), real-phone check of the pack page without auto scroll.

### Files that must stay untracked (never commit)
`TaskMint_CashSpin.zip`, `TaskMint_PackOpening_Step2.zip`, `TaskMint_SmallerPack_Fix_v9.2.zip`, `TaskMint_Header_Logo_Sharp.zip`, `Aufzeichnung 2026-12-15 152240.mp4` (all in GPT-main). Local git shows a deleted `taskmint-offerwall-race-fix.patch` that Claude did not delete: ask the user.

### Working rules (unchanged)
Reply to the user in Roman Urdu (questions in simple English); German only inside the copy-paste draft for Harun: informal "du", short, no opening greeting, first line `Written for: Harun (German, informal "du").`; never say something is on the test site before the user deployed; never accept new work, prices or payments for Harun in a draft without asking the user. Commit and push tested work to `merge-main-test` without being asked; never push to `main` without an explicit go-ahead and ask right before; the user runs server deploys. Do not touch reward calculation, holds, reversal / idempotency, click identity, manual-offer logic unless that is the task. No prices, passwords, keys, other people's e-mails or user IDs in HANDOFF. Run backend tests in 3 parallel parts and report exact totals with the named known failures.

## UPDATE 2026-12-23 (night): Harun on the export: the "perfect export for the Finanzamt" job (NOT built, to be built at the office; nothing changed in code tonight)
**What Harun wrote tonight (summary of his messages; he says the export is "essential", he needs to prove every payout to the German tax office):**
- The export is "klarer" now, but: the "Auszahlungs-ID" and the Tremendous field look empty; the column "Land" has "via" in every row; "Methode" sometimes shows an e-mail address instead of gift card / PayPal / crypto; for a book order the title is spread one word per line under random columns; many categories (columns) are written in several columns or empty. He asks to rework it.
- Must NOT be in the export: open requests, rejected, failed, cancelled payouts. Only successful payouts.
- A summary at the end: total paid out and fees collected (for crypto there may be a fee he takes from users).
- Books are a payout in kind ("Sachauszahlung").
- Everything in EUR (he lives in Germany, no USD).
- He offers 200 USD for a perfect export. The USER handles money; Claude agreed to nothing about payment.
- He keeps asking for the LTC address because his wallet gives a new address after every transaction: only the user answers that.
- **His specification, taken from ChatGPT (pasted by him, German):**
  - Every payout row: Auszahlungsdatum (day of the ACTUAL payout), Auszahlungs-ID (unique internal transaction number), Nutzer (e-mail or unique user id), Auszahlungsmethode (gift card, bank, PayPal, crypto or book), Empfänger (e-mail, wallet address, or for books the shipping recipient), Betrag / Wert (paid amount or the value of the in-kind reward), Währung ("EUR, USD, LTC etc.", but his closing line says: currency always EUR, uniform). Missing data stays empty (e.g. crypto that is not offered yet).
  - Per method: gift cards = provider (e.g. Amazon); bank = recipient / stored bank details; PayPal = PayPal e-mail; crypto = coin and wallet address; books = book title and recipient (the title as description is enough; the purchase is proven separately by the Amazon invoice and the shipping by the DHL receipt).
  - Crypto: later also the transaction id (TXID) once the payment provider gives it.
  - Only successfully executed payouts (pending, rejected, failed, cancelled: No).
  - Summary at the end, only: number of successful payouts, total of the money payouts, total of the book rewards SEPARATELY (never added to the money total).
  - Leave out: IP address, browser / device data, home address for digital payouts, user names (if user id + recipient allow the assignment), requests that were never executed, internal technical API data.
- **Not in his spec but asked earlier:** fees collected (he asked for "einkassierte Gebühren"). Clarify with him whether the fee total should be in the summary (his ChatGPT list has none).

**What the user sent Harun tonight (the user pasted my draft as it was, confirmed "I sent my last message to Harun"):** "Ich schaue mir den Export genau an und versuche ihn so zu bauen, wie du ihn brauchst: nur erfolgreiche Auszahlungen, saubere Spalten, Bücher als Sachauszahlung, alles in Euro, unten eine Zusammenfassung mit Auszahlungen und Gebühren." Explained: Auszahlungs-ID = our internal id; Tremendous Order-ID only for payouts that really went through the Tremendous API (old test / manual rows have none); the "via" and the e-mail under Methode are not seen in our export, probably from opening it with "Leerzeichen" as separator (untick, only Semikolon). Asked him two things, NOT answered yet: which EUR rate his tax office / Steuerberater accepts (example: ECB reference rate of the payout day) and whether the date should be the request day or the payout day (Claude proposed the payout day; his spec now says the actual payout day, so that part is settled). No price or payment was agreed.

**What the code does today (checked 12-23, read only) and what has to change:**
- `services/payouts/export.js` (`rowOf`, `toCsv`, `HEADER`, 23 columns): date = `createdAt` (request day), ALL statuses are exported, amounts in USD plus the payout currency, "Produkt" = `metadata.tremendous.productName || tx.description`, "Empfänger" = `payoutDestination`. The route is `GET /api/admin/withdrawals/export` in `routes/admin.js` (~line 1044), query by `createdAt` and `transactionType: 'withdrawal'`, no status filter, `.populate('userId','email')`.
- Withdrawal records come from 4 places: old manual flow `routes/wallet.js` (~line 488: method litecoin / paypal / giftcard, `description` = "Withdrawal via <label> — <destination>", `payoutDestination`, metadata `feePercent`, `coinsPerUSD`, `exchangeRateSnapshot` (LTC price in USD), `brand` for gift cards); Tremendous flow `services/payouts/withdrawal.js` (metadata.tremendous: productId, productName, country, currency, value, usd, auto; metadata.payout: orderId, externalId, state); book orders `routes/books.js` (~line 318: method `book`, description `Book Order: <title>`, `payoutDestination` = the title, fee 0, status pending, amount = book coin cost; the shipping recipient, address, e-mail are in `BookOrder` (`fullName`, `address`, `city`, `zipcode`, `email`, `transactionId`)); admin adjustments are another type.
- Status values: `pending, completed, failed, rejected, hold, reversed`. Export only `completed` (reversed after completion stays out). For Tremendous also check `metadata.payout.state === 'sent'`.
- The day of the actual payout: `metadata.approvedAt` (ISO string) is set by the admin approve (manual and Tremendous approve). AUTOMATIC Tremendous payouts (no admin click) have NO approvedAt: they need a completion timestamp. Plan: store `metadata.paidAt` when a payout completes (admin approve and automatic send) and use `approvedAt` then `updatedAt` as fallback for old rows.
- "Auszahlungs-ID" = the Mongo `_id` (filled always); "Tremendous Order-ID" = `metadata.payout.orderId` (empty for non-Tremendous rows). Old rows from before Tremendous (April-June test rows on staging) look empty in these columns: that is expected.
- **EUR is the hard part:** only Tremendous payouts in EUR have an exact EUR value (`metadata.tremendous.value`). Manual PayPal / gift card / Litecoin and books only have coins, `coinsPerUSD` and, for Litecoin, the USD price snapshot: no EUR rate was ever stored. Plan: from now on save the EUR rate used at the payout (`metadata.eurRate` + `eurRateSource` + `eurRateAt`; Tremendous forex or the ECB reference rate of the payout day, whichever Harun's tax advisor accepts) and the EUR value; for old rows use the ECB rate of the payout day or leave a marked estimate. NOT decided: ask Harun the rate question again if he does not answer. Claude gives no tax advice.
- **Books:** row type "Sachauszahlung", method "Buch", description = book title in ONE cell (no line breaks), recipient = `BookOrder.fullName` (shipping recipient only, no address), value = coins / `coinsPerUSD` converted to EUR (the "Wert der Sachprämie"); summed separately from the money payouts.
- **Crypto:** method "Krypto", coin LTC, recipient = wallet address (`payoutDestination`), amount in EUR, LTC amount if stored (`exchangeRateSnapshot`), TXID: today only free text in the approve note (`metadata.note`). Plan: a dedicated "Transaction ID" field in the admin approve dialog for Litecoin (saved as `metadata.txid`) and a column in the export (empty when missing).
- **Columns to build (clean, one value per cell, no line breaks):** Auszahlungsdatum (UTC date of the actual payout; consider also local time), Auszahlungs-ID, Nutzer (user id and/or e-mail; his spec allows either; no names), Methode (Gutschein / Bank / PayPal / Krypto / Buch), Anbieter / Produkt (e.g. Amazon.de, PayPal, Litecoin, book title), Empfänger, Betrag (payout currency) + Währung, Betrag EUR (always), Kurs und Kursquelle, Gebühr in EUR (if he wants it), Tremendous Order-ID, Blockchain-TxID, Freigegeben von / am. Leave out IP, device, address, internal API data.
- **Summary lines at the end (separate rows):** number of successful payouts, total money payouts in EUR, total book rewards in EUR (separate, never added), and (to confirm with Harun) total fees collected in EUR.
- Tests to write: only completed rows, books as in-kind and separate total, EUR value per method, no line breaks in cells, summary values, date range by the payout day (the filter must use the payout date, not the request date), CSV `;` + decimal comma stay. The CSV opens in a German spreadsheet with `;`; Harun's import may still have "Leerzeichen" ticked (that is why he saw "via" and e-mails in odd columns).

**Tomorrow at the office, in this order:** (1) read the answers Harun gave about the EUR rate (if none, propose ECB reference rate of the payout day and say it clearly in the export header), (2) build the export as above on `merge-main-test` (backend, tests in 3 parallel parts), (3) HANDOFF + push, (4) the user deploys backend, (5) German message for Harun (draft, no greeting, say nothing is on the test site before the deploy). Other open items for Harun from before: nowpayments.io opinion (not looked at; new scope), LTC address (user), logo money (user), cookie text (sent or not unknown), Visa fee 0 in staging admin (user).

## UPDATE 2026-12-23 (later): Harun answered the export questions
- **CSV opening:** Harun wrote that after removing the comma separator ("mit dem Komma weg machen") the table looked better. So the chaos came from his import settings, not from our file (the new export uses `;`).
- **EUR rule (Harun pasted ChatGPT's advice; not a tax advisor's answer, but he adopts it):** (1) if an actual EUR payout exists, use that amount; (2) a USD payout: ECB reference rate of the day of the payout when there is no actual EUR amount; (3) crypto: if possible the EUR equivalent documented by the payment provider at the time of payout. He also asked before for the payout day as date (already in his spec).
- **How to build it (decided here, to implement at the office):** EUR column per row with `Kurs` and `Kursquelle`: `Tremendous EUR` (exact, `metadata.tremendous.value` when `currency` is EUR), `EZB Referenzkurs <date>` for USD amounts (EUR = USD / ECB "USD per 1 EUR" of the payout day; for weekends / holidays use the last published rate and say so in the source text), `EZB (manuell)` for Litecoin and books until a crypto provider gives a documented EUR value (USD value from coins / `coinsPerUSD` or the LTC USD snapshot, converted with the ECB rate), later `Anbieter` when a provider (e.g. nowpayments.io, not looked at yet) delivers the EUR value. New payouts: save the used rate with the payout (`metadata.eurRate`, `eurRateSource`, `eurRateDate`) so the export never changes afterwards; old rows: look up the ECB rate of the payout day at export time (ECB publishes a daily history file; decide whether the server fetches it or a table is bundled in the repo) and mark them in the source column.
- **Reply drafted for Harun (user decides when to send):** the rule above, "im Export steht pro Zeile, welcher Kurs und welche Quelle benutzt wurde", summary as he described. No price or payment mentioned.

## TO DO AT THE OFFICE (written 2026-12-23, late night): start here tomorrow
Nothing from this section is built yet. The user wants to start it at the office. Order below; items marked "ask the user" must not be agreed with Harun before that.

### New facts from Harun's last messages (12-23)
- **Date in the export:** "der Tag, an dem ausgezahlt wurde" = the day of the real payout (confirmed by Harun).
- **EUR rule:** ChatGPT's advice he adopted (see the section above): real EUR amount if it exists; USD -> ECB reference rate of the payout day; crypto -> EUR value documented by the payment provider if possible.
- **CSV:** he said removing the comma separator in his import fixed the look. Our file uses `;`.
- **E-mail test:** Harun started a payout with his correct e-mail, it was approved, but no e-mail arrived. Cause found in the code: in the SANDBOX our order uses `delivery: 'LINK'` (`services/payouts/payoutService.js` ~line 101: `delivery || (tremendous.sandbox ? 'LINK' : undefined)`, client default is `EMAIL`). With LINK, Tremendous creates a link and sends NO e-mail. We set LINK in the sandbox earlier because the sandbox refused random e-mails; the sandbox only e-mails members of the Tremendous organization. Live (production) sends by EMAIL.
- **Branded e-mail:** he wants his own logo and text in the payout e-mail. In Tremendous that is a "campaign" (set up in the Tremendous account) and the order must carry its id (reward field `campaign_id`; confirm the field name in the Tremendous docs before building). Our orders send no campaign id today, so e-mails would use the default look. The earlier answer to Harun "no campaign needed" is true for ordering but NOT for branded e-mail: correct this with him. Sandbox and production are separate accounts, so the campaign must be created in both and the live id entered on go-live day.
- **LTC:** Harun says he sent LTC to the user's wallet ("sag bitte wenns angekommen ist"): only the user can check and answer. He keeps asking for the wallet address because his wallet changes it after every transaction. Claude does not handle payment details.
- **nowpayments.io (Harun's question "is it right for my crypto payouts?"):** a crypto payment service with an API. Harun would deposit crypto there; the site would call its payout API to send coins to a user's wallet address, and the provider returns a transaction id (TXID) for his export. Not looked at yet (no fees, KYC, supported coins, payout API or callbacks checked). It is NEW scope (Litecoin is manual today). Offer to the user: read their site and docs and give Harun a short honest opinion (fees, payout API, TXID, coins), no integration. Risks to mention: deposited funds sit with the provider, an API key leak could pay out money (limits, IP restriction, 2FA), callbacks need verification, double-payout protection.

### Work list (in this order)
1. **Export for the Finanzamt (the big job; spec in the section "Harun on the export", EUR rule above):** only `completed` payouts (Tremendous: also `payout.state` sent); date = payout day (store `metadata.paidAt` on admin approve and on automatic Tremendous completion; fallback `approvedAt`, then `updatedAt` for old rows; filter by the payout day); clean columns, one value per cell (Auszahlungsdatum, Auszahlungs-ID, Nutzer, Methode, Anbieter/Produkt, Empfänger, Betrag, Währung, Betrag EUR, Kurs, Kursquelle, Gebühr EUR, Tremendous Order-ID, Blockchain-TxID, Freigegeben von/am); books as "Sachauszahlung" with the title, recipient = `BookOrder.fullName`, value in EUR, summed SEPARATELY; summary rows at the end (count, money total in EUR, book total in EUR, fees collected in EUR if Harun wants it: ask him); no IP, device data, address, user names, internal API data. Save the EUR rate with new payouts (`metadata.eurRate`, `eurRateSource`, `eurRateDate`); old rows: ECB rate of the payout day, marked in the source column (decide: fetch the ECB daily history file or bundle a table in the repo). Admin approve dialog: a dedicated "Transaction ID" field for Litecoin (`metadata.txid`) and an export column. Tests in `backend/tests/phase65-payout-export.test.js`, backend run in 3 parallel parts (known 4 fails), push `merge-main-test`, HANDOFF, the user deploys the backend.
2. **Sandbox e-mail + campaign id (Tremendous scope, small):** (a) an env switch so the sandbox can deliver by EMAIL for team e-mails (e.g. `TREMENDOUS_SANDBOX_DELIVERY=EMAIL`), default stays LINK; (b) an optional "Campaign ID" field in Admin > Settings > Tremendous Payouts (`tremendousPayouts.campaignId`), sent as `campaign_id` in the order only when set; check the Tremendous docs for the exact field before building. Not live-tested without the user's sandbox campaign id.
3. **Ask the user:** whether to read nowpayments.io for Harun (opinion only).
4. **User actions pending:** set Visa fee to 0 in the staging admin; deploy the backend of `ac984e4` and the frontend of `a83cd67` if not done; check the LTC from Harun; decide the money question Harun raised (he offered 175 USD for the logo and extras, and 200 USD for a perfect export; nothing agreed by Claude); send Harun the German answer about the e-mail / campaign (draft given in the chat: auslieferung per Link in the test environment, no e-mail, live by e-mail, branded e-mail needs the campaign id, campaign per account).

### Messages to Harun that are still open (all German, informal "du", no greeting)
- The e-mail / campaign answer (item above).
- Cookie list text (message 2 earlier; not known if sent).
- nowpayments opinion, EUR / TXID export: "melde ich separat" was promised; the export rule is agreed (EZB, payout day).

---

## 2026-12-24 (office): export built in PHASES — Phase 1 done (commit 77bde96 on merge-main-test)

Rule agreed with the user: ONE phase at a time. After each phase: tests, HANDOFF, push, user deploys staging, check against Harun's spec, user says OK, only then the next phase.

Phase plan:
1. Export content/structure (DONE, waiting for the check).
2. `metadata.paidAt` everywhere (manual approve, Tremendous approve, automatic send) + Litecoin TXID field in the approve dialog and an export column.
3. All amounts in EUR (ECB reference rate of the payout day; real EUR where Tremendous paid in EUR; `metadata.eur` saved on new payouts).
4. Summary rows at the end (count, money total, books total separate; fees only if Harun says yes).
5. Sandbox e-mail switch (`TREMENDOUS_SANDBOX_DELIVERY`) + admin "Campaign ID" (confirm the field name in the Tremendous docs first).
6. Only if the user asks: opinion on nowpayments.io.

Phase 1 — what changed (`backend/services/payouts/export.js`, route `GET /api/admin/withdrawals/export` in `backend/routes/admin.js`, test `phase65-payout-export.test.js`, one comment in `AdminWithdrawals.jsx`):
- ONLY successful payouts: `status completed`; Tremendous also needs `payout.state sent`. Pending, rejected, failed, hold, reversed are gone.
- Date = day of the payout: `metadata.approvedAt`, else `updatedAt` (automatic Tremendous payouts have no approvedAt until Phase 2 adds paidAt). The range filter uses the same date. Days are Europe/Berlin days (winter/summer time handled with Intl), both days included, max 366 days, 20000 rows (422 above).
- Columns (one value per cell, no sentences, no line breaks): Auszahlungsdatum (Berlin), Auszahlungs-ID, Nutzer-ID, Nutzer-E-Mail, Art (Geldauszahlung / Sachauszahlung), Methode (Gutschein / Bank / PayPal / Krypto / Buch; Virtual Visa counts as Gutschein), Anbieter / Produkt, Empfänger, Betrag, Währung, Coins, Gebühr (Coins), Tremendous Order-ID, Freigegeben von.
- Empfänger: e-mail (PayPal, gift card, bank, Visa), wallet address (Litecoin), for books only `BookOrder.fullName` (no address).
- Betrag/Währung: Tremendous = exact value + currency it was paid in; manual and books = coins / coinsPerUSD in USD (no EUR yet, Phase 3). Books never get a made-up value when no rate exists (cell stays empty).
- Kept: `;`, decimal comma, BOM, CRLF, formula escape, newline-to-space. Removed: IP/device/address columns (none were there), status columns (all rows are completed now).
- Download file name is now `payouts_<from>_<to>.csv` on the server; the browser still saves it as `withdrawals_<from>_<to>.csv` (set in the frontend, unchanged).
- Defaults used until Harun answers the 5 questions sent 12-23 night: fees not in summary, user = e-mail + id (both columns), time zone Berlin, book value = coins / rate. The 5 questions: (1) fees in the summary? (2) user as e-mail / id / both? (3) German time or UTC? (4) value of a book? (5) sandbox campaign id?
- Tests: backend 781 tests, 777 pass, 4 known failures (admin form USD fields, reward calc untouched check, offerwall provider name, frontend direct-offer start). Not changed by this work.

Phase 1 check (user, on staging after backend deploy): export a range with a few payouts; every column vs Harun's list; pending/rejected/failed rows are gone; a book row (Sachauszahlung, name only) and a Litecoin row (wallet address) look right; opens in LibreOffice split only at `;`.
Backend deploy: `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend` (frontend comment only, no rebuild needed).

---

## 2026-12-24: export Phase 2 done (commit on merge-main-test, see git log "export: phase 2")

What the system now SAVES (old rows unchanged, they keep the fallback date approvedAt -> updatedAt):
- `metadata.paidAt` (ISO string) is set once whenever a withdrawal completes: in `savePayout(..., 'completed')` in `payoutService.js` (automatic Tremendous payout, Tremendous approve, refresh of an order that waited), in the manual approve in `routes/admin.js` (same moment as approvedAt), and for books when the admin marks the order "delivered" (`routes/books.js`, set only if empty, a second click does not move it). A book therefore shows in the export on its delivery day.
- Litecoin approve needs a TXID (20-128 letters/digits, checked on the server BEFORE the withdrawal is claimed; 400 otherwise). Saved as `metadata.txid`. Approve dialog (`AdminWithdrawals.jsx`) shows a required "Transaction ID (TXID)" field for Litecoin only; the button stays disabled until it looks valid.
- Export: date order paidAt -> approvedAt -> updatedAt; the range query uses the same three steps; new column "Blockchain-TxID" after "Tremendous Order-ID" (Litecoin only), 15 columns now.
- Tests: backend 786 tests, 782 pass, the same 4 known failures; frontend 163 / 158 pass / the same 5 known; build ok.

Check on staging (deploy backend AND frontend):
`cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`
1. Approve a Litecoin withdrawal: TXID field shows, button disabled until a TXID is typed; export then shows the TXID and the real Berlin time.
2. Approve a PayPal withdrawal and run an automatic Tremendous payout: real time in the export.
3. Mark one book order delivered: it appears as Sachauszahlung on that day.
Next: Phase 3 (EUR) only after the user's OK.

---

## 2026-12-24: export Phase 3 done (EUR per row) — commit "export: phase 3" on merge-main-test

Decision: EUR is computed at EXPORT time, not saved in the payout. ECB rates of past days never change, so a row always gives the same EUR; the payout / approve code is untouched and an ECB outage can never block a payout.
- New `backend/services/payouts/eurRate.js`: reads the ECB XML files `eurofxref-hist-90d.xml` (~70 KB, used first) and `eurofxref-hist.xml` (8 MB, only for a payout day older than the 90 day file). FIX 12-24 after the first staging export: the CSV history file ended in 2010, so the USD row said "Kein EZB-Kurs" (units per 1 EUR, N/A skipped), one shared download, memory cache 6 h (a day newer than the cache loads the file again, at most every 30 min), timeout 15 s. Day without a rate (weekend / holiday) uses the last published day BEFORE it, max 10 days back.
- Export: 4 new columns after Währung: `Betrag EUR`, `Kurs (Währung je EUR)`, `Kursdatum`, `Kursquelle` (19 columns now). Payout day = Berlin day of the payout date. EUR as paid by Tremendous: value unchanged, source `Tremendous (EUR)`. Other currency (USD, also GBP etc.): value / ECB rate, rounded to cents half up, source `EZB Referenzkurs`; rows whose value is coins / coinsPerUSD (manual PayPal, Litecoin, books) add ` (Coin-Wert)`. No ECB rate for a currency: cells empty and `Kein EZB-Kurs für XXX`. No amount: empty.
- ECB unreachable: export answers 502 with a clear message, never a file with guessed EUR. The rate source is only created when a row needs one.
- Open for Harun: value of a book (default: coins / coinsPerUSD as USD, then ECB).
- Tests: backend 793 tests, 789 pass, the same 4 known failures. Frontend untouched.

Check on staging (backend deploy only): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend`. Export a range with an EUR gift card, a PayPal, the Litecoin test row; for each take the payout day's rate from the ECB site (reference rates page), USD / rate must equal `Betrag EUR` to the cent; weekend payouts show the Friday as Kursdatum.
Next: Phase 4 (summary rows) only after the user's OK.

---

## 2026-12-24: export Phase 4 done (summary at the end) — commit "export: phase 4" on merge-main-test

Phase 3 was checked on staging first (Litecoin 2,85 USD -> 2,67 EUR at the ECB rate 1,0678 of 12-23, matched by hand).
- After the data rows: one empty line, then the block (label in column 1, value in column 2, rest empty, 19 cells per line like a data row): `Zusammenfassung`, `Zeitraum (Berlin)`, `Anzahl Auszahlungen gesamt`, `Anzahl Geldauszahlungen`, `Summe Geldauszahlungen (EUR)`, `Anzahl Sachauszahlungen (Bücher)`, `Wert Sachauszahlungen (Bücher, EUR; nicht in der Geldsumme)`, and only when > 0 `Zeilen ohne EUR-Betrag (in keiner Summe enthalten)`.
- Books (method book) are never inside the money total. Totals are whole cents (no float drift) and use the SAME per-row EUR as the row cells (`eurCentsOf` in `export.js`). A row without EUR (no ECB rate) is in no total and is counted in the warning line.
- Fees are NOT in the summary: Harun has not said yes (default no). If he does: one more line, sum of `fee` coins / coinsPerUSD -> EUR.
- Tests: backend 804 tests, 800 pass, the same 4 known failures. Frontend untouched.

Check on staging (backend deploy only: `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend`): export a range with money rows and one delivered book; add the `Betrag EUR` of the money rows by hand = `Summe Geldauszahlungen (EUR)`; the book value is only on its own line; counts = number of rows.
Next: Phase 5 (sandbox e-mail + Campaign ID) only after the user's OK.

---

## 2026-12-24: Phase 5 done (branded payout e-mail: campaign id + sandbox e-mail switch) — commit "phase 5" on merge-main-test

Phase 4 was checked on staging first (4 rows, total 1879,18 matched by hand).
Why Harun's sandbox test sent no e-mail: (1) in the sandbox our code sends `delivery: LINK`, and a LINK reward sends NO e-mail by definition; (2) the order named no campaign, and the logo / colours / message text of the e-mail live in a Tremendous campaign.
Confirmed in the Tremendous docs (create-order reference, read 12-24): field `reward.campaign_id` (string, `[A-Z0-9]{4,20}`); it may be sent together with `products`: our product overrides the campaign's products but NOT its message / look and feel; delivery `EMAIL` / `LINK` / `PHONE`, only EMAIL and PHONE are delivered by Tremendous. Sandbox and production campaigns are separate (separate accounts).
What changed:
- `tremendousClient.createOrder({ campaignId })`: adds `reward.campaign_id` only when the id is valid (`normalizeCampaignId`, upper-cased); otherwise the request is byte-identical to before. Product, amount, fees, caps, matching untouched.
- `sendPayout`: sandbox delivery stays LINK unless env `TREMENDOUS_SANDBOX_DELIVERY=EMAIL` (staging backend `.env` only); production unchanged (EMAIL). An explicit `delivery` still wins.
- Setting `Settings.tremendousPayouts.campaignId` (default empty). Admin -> Settings -> Tremendous Payouts card: new field "Tremendous campaign ID (branded payout e-mail, optional)". Empty clears; a text that is not a campaign id keeps the old value. Used by the automatic send (`withdrawal.js`) and by admin approve (`admin.js`).
- Tests: backend 807 tests, 803 pass, the same 4 known failures; frontend 163 / 158 / the same 5 known; build ok.

To do by the user / Harun (not code):
1. In the Tremendous SANDBOX account make a campaign with Harun's logo and text (Dashboard -> Campaigns) and note its id (4-20 letters/digits).
2. On staging: add `TREMENDOUS_SANDBOX_DELIVERY=EMAIL` to the staging backend `.env`, then deploy (command below), restart `taskmint-staging-backend`.
3. Admin -> Settings -> Tremendous card: put the campaign id, Save.
4. Make a gift card withdrawal whose recipient e-mail belongs to the Tremendous TEAM (the sandbox mails nobody else), approve it: the e-mail must arrive with Harun's logo and text; the order shows under his campaign in the Tremendous dashboard. Emptying the id: the next order works as before. Env var unset: LINK again (no e-mail).
5. Live later: only the PRODUCTION campaign id goes into the live admin setting (the env var does nothing on production).
Deploy (backend + frontend): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`
Export job + e-mail job are now complete on the working branch; Phase 6 (nowpayments opinion) only if the user asks.

---

## 2026-12-24 (night): Phase 6 = nowpayments.io opinion (research only, NO code, NOTHING agreed with Harun)

What I read (12-24): their mass-payout product page and their official API collection (Auth, Create payout, Verify payout, Get payout status, fee estimate). Not tested with an account (none exists), so everything below is from their own documentation.
How a payout works there: the site logs in (JWT, 5 minutes) -> `POST` create payout (address, currency e.g. `ltc`, amount, optional `unique_external_id`, optional IPN callback) -> `POST` verify payout with a 2FA code -> status `creating / waiting / processing / sending / finished / failed / rejected`; the status object has a `hash` field (= the TXID), `fee`, `error`. Only `finished` and `rejected` are final; a `failed` payout may still go through later (so, like Tremendous, never create a second one for the same case).
Good for Harun: Litecoin is supported; TXID comes back by API (would fill `metadata.txid` automatically); idempotency key (`unique_external_id`); callbacks; address validation and minimum / fee-estimate endpoints; the money is a balance Harun tops up.
Hard facts that block "fully automatic" (all from their docs):
1. Payouts only work from a whitelisted server IP AND to whitelisted wallet addresses ("a security measure enabled for each partner account by default"). Users have a different address every time, so either each address is whitelisted by hand (= manual again) or the whitelist is switched off (ask their support if that is possible and what it costs in security).
2. Every payout must be verified with a 2FA code within an hour, otherwise it is rejected. Automatic verification means storing the 2FA secret on our server, which removes the point of 2FA (whoever gets the server can empty the balance).
3. The login is the dashboard e-mail + password (JWT, expires in 5 minutes): those credentials would have to sit in the server `.env`. There is no separate payout-only API key for creating payouts.
4. Custody: funds sit at the provider, Harun carries that risk. Their site says "0% service fees for payouts" in one place and "from 1%, down to 0.3%" in another, plus the dynamic network fee: get the fee in writing before deciding.
Work if he still wants it: new payout state machine like the Tremendous one (claim, send, verify, status polling / callback, never twice), settings, tests: several days, and it only makes sense after the three questions below are answered.
My recommendation: keep manual Litecoin payments for now. Phase 2 already makes them clean for the tax office (TXID required, saved, exported). Automation only if NOWPayments answers yes to: (a) can the address whitelist be disabled or managed by API for user addresses? (b) is there a payout flow without a human 2FA code (and how is it secured)? (c) what is the written fee for LTC payouts?
Message for Harun (German, NOT sent): the opinion is in the user's chat reply (draft). It promises nothing; the user decides whether to build it and what to say about price.

---

## TO DO AT THE OFFICE (written 2026-12-24, night): start here tomorrow ("read handoff" -> this section)

### Where we are
Export job for the Finanzamt, Phases 1 to 4: DONE, tested on staging by the user (Phase 1 export columns, Phase 2 paidAt + Litecoin TXID dialog, Phase 3 EUR via ECB, Phase 4 summary: total 1879,18 matched by hand). Latest code on `merge-main-test`: Phase 5 = commit 03cbd62 (backend + frontend). HANDOFF commits on `delivery-postback-clean`.
Phase 5 (branded payout e-mail: campaign id field + `TREMENDOUS_SANDBOX_DELIVERY` switch): code DONE and pushed, NOT tested yet. Phase 6 (nowpayments opinion): research DONE, nothing to deploy.

### What Harun asked for, in short (so nobody has to scroll up)
- Export for the Finanzamt: only successful payouts, date = day it was paid out, everything in EUR (real EUR if Tremendous paid in EUR, else ECB rate of the payout day), per row: date, payout id, user, method (Gutschein / Bank / PayPal / Krypto / Buch), provider, recipient (e-mail, wallet address, books: recipient name), amount, currency; crypto TXID; books are a payout in kind, summed apart; summary at the end; no IP, device, home address. CSV with `;` and decimal comma, no line breaks inside cells.
- Payout e-mail with his logo and text (needs a Tremendous campaign) and the reason his sandbox test sent no e-mail.
- Header logo (done earlier), gift card brand cap, Visa fee default 0, pack / spin points (see older sections).
- nowpayments.io: his idea for crypto payouts; opinion is in the section above (not agreed, not built).
- Money for extras and where he sends Litecoin: the USER handles that with Harun; Claude agreed to nothing and no prices or addresses are written here.

### The 6 phases and their state
1. Export content/structure (Berlin days, completed only, 14 base columns): done, checked.
2. `metadata.paidAt` everywhere + Litecoin TXID required on approve + export column: done. Still to check at the office: one PayPal approve and one book marked "delivered" show the right date in the export.
3. EUR per row from the ECB XML files (`eurRate.js`): done, checked (Litecoin row 2,85 USD -> 2,67 EUR). Weekend payouts use the Friday rate: only unit-tested.
4. Summary block at the end: done, checked (the book line only fills when a book is delivered).
5. Campaign id + sandbox e-mail switch: code done, TEST AT THE OFFICE (steps below).
6. nowpayments opinion: done as text.

### Test Phase 5 at the office (staging, backend + frontend deploy first)
Deploy: `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`
1. Tremendous SANDBOX account -> Campaigns: make a campaign with Harun's logo and text, copy its id (4-20 letters/digits). (Harun may need to do this or give access: his logins are never stored here.)
2. Staging backend `.env`: add `TREMENDOUS_SANDBOX_DELIVERY=EMAIL`, restart `taskmint-staging-backend`.
3. Admin -> Settings -> Tremendous Payouts: put the campaign id in the new field, Save.
4. Make a gift card withdrawal whose recipient e-mail is a Tremendous TEAM member's (the sandbox mails nobody else); approve it. Expected: e-mail in that inbox with the logo and text; order shows under the campaign in the Tremendous dashboard.
5. Empty the field, make another: still works (default look). Remove the env var: back to LINK (no e-mail).
6. If the sandbox answers an error for the campaign id or for EMAIL, copy the exact message for Claude.

### Also at the office
- Test Phase 2 leftovers: PayPal approve + a book marked delivered, then export and look.
- Send Harun the nowpayments opinion (German draft in the chat of 12-24 night; the user decides what to add).
- Answers from Harun still open (asked 12-23 night): (1) fees in the summary? (2) user column: e-mail, id or both? (now both) (3) German time or UTC? (now Berlin) (4) value of a book? (now coins / rate, then ECB) (5) sandbox campaign id? Each answer is a small change (one line each) once he replies.
- Not mine, still pending: user sets Visa fee to 0 in the staging admin; live site go-live items (older sections); live site chat holes and double-refund fix exist only on the working branch.
- Rules unchanged: never push to `main` without asking right before; deploys are the user's; no prices, passwords, keys or other people's e-mails in this file; untracked zips / mp4 / downloaded CSV in the repo root are never committed.

---

## 2026-12-24: how today's work was done, nowpayments blockers in plain words, and the message for Harun (German, NOT sent)

### How the export job was done (method, so it can be repeated or explained)
One phase at a time. Each phase: read the code first (no guessing), plan in a file, build, tests in 3 parallel parts (known failures stay 4 backend / 5 frontend, none are ours), push `merge-main-test`, HANDOFF, the user deploys staging and exports a real file, we compare the file with Harun's list, only then the next phase.
- Phase 1: the export now picks only completed payouts (Tremendous also needs `payout.state sent`), the date is the payout day in Berlin time, one clean value per cell, books as "Sachauszahlung" with the recipient's name only (from `BookOrder.fullName`).
- Phase 2: found that automatic Tremendous payouts had no payout date at all, so `metadata.paidAt` is now saved in one place (`savePayout`), at manual approve, and for books when they are marked delivered; Litecoin approve needs a TXID (checked on the server before anything is claimed), saved as `metadata.txid`, exported.
- Phase 3: EUR per row from the ECB. First try used the ECB CSV history, which on staging and here ended in 2010, so the USD row was empty: found on the first staging export, fixed by reading the ECB XML files (90 day file first, the 8 MB full history only for older days). Converted at export time only, the payout code is untouched.
- Phase 4: summary block at the end (counts, money total in cents, books apart, rows without EUR counted and never summed).
- Phase 5: sandbox sent no e-mail because our code uses delivery `LINK` there; the branded look needs a Tremendous campaign. Built: campaign id setting + `TREMENDOUS_SANDBOX_DELIVERY=EMAIL` switch. To test at the office.
- Phase 6: nowpayments research (no code).
- Small extra: disabled admin buttons now look disabled (the TXID approve button).

### nowpayments: the things that stop a "fully automatic" payout (simple words)
1. Whitelist: their payouts only go from one allowed server IP to wallet addresses that are allowed in advance. Every user has another wallet, so every address would have to be allowed by hand (then it is manual again) or the protection switched off.
2. 2FA code: every payout must be confirmed with a 2FA code within one hour or it is rejected. To do that automatically the 2FA secret would have to be on our server, which defeats the 2FA.
3. Login: payouts use the dashboard e-mail + password (a 5 minute token), no separate payout key. Those two would sit in the server `.env`.
4. Custody + fees: the money sits at their company; their page says "0% fees" in one place and "from 1%" in another, plus a changing network fee: needs the fee in writing.
Recommendation: keep Litecoin manual (it is clean for the tax office now); automate only if their support answers yes to: can the whitelist be off / managed by API, is there a payout without a human 2FA code, what is the written LTC fee.

### Message for Harun (German, informal "du", no greeting; NOT sent; the user decides what to add; no prices, nothing promised)
```
Der Export ist gebaut und auf der Testseite. Das macht er jetzt:
- nur erfolgreiche Auszahlungen (keine offenen, abgelehnten oder fehlgeschlagenen)
- Datum = der Tag, an dem wirklich ausgezahlt wurde (Berliner Zeit), Zeitraum frei wählbar
- pro Zeile: Datum, Auszahlungs-ID, Nutzer-ID und E-Mail, Art (Geld / Sachauszahlung), Methode (Gutschein / Bank / PayPal / Krypto / Buch), Anbieter, Empfänger (E-Mail, Wallet-Adresse, bei Büchern nur der Name), Betrag und Währung, Coins, Gebühr
- Beträge in EUR: der echte EUR-Betrag, wenn Tremendous in EUR ausgezahlt hat, sonst der EZB-Referenzkurs vom Auszahlungstag (am Wochenende der letzte Kurs davor). Kurs, Kursdatum und Quelle stehen in der Zeile
- Litecoin: die TXID muss beim Freigeben eingetragen werden und steht im Export
- Bücher sind eine Sachauszahlung, werden getrennt gezählt und nie in die Geldsumme gerechnet
- ganz unten eine Zusammenfassung: Anzahl, Summe Geld in EUR, Bücher extra
- Trennzeichen ; und Komma als Dezimalzeichen, keine Zeilenumbrüche in Zellen
Zur E-Mail im Sandbox-Test: Dort wird die Auszahlung als Link angelegt, und ein Link verschickt keine E-Mail, deshalb kam keine an. Dein Logo und dein Text kommen aus einer Kampagne in Tremendous. Ich habe im Admin ein Feld für die Kampagnen-ID eingebaut und teste das als Nächstes. Kannst du im Sandbox-Konto eine Kampagne mit deinem Logo und Text anlegen und mir die ID schicken?
Zu nowpayments: Litecoin wird unterstützt und die TXID kommt per API zurück, aber vollautomatisch geht es nicht einfach: Auszahlungen laufen nur von einer freigegebenen IP an vorher freigegebene Wallet-Adressen (jeder Nutzer hat eine andere), jede Auszahlung braucht einen 2FA-Code, der Login läuft mit E-Mail und Passwort des Dashboards, das Guthaben liegt bei ihnen, und die Gebühren sind auf ihrer Seite widersprüchlich angegeben. Ich würde Litecoin vorerst manuell lassen, der Export ist dafür jetzt sauber.
Vier Fragen: 1) Sollen die Gebühren in der Zusammenfassung stehen? 2) Beim Nutzer E-Mail, ID oder beides (aktuell beides)? 3) Berliner Zeit oder UTC (aktuell Berlin)? 4) Wie soll ein Buch bewertet werden (aktuell Coins durch Kurs, dann EZB-Kurs)?
```

---

## ROMAN URDU SUMMARY (user ke liye; har bar yehi section parho, German message ka matlab yahan hai)
Ye section user ke liye hai. Harun ke liye German message upar wale section mein hai, usay sirf user bhejega.

**1. Export kya ban gaya (Finanzamt wala):**
- Sirf wo payouts jo sach mein paid hue (pending, rejected ya failed nahi).
- Date = wo din jab paise nikle, Berlin time mein.
- Har row mein: date, payout ID, user ID aur email, method (Gutschein, Bank, PayPal, Krypto, Buch), provider, recipient, amount, currency, coins, fee.
- EUR: agar Tremendous ne EUR mein pay kiya to wahi, warna ECB ka rate us din ka (weekend par Friday ka rate).
- Litecoin ke liye TXID approve karte waqt lazmi hai, export mein aata hai.
- Books alag: "Sachauszahlung", kabhi paise ke total mein nahi jorte.
- Neeche summary: count, paisa total EUR mein, books alag.

**2. Harun ko email kyun nahi aayi:** sandbox mein hamara code payout "LINK" type se banata hai, aur link se email nahi jati. Harun ka logo aur text Tremendous ki "Campaign" mein hota hai. Hum ne admin mein Campaign ID ka field banaya hai aur ek switch (`TREMENDOUS_SANDBOX_DELIVERY=EMAIL`). Ye abhi test nahi hua. Test ke steps upar "Test Phase 5 at the office" mein hain.

**3. nowpayments (crypto automatic) kyun abhi nahi:**
- Payout sirf pehle se approved IP aur pehle se approved wallet address par jata hai. Har user ka wallet alag, to har address hath se approve karna padega.
- Har payout par 2FA code chahiye, jo automatic nahi ho sakta bina 2FA ko kamzor kiye.
- Login dashboard ki email aur password se hota hai, aur wo dono server ki .env mein rakhne parte.
- Paisa unke paas rehta hai, fees ki info unki website par mukhtalif hai.
- Meri salah: Litecoin abhi manual rakho (export ab saaf hai). Automatic tab soch sakte hain jab unka support likhit mein ye bataye: whitelist API se off ho sakti hai, bina human 2FA ke payout ho sakta hai, aur Litecoin ki fee likhit mein kya hai.

**4. Harun ko message kab bhejna hai:** abhi nahi. Pehle Phase 5 test hona chahiye aur Visa fee 0 hona chahiye. Phir aap German message dekh kar khud bhejein. Usme kuch add karna ho to aap bataen, main German mein likh dunga. Usme koi price ya wada nahi hai.

**5. Aap ke apne kaam (order se):**
- Staging deploy (command handoff mein hai).
- Admin mein Visa fee 0 karein.
- Phase 5 test (Tremendous sandbox campaign ID Harun se ya aap ke sandbox account se).
- Harun ke 4 sawalon ke jawab (Gebuhren summary mein? user mein email ya ID? Berlin ya UTC? Buch ki value kaise?). Har jawab ek chhoti tabdeeli hai.
- Ye sab ho jaye to bata dein, main agla step karunga.

## 24 Dec 2026 (evening) - status after the staging checks

- **Staging is at `2d87228`** (user checked `git log --oneline -1` on the server). Checked by the user on staging: Admin Settings (Visa fee 0, Gift card fee 0, campaign ID saved, brand chips), Withdraw page (Visa under Gift cards, search, no doubled country), export CSV (`withdrawals_2026-12-01_2026-12-31.csv`).
- **Export (2d7198d):** the "Gebühr (Coins)" column is filled only for Litecoin. PayPal, bank, gift card and Visa show no fee, because the user pays it through Tremendous. The summary has "Einbehaltene Gebühren Krypto (Coins)" and "(EUR)" (fee share of the payout's EUR value). Checked against the CSV: 150 coins of 2850 coins at EUR 2,67 = 0,14.
- **Logo (a7290b4, 2d87228):** `frontend/public/coins/logo final.svg` replaced by the designer's file (`TaskMint_Header_Logo_Sharp.zip`, in the GPT folder, not committed). `logo final dark.svg` added. Main header (desktop) is now an image (dark file in dark mode) with `h-[24px] sm:h-9 max-w-[130px] sm:max-w-[200px]`; mobile header unchanged; offerwall header class changed the same way. Harun confirmed it was meant for the main header (screenshot).
- **Automatic payout:** Harun tested with the TaskMint e-mail: a payout under $5 went through automatically and counted in the live counter. The earlier "left for the admin" was the Tremendous sandbox rule (e-mail delivery only to team members): the recipient e-mail was not a team member.
- **Brand list:** Harun said the chips are fine ("ja das ist gut so"). No big text box.
- **Still open:** book value (Sachprämie): option A coins and ECB rate (now), option B an admin purchase-price field per book (new work) - user to decide. Cookie list: final text not written; offerwall iframes not checked. Crypto provider (NOWPayments): docs could not be read (page needs JavaScript, official page 404 for the fetch tool); Harun was told the answer comes tonight; the user should paste the payout section or ask support (whitelist per key or wallet, 2FA per payout and bypass, LTC fee, required balance). Phase 5 step 5 (empty campaign ID default look) and the Harun reply for the logo / fees text.

## 24 Dec 2026 (night) - where we stopped, continue at home

**How to talk to the user:** casual, short Roman Urdu (no German for the user, no formal tone). German only inside a block "Written for: Harun (German, informal "du")", no greeting, copy-paste ready. The user sends the Discord messages himself; the replies below are drafts I wrote, check Discord to see which were sent. Never give a price or accept work for Harun without the user.

**Code state:** `merge-main-test` = `1cabd20` (pushed). Staging runs `2d87228` (user checked on the server). `1cabd20` is NOT deployed yet.
- `1cabd20`: book export: column "Sendungsnummer" (from `BookOrder.trackingNumber`, set in Admin > Books > Book Orders > edit order, field "Tracking Number"), summary lines "Bücher je Titel (Anzahl)" (one line per title; the total "Anzahl Sachauszahlungen (Bücher)" was already there). Tests: export 35/35, backend 800 pass / 4 known failures. Not checked on staging or in a browser.
- Done and checked by the user on staging today: export fees (only Litecoin has a fee, PayPal/bank/gift card/Visa none; summary has "Einbehaltene Gebühren Krypto"), Visa fee 0 and Visa under Gift cards, brand chips (Harun: "ja das ist gut so", no big text box), search, no doubled country, campaign ID saved, automatic payout under $5 with the team e-mail works and counts in the live counter, Edit Book saves (nginx `client_max_body_size 20m` set), Support Email page.
- Logo: `a7290b4` + `2d87228` (new `logo final.svg` and `logo final dark.svg` from `TaskMint_Header_Logo_Sharp.zip` in the GPT folder, not committed; main header is now an image; offerwall header class changed). Harun said it was meant for the main header. Waiting for his look (Ctrl+F5, light and dark mode).

**Harun's open points and what to do next:**
1. **User: deploy `1cabd20`** (usual staging command), make a book order with a tracking number, pull an export, check the new column and the per-title lines. Then tell Harun (draft: Sendungsnummer is the field "Tracking Number" in the book order).
2. **Cloudflare / gzip / cache (server work, not code):** user to run the read-only commands and paste the output: `pm2 describe taskmint-staging-backend | grep -i node_env`, `grep -n "^NODE_ENV" /var/www/taskmint-staging/backend/.env`, `sudo nginx -T 2>/dev/null | grep -n -i "server_name\|gzip\|expires\|cache-control"`. Then exact nginx changes, staging first, live only after Harun's yes. Cloudflare later; `api.taskmint.me` must not go behind it (CPX IP check and fraud IP check).
3. **Crypto provider (NOWPayments):** Harun was told the answer comes tonight. The docs could not be read (the official page redirects to a 404 for the fetch tool, the Postman page needs JavaScript). User: paste the "payouts / mass payouts" section or ask support: IP whitelist per key or per wallet, 2FA per payout and any bypass for API keys, LTC fee (deducted or on top), required balance, txid in the response. Earlier support answers (notes): whitelist per user wallet, 2FA code per payout, login with dashboard e-mail and password, custody and fees unclear; recommendation until proven otherwise: Litecoin stays manual.
4. **Book value in the export:** now coins / ECB rate (option A). Option B (an admin purchase price per book) is new work. User to decide; Harun was asked in a draft whether A is enough.
5. **Cookie list:** I offered to write an English draft for the user and to check the offerwall iframes in the code. Not done. Verified list is in this file (cookie section).
6. **Phase 5 step 5:** payout with an empty campaign ID (default look), not done. Harun does the branded Tremendous e-mail himself later.
7. **NEW request from Harun: monthly "Umfragen" leaderboard** (second category on the leaderboard page next to the normal one). Rules: only surveys count; prize pool = 10 % of the users' survey earnings (the 70 % user share counts as 100 %); a survey chargeback lowers the pool by 10 % of its amount at the day it arrives, also in the next month; the pool may go negative; while negative no prizes are shown; the negative stays in the next month, no reset. He asked what I want for it, realistic and well integrated into the platform (not only backend). What exists: `backend/routes/leaderboard.js` (daily/weekly/monthly/allTime, `rewardTiers`, winners, holds), the leaderboard page design; survey providers in code: CPX and TheoremReach (`services/offerwalls/cpx.js`, `theoremReach.js`). New: collect survey earnings per month, pool account with carry-over and chargeback lines, month-end payout, admin settings, tab on the page. Rough effort 2 to 3 days (estimate only). **Decision of the user: ask Harun the 4 questions first, price at the end.** Questions: how the pool is split over the ranks (percentages), which providers count as surveys, automatic payout at month end, is the pool visible on the page. The draft contains no price and no promise.
8. Still undecided or untested: Harun's questions about several accounts with one e-mail/wallet (fraud info) and how the live counter behaves were answered as "we check"; the counter part is now tested by Harun.

---

## 2026-12-25: Harun's survey leaderboard (monthly "Umfragen") — requirements clarified, NOT built, NOT agreed, no price given

Harun's answers of 12-25 (to the 4 questions the user asked him): admin only needs on/off + one pool percent (starts at 10 %); winners are dynamic (more participants, more winners), places 1-3 get larger fixed shares (he said 30-40 %), the rest share what is left; all survey providers (CPX, TheoremReach; Lootably only if its surveys can be told apart); chargeback lowers the pool by the same percent on the day it arrives (also in a later month) AND removes points from that user's board, never below 0; prizes in coins with the normal hold; month limit same as the current leaderboard (UTC); starts immediately; a negative pool is SHOWN as negative but nobody gets a negative prize (negative month pays nothing, the minus carries on).
Code facts found: the current leaderboard (`routes/leaderboard.js`) has daily / weekly / monthly / allTime with fixed ranks and coin rewards, reset + payout in `resetLeaderboard`, UTC windows; chargebacks are transactions of type `chargeback` (`utils/earningTypes.js`); the Lootably postback only says `offerType` singlestep / multistep, so it cannot tell a survey from an offer; CPX and TheoremReach are pure survey walls.
Effort estimate (the user's, for pricing; no price was said by Claude): about 35-45 hours.
Full working spec (rules, proposal, open points, build plan, tests) is the Claude doc "Survey leaderboard: what Harun wants and how to build it" (https://claude.ai/artifact/T48UBYUNecdvsg1VUxxaPp).
Still to confirm with Harun (each has a proposal in the doc): exact prize split of places 1-3 (35 / 20 / 10 % of the pool, places 4..N share 35 %), the stop for "dynamic" (last prize at least 100 coins, at most 50 places), Lootably, rounding.
Security: Harun also pasted a nowpayments login with a password in Discord. It is NOT stored here and must not be used; Claude advised against logging into his account and asked that he changes the password and uses 2FA.

## 25 Dec 2026 (night) - NOWPayments support answer, scope note, chargeback rule

- Harun relayed the NOWPayments support answer: wallet whitelisting and IP whitelisting CAN be disabled for his account. So a fully automatic crypto payout via API is possible. Still needed on the server (live `.env` only, never in chat or repo): dashboard login and the 2FA secret for automatic code generation.
- Harun says he paid 75 USD extra because some things were unclear before (scope: Tremendous + a crypto provider via API). The user checks the exact words and amounts on Discord. Nothing was agreed by Claude.
- Open for the crypto build: which 4 coins, whether the user picks the coin, a per-payout cap, support confirmation in writing, a test account (no password in chat).
- Survey leaderboard chargeback rule confirmed by Harun: it always applies the same way. A chargeback lowers the pool on the day it arrives, whatever month the survey was in, and removes points from that user (never below 0). No per-month special handling.

## 25 Dec 2026 (night) - Crypto payout via NOWPayments: plan and Phase 1 DONE

**Plan (the user approved it, step by step, phase by phase only):** the user picks one of max 4 coins (start Litecoin); the server sends the payout through the NOWPayments API when the admin approves (admin approval stays; automatic sending is NOT part of the 4 phases, only if the user says so). More than 4 coins = extra. Plan file: `C:\Users\farru\.claude\plans\read-the-handoff-doc-generic-glacier-of-3c9d1822-35d3-434b-a421-3e1b0249d6d7.md`.
- Phase 1: NOWPayments connection (DONE, below). Phase 2: coin list in Settings + admin card + coin picker + address check, request saved as pending. Phase 3: send on approve, state machine (sending/sent/failed/unknown like Tremendous), TXID from the provider, no double pay. Phase 4: export + admin display, real tiny test per coin, go-live list. Estimate for the rest: about 15-18 h, 3-4 working days with checks, not one day.
- Rule: after each phase stop, report exact test totals, wait for the user's OK.

**Phase 1 (commit ff12eb2 on `merge-main-test`, not wired in, nothing visible):**
- `backend/services/payouts/nowpaymentsClient.js`: `createNowPaymentsClient` with `validateAddress`, `getMinAmount`, `createPayout` (amount in USD via `fiat_amount`, `unique_external_id` = our transaction id), `verifyPayout` (2FA code made on the server, RFC 6238 `totp`), `getPayout`; `isConfigured(env)`; `describeStatus` (FINISHED = paid; REJECTED = refused, may resend; FAILED / unknown / in progress = NEVER create a second payout). JWT login cached 4 minutes, one re-login when a call gets 401, a refused login is final. Endpoints checked against the official collection (base `https://api.nowpayments.io/v1`: `/auth`, `/payout`, `/payout/:batch/verify`, `/payout/:payout_id`, `/payout/validate-address`, `/payout-withdrawal/min-amount/:coin`). The status call uses only the API key (as the collection lists it).
- Env names (values only in the live/staging server `.env`, never in chat, repo or here): `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`, `NOWPAYMENTS_2FA_SECRET`, optional `NOWPAYMENTS_BASE_URL`. Missing any value = crypto stays manual.
- Tests: `backend/tests/phase66-nowpayments-client.test.js` (12 tests: RFC 6238 vectors, config check, all status mappings, login reuse / re-login / refused login, create body and headers, timeout has no status, verify code, status and TXID, address check, minimum, "nothing uses the client yet"). Backend total 816 tests, 812 pass, 4 fail = the 4 known failures (admin form USD fields, reward calculation untouched check, offerwall provider-name, frontend direct-offer start). No real call to NOWPayments was made.
- Nothing to deploy for the users; deploying staging is harmless but not needed yet.
- Still needed from Harun before Phase 4 (real test): the coins (start Litecoin), live/staging server IP in NOWPayments "Whitelist IPs" (or support mail), wallet whitelist off, 2FA setup key (not only the QR code), funded balance, support confirmation in writing. No password in chat.

## 26 Dec 2026 - crypto payout: automatic below a limit (correction to the plan)
- Harun (Discord, 26 Dec): "why send on approval? It should be automatic, manual only above a certain amount." This matches the scope line "automatic below an admin-set amount, manual approval above, unique transaction id, plus a crypto provider" (HANDOFF, payouts scope) and how Tremendous already works (`autoLimitUSD`, daily cap per user, flagged users manual). The earlier plan line "admin approves every payout" was too narrow for crypto.
- Design: ONE send function. Phase 2 adds to the crypto admin card: automatic limit (USD) and daily automatic cap per user. Phase 3 sends at once when the request is under the limit, the user is clean and the daily cap is not reached; otherwise it stays `pending` and the same send function runs on admin approve. Same state machine (sending / sent / failed / unknown), never a blind second create.
- Risk to tell Harun: automatic means login and 2FA secret live on the server; keep only the needed balance in NOWPayments and start with a low limit.
- Phase 2 is still NOT started in code (the user told Harun it is in progress on 25-26 Dec); the user decides when it starts.

## 26 Dec 2026 - Crypto payout Phase 2 DONE (coins and the user's request; nothing is sent yet)

**Commit `ac07ce4` on `merge-main-test`.** The switch is OFF by default; with it off the old Litecoin tile and flow are unchanged.
- **Admin > Settings > "Crypto Payouts" card:** switch, one row per coin (tick, minimum $, fee %), a counter "x of 4 coins on", automatic limit and daily cap (stored only; used in Phase 3). Coins known: Litecoin, Bitcoin, Ethereum, USDT (TRC20), Dogecoin, TRON (no coin that needs a memo/tag). Default: only Litecoin ticked. **More than 4 ticked is refused** in the form and by the server (`PUT /admin/settings`, error before anything is saved); a stored fifth coin is cut off in `cryptoConfig` anyway.
- **Wallet page:** with the switch on, the Crypto section shows one tile per ticked coin (instead of the single Litecoin tile); a tile opens a modal like the Tremendous one (coins amount, wallet address, fee line, review, confirm, "a sent payout cannot be undone"). The Crypto section sits inside `PayoutOptions`, so it shows only while Tremendous payouts are on (the live design); with Tremendous off the old cards stay.
- **Server (`services/payouts/cryptoCoins.js`):** `POST /api/wallet/withdraw` with `{ coin, amount, payoutDestination }` -> `createCryptoWithdrawal`: coin must be ticked, address format per coin (local check), minimum on the requested coins (`minUSD * coinsPerUSD`, same as the old Litecoin rule), fee taken out of the amount (rounded up), balance check, NOWPayments `validate-address` ONLY when the four `.env` values exist (invalid = refused, unreachable = refused with 503, never guessed; before any coin leaves the wallet), then one DB transaction: coins out + `pending` withdrawal. `GET /api/wallet/crypto-options` lists the ticked coins (no secrets).
- **Row shape:** Litecoin keeps `method: 'litecoin'`, other coins get the new `method: 'crypto'`; `metadata.crypto = { coin, symbol, label, network, address }`, `payoutDestination` = address, `metadata.feePercent`, `metadata.coinsPerUSD`. No `metadata.payout` yet.
- **Admin approve:** TXID (20-128 letters/digits, checked before the claim) is now required for `litecoin` AND `crypto`; saved as `metadata.txid` with `paidAt`. Admin list shows the coin name for crypto rows.
- **Export / feed:** crypto rows are "Krypto", provider = coin name, TXID cell and crypto fee column for both methods; the Live Feed chip shows the coin name, never the address.
- **Tests:** new `backend/tests/phase67-crypto-withdrawal.test.js` (11), `frontend/tests/crypto-payouts.test.js` (6); two older source tests updated to the new rule (TXID for crypto; the client is used by `cryptoCoins.js` for the address check). Backend 827 tests, 823 pass, 4 fail = the 4 known failures; frontend 169 tests, 164 pass, 5 fail = the 5 known failures; `npm run build` ok.
- **Deploy to check Phase 2 on staging (user):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`. Check: Admin > Settings > Crypto card (switch on, tick 3 coins, a 5th tick is refused); Wallet > Crypto shows the tiles; a wrong address is refused; a right test address creates a `pending` request and the coins leave the wallet; Admin > Withdrawals shows the coin and needs a TXID to approve; switch off = the old Litecoin tile as before.
- **Next (only after the user's OK): Phase 3** = send through NOWPayments (automatic under the admin limit and daily cap, manual approval above, same send function), status, TXID from the provider.

## 26 Dec 2026 - WHERE WE STOPPED (start here on "read handoff"; written after Phase 2 of the crypto payout)

**Branches:** code on `merge-main-test` (latest `ac07ce4`), this file on `delivery-postback-clean`. Staging was last deployed before `1cabd20` (book tracking column) and `ac07ce4` (crypto Phase 2): **both still need the staging deploy** (command is in the Phase 2 section above). Never push to `main` without the user's explicit go-ahead.
**Test baselines now:** backend 827 tests / 823 pass / 4 known failures (admin form USD fields, reward calculation "untouched" check, offerwall provider-name, frontend direct-offer start); frontend 169 / 164 / 5 known (Add Goal x3, logo paths, locale registry); `npm run build` ok.

### Status of every thread
| Thread | State |
|---|---|
| Finanzamt export (CSV, EUR, TXID, summary, books, campaign id) | Done and checked on staging, phases 1-6 (see the sections above). |
| Crypto payout via NOWPayments, 4 coins | Phase 1 (API client, 2FA code, status mapping) DONE `ff12eb2`. Phase 2 (coin list in admin, coin tiles, request saved pending) DONE `ac07ce4`, switch OFF by default. **Phase 3 and 4 NOT started.** |
| Survey leaderboard ("Umfragen") | Requirements in the section of 25 Dec and in the Claude Doc. NOT built, NOT agreed with Harun. Three questions still open (prize split, winners rule, Lootably). |
| Harun's new asks of 25 Dec | PDF version of the export (new work, nothing agreed, the user decides); Tremendous fees: Harun says users may pay the fee twice (our admin fee plus the Tremendous recipient fee). **Not checked in code yet.** |
| Export questions to Harun (fees in summary, user column, time zone, book value) | Still open. |
| Price / scope discussion with Harun | Open and heated; amounts are only in Discord (none in this file). The user checks the exact words of the earlier agreement on Discord (was an automatic crypto provider in the paid scope?). Facts from this file: scope line "automatic below an admin-set amount, manual above, unique transaction id, plus a crypto provider"; "Litecoin only" was Claude's assumption, Harun wrote "maybe only Litecoin, at most 4 coins"; Harun says he paid extra because things were unclear. |

### Crypto payout: decisions so far
- User picks one of max 4 coins (like gift cards); start Litecoin; more than 4 = extra work (a hard cap of 4 is in the code). Harun asked for 8: **nothing was agreed**; technically it is one list entry per coin plus a test per coin, USDT counts per network, coins with a memo/tag are extra.
- **Automatic below an admin limit, manual approval above, daily cap per user, flagged users manual** (same as Tremendous). One send function for both ways (Phase 3).
- NOWPayments support (via Harun): wallet whitelist can be switched off in the menu; IP whitelist needs a mail to `whitelist@nowpayments.io` from the registration e-mail (2 working days). **Recommended instead: put the live server IP in Settings > Whitelist > Whitelist IPs (instant, safer).** 2FA: Harun uses Google Authenticator; the server needs the **setup key** (not only the QR code) to make the codes. Honest risk to tell Harun: with automatic sending, login + 2FA secret sit on the server, so keep only the needed balance in NOWPayments and start with a low automatic limit.
- Needed from Harun before Phase 4 (real test): the coins (start Litecoin), live/staging server IP in "Whitelist IPs", wallet whitelist off, setup key, funded balance, written support confirmation. Login and keys go ONLY into the server `.env` (`NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`, `NOWPAYMENTS_2FA_SECRET`), never into chat, repo or this file. The login pasted in Discord on 24 Dec was NOT used and must not be.
- Phase 3 will: send on request when under the limit / on admin approve above it, state machine like Tremendous (sending / sent / failed / unknown), never a blind second payout after FAILED or a timeout, TXID from the provider, `paidAt` once. Phase 4: export + admin display + a real tiny payout per coin + go-live list.
- Time estimate given to the user: Phase 3 about 5-6 h, Phase 4 about 4-5 h plus waiting for Harun; not one day.

### How to talk to Harun (rules the user set)
- German, informal "du", short, copy-paste block, **no greeting**, first line `Written for: Harun (German, informal "du").`; the user reads Roman Urdu, so explanations to the user are in Roman Urdu and German appears only inside the draft.
- **Only repeat what was actually agreed.** Anything beyond it (8 coins, PDF, survey leaderboard, new design) is "extra, we talk about it separately", never a soft yes. Questions and facts are fine; offers, prices and promises are the user's alone. (Claude's draft once sounded like a yes to 8 coins; the user was angry; saved as a memory rule.)
- Technical work always goes in phases so each one can be tested; same way as Tremendous and the export. The user told Harun this.
- Do not say something is on the test site before the user has deployed it. Harun's passwords or keys in chat are never stored or used.

### Open points for the next session (in this order)
1. User deploys `1cabd20` + `ac07ce4` on staging and runs the Phase 2 check list; tells the result.
2. User's OK for Phase 3 (then Phase 4 with Harun's NOWPayments setup).
3. Check the Tremendous double-fee question in code (`services/payouts/withdrawal.js` fee vs. what Tremendous charges the recipient) before answering Harun.
4. Harun's answers to the 4 export questions; PDF export decision (user).
5. Survey leaderboard: only if the user and Harun agree scope and price; send the 3 open questions first.
6. Older open items: nginx/Cloudflare output from the user, book value option A/B, cookie list, Phase 5 "empty campaign ID" test, the user deletes the downloaded `withdrawals_*.csv` in the repo root.

### Never commit (untracked in `GPT-main`)
`TaskMint_CashSpin.zip`, `TaskMint_PackOpening_Step2.zip`, `TaskMint_SmallerPack_Fix_v9.2.zip`, `TaskMint_Header_Logo_Sharp.zip`, `Aufzeichnung 2026-12-15 152240.mp4`, `withdrawals_*.csv`.

### ROMAN URDU SUMMARY (aaj ka, 25-26 Dec)
- **Crypto kaam 4 phases mein hai.** Phase 1 (NOWPayments se connection) aur Phase 2 (admin mein coins ki list max 4, user ka coin chunna, address daal kar `pending` request) ho chuke hain. Phase 3 (asli bhejna: hadd se neeche automatic, oopar admin approve) aur Phase 4 (export, asli chhota test) baqi hain. Switch shuru mein OFF hai, to purana Litecoin waise hi chalta hai.
- **Staging deploy baqi hai** (`1cabd20` aur `ac07ce4`). Command Phase 2 wale section mein hai.
- **Harun ko sirf wahi likhna jo agree hua hai.** 8 coins, PDF, survey leaderboard sab "extra, alag se baat" hain. Kisi draft mein narm "haan" nahi.
- **NOWPayments:** IP whitelist band karne ke bajaye server ka IP daalna behtar hai. 2FA ke liye Harun ko setup key chahiye. Password sirf server ki `.env` mein, kabhi chat mein nahi. Balance sirf zaroorat jitna rakhein.
- **Abhi ka pehla kaam:** deploy karke Phase 2 check karein, phir mujhe Phase 3 ka OK dein.

## 27 Dec 2026 - Crypto payout Phase 3 PLAN (approved by the user, building now)

Code goes to `merge-main-test` (worktree `GPT-merge-test`), this file to `delivery-postback-clean`. Plan file: `C:\Users\farru\.claude\plans\curried-singing-acorn-of-514270cd-3123-44df-931d-9ed5af5e7cc8.md`.
- **State** in `metadata.cryptoPayout` (not `metadata.payout`): sending, created (2FA verify still to do), sent, refused (provider REJECTED, may be resent with a new external id), failed, unknown. After `failed` or `unknown` NEVER an automatic second create (NOWPayments may still process a FAILED one); the admin checks the NOWPayments dashboard, then enters the TXID (paid) or confirms "not sent" and rejects.
- **Completed + paidAt + txid only when the provider says FINISHED.**
- **Automatic** when all four `NOWPAYMENTS_*` env values exist, user clean, usd <= admin limit (limit 0 = all manual), daily cap per user not exceeded. Otherwise `pending` and the admin approve sends (same function). Old Litecoin rows and servers without env keep the manual TXID path.
- **Steps:** (1) `services/payouts/cryptoPayout.js` send + refresh, (2) auto send in `createCryptoWithdrawal` + wallet route, (3) admin approve/reject rules, (4) cron every 5 min (`utils/cryptoPayoutJob.js`), (5) admin UI chip + optional TXID, (6) tests `phase68-crypto-send.test.js`, (7) this file after each step.
- **Open (not decided silently):** who pays the NOWPayments fee; whether a repeated `unique_external_id` is accepted after a timeout (unverified); TOTP reuse inside one 30 s window.
- Status: step 1 starting.

## 27 Dec 2026 - Crypto payout Phase 3 DONE (code `e90486c` on `merge-main-test`, pushed; NOT deployed, NOT tested on staging)

**What was built (all steps of the plan):**
- `services/payouts/cryptoPayout.js` (new): `sendCryptoPayout` (atomic claim, state written BEFORE the call, create with `unique_external_id` = transaction id, 2FA confirm, one status look), `refreshCryptoPayout`, `sweepStale`. State in `metadata.cryptoPayout` (sending, created, verifying, sent, refused, failed, unknown). Completed + `paidAt` + `metadata.txid` only on FINISHED; if the hash comes later the job fills it (`txidPending`). A clear refusal (400/401/402/403/404/422/429) = `refused` and the only state that may be sent again (new id `<tx>-r<n>`). Timeout / 5xx = `unknown`; provider FAILED = `failed`; both are NEVER sent again by code.
- `cryptoCoins.js`: automatic send right after the request is saved when the four `NOWPAYMENTS_*` values exist (or a client is given), user clean and not flagged, USD <= admin limit (limit 0 = everything manual), daily cap per user counted after create (`metadata.crypto.auto`, `metadata.crypto.usd`). A failing send is caught: the request just stays `pending`. `routes/wallet.js` passes `req` and notifies like Tremendous (sent / pending / daily cap).
- `routes/admin.js` approve: new-style crypto row + env configured + no typed TXID = approve SENDS through NOWPayments (TXID comes from the provider). Typed valid TXID = old manual path ("I checked, it was paid"), also allowed on `failed` / `unknown`. Old Litecoin rows and servers without env: manual TXID as before. Reject: `payoutService.claimAdminAction(txId, action, { release })` now blocks every crypto in-flight state; only `failed` / `unknown` can be released, and only with `confirmedNotSent: true` (reject) or a typed TXID (approve). `sending` / `created` / `verifying` / `sent` can never be released.
- `utils/cryptoPayoutJob.js` + `server.js`: every 5 minutes (skipped without env, and by `DISABLE_CRON_JOBS=true`): sweep stale rows (sending > 2 min = unknown, verifying > 2 min = created), `created` -> confirm again, `sent` -> ask status, completed rows without TXID -> fill it. Never touches `failed` / `unknown`.
- Admin UI: NOWPayments state line under the status, TXID optional for coin-list rows (placeholder says leave empty to send through NOWPayments), reject needs the "I checked the dashboard, it was NOT sent" tick for failed / unknown. Settings card text updated.

**Tests:** new `backend/tests/phase68-crypto-send.test.js` (16 tests, in-memory store, fake client: happy path, in progress then FINISHED, hash later, timeout never resent, refusal then resend with new id, FAILED never resent and reject blocked, in-flight can never be released, created only re-confirmed, two parallel sends = one create, old rows not paid by provider, stale sweep, job picks only the right rows, auto / limit / flagged / limit 0 / no env / daily cap / failing send, wiring and no secrets or `console` in the sending code). Older tests updated for the new rules (phase63 claim strings, phase66 source guard, phase67 metadata shape and wiring, frontend `crypto-payouts.test.js`). Run per file: backend 848 tests, 838 pass; the failures are the 4 known ones plus **7 files that never exit on this PC** (phase8, 13, 16, 18, 20, 22, 27: their tests pass but the process hangs; checked at the Phase 2 commit in a clean copy: same hang there, so NOT caused by Phase 3). Because of that `npm test` as one run does not finish here: run files with a time limit. Frontend 163 pass before the last fix, `crypto-payouts.test.js` 6/6 after it; the other 5 failures are the known ones; `npm run build` ok.

**Risks and open points (not decided silently):**
- Staging and the live site share ONE MongoDB (see `cronSchedule.js`). If staging gets the `NOWPAYMENTS_*` values and the job is not disabled there, staging could act on live rows. Set `DISABLE_CRON_JOBS=true` on staging, and put NOWPayments values on ONE server only.
- Who pays the NOWPayments fee is still unclear (stored as `metadata.cryptoPayout.providerFee`, not added to the user fee).
- Whether NOWPayments accepts a repeated `unique_external_id` after a timeout is unverified; that is why `unknown` is resolved by a person in their dashboard.
- A 2FA code reused inside the same 30 s window may be refused; the job retries in the next window.
- Automatic limit default is 5 USD and daily cap 10 USD (admin card); with the switch OFF and no env values nothing changes.

**Deploy and check on staging (user):** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`. First WITHOUT any `NOWPAYMENTS_*` in `.env`: request stays pending, admin approve needs the TXID like before, the new state line shows nothing. Real sending is only tested in Phase 4 with Harun's setup (server IP in NOWPayments Whitelist IPs, wallet whitelist off, 2FA setup key, funded balance, values only in the server `.env`).

**Next: Phase 4** = export / admin display check, a real tiny payout per coin, go-live list. Needs the user's OK and Harun's NOWPayments setup. Still open from before: staging deploy of `1cabd20` + `ac07ce4` + this, Harun's answers, survey leaderboard (not agreed).

## 27 Dec 2026 (evening) - Phase 3 staging check started, admin card layout fixed
- User deployed `e90486c` on staging (checked with `git log`). `DISABLE_CRON_JOBS=true` is set in the staging `.env` (checked), so the job does not run there.
- Wallet page on staging shows the 4 coin tiles (Litecoin, Bitcoin, Ethereum, USDT TRC20) with 5 % fee. Admin Crypto card showed the new texts; the switch "Crypto coins on" was still off in the first screenshot.
- Layout fix (admin Crypto card was one narrow column, coin rows cramped): card now spans the full width, rows have a divider and a max width. Commit on `merge-main-test` (see `git log`), build and `crypto-payouts.test.js` ok. Needs a staging deploy to see it.
- Still to do by the user on staging (no NOWPayments values in `.env`): request stays pending, approve with TXID completes, reject refunds. Then Phase 4 with Harun's NOWPayments setup.

## 28 Dec 2026 - NOWPayments: state of the test setup (nothing sent yet)
- Docs read (SDK README + Postman JSON, partly from a summary): the payout verify step with a 2FA code is mandatory by default, unverified payouts are rejected after one hour, verify allows 10 attempts; payout create / verify need both the API key and the JWT (login e-mail + password); no sandbox URL documented; no lookup by `unique_external_id` (only by payout id), which is why `unknown` is never resent; payouts need a whitelisted IP and wallet address (summary).
- The user's own NOWPayments test account has the staging server IP whitelisted. 2FA is off there (turning it on asks for a Sumsub identity check), balance $0, wallet whitelist enabled. Decision of the user: do NOT use it for the real test; use Harun's account, which already has 2FA.
- Harun has to: whitelist the staging IP, whitelist a test wallet address (or wait up to 48 h for the wallet whitelist to be switched off), fund a small balance, create an API key, and turn 2FA off and on again to get the text setup key (Google Authenticator never shows it again). Values go ONLY into the server `.env` (`NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`, `NOWPAYMENTS_2FA_SECRET`), sent by a one-time link, never pasted into Discord, chat, repo or this file. He changes password and API key afterwards. German draft was written in the chat (no prices, no promises); the user sends it.
- Staging cron is OFF (`DISABLE_CRON_JOBS=true`): payouts left at `sent` are only refreshed by an admin approve click there.

---

## TO DO AT THE OFFICE (written 2026-12-28, night): start here tomorrow ("read handoff" -> tell the user THIS section)

### Where we are (short)
- Crypto payout via NOWPayments: Phase 1, 2 and 3 are DONE and on `merge-main-test` (latest code `27b8d6d`, Phase 3 = `e90486c`). Staging was deployed at `e90486c`; the admin card layout fix `27b8d6d` (frontend only) may still need a staging deploy. Phase 4 (export / admin display check, real tiny payout per coin, go-live list) NOT started: it waits for the user's OK and Harun's NOWPayments setup.
- Nothing real was sent to NOWPayments yet. Staging `.env` has NO `NOWPAYMENTS_*` values, so crypto is still manual there.
- The user's own NOWPayments test account is NOT used for the real test (2FA there would need an identity check). Decision: test with HARUN's account (he already has 2FA).
- The user will send Harun the message below TOMORROW (28 Dec night it was NOT yet sent).

### Order for tomorrow
1. **Send Harun the German message below** (the user sends it, Claude does not). Remove the last sentence if the user wants it harder; no prices, nothing promised.
2. **Staging check of Phase 3 without NOWPayments values** (still not reported by the user): deploy `27b8d6d` if not done (`cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`), then Admin > Settings > Crypto card: switch on + Save, Wallet > Crypto: small Litecoin request stays `pending`, Admin > Withdrawals: approve without TXID is refused, approve with a TXID completes, a second request rejected refunds the coins.
3. **When Harun has sent the values** (one-time link, never in Discord, chat, repo or this file): the user puts the four values into the staging `/var/www/taskmint-staging/backend/.env` (`NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`, `NOWPAYMENTS_2FA_SECRET`), `pm2 restart taskmint-staging-backend`, and tells Claude only "values are in". Staging keeps `DISABLE_CRON_JOBS=true` (staging and live share ONE MongoDB; NOWPayments values only on ONE server).
4. **Then Phase 4 with Claude:** a first real request of about $1 to the whitelisted test wallet, automatic limit set very low in the admin card, check the state line in Admin > Withdrawals, the TXID, the export row, then one tiny payout per coin, then the go-live list. With staging cron off, a payout left at `sent` is refreshed by clicking approve again.
5. After the tests: Harun changes his password and API key (he sent them by link), live server IP goes into his NOWPayments Whitelist IPs only at go-live.

### What Harun has to do (so the message makes sense)
Whitelist the staging server IP in NOWPayments (Settings > Whitelist > Whitelist IPs), whitelist ONE test wallet address (or wait up to 48 h to switch the wallet whitelist off), fund a small balance, create an API key, send e-mail + password of the dashboard, and turn 2FA off and on again to get the TEXT setup key (Google Authenticator never shows it later; he must add the new QR to his phone again). The 2FA code is mandatory for every payout by default and an unverified payout is rejected after one hour (docs), so the server needs that key.

### German message for Harun (NOT sent yet; no greeting; the user decides)
```
Written for: Harun (German, informal "du").
Für den ersten echten Test mit NOWPayments brauche ich von deinem Konto ein paar Dinge. Bitte nichts davon (Passwort, Keys) einfach in den Discord-Chat schreiben, sondern über einen Einmal-Link (z. B. ein Tool für selbstzerstörende Notizen) schicken. Danach änderst du das Passwort und den API-Key.
1) IP-Whitelist: Trag bitte unter Settings > Whitelist > Whitelist IPs die IP 81.17.100.61 ein (das ist der Testserver).
2) Wallet-Whitelist: Für den Test reicht es, wenn du meine Test-Wallet-Adresse unter Whitelist addresses manuell einträgst. Die Adresse schicke ich dir. Die Whitelist komplett abzuschalten dauert laut Seite bis zu 48 Stunden.
3) Guthaben: Ein kleiner Betrag im NOWPayments-Konto für den Test (Litecoin zuerst).
4) API-Key: Settings > Payments > API keys, dort einen neuen Key anlegen.
5) Login: E-Mail und Passwort des NOWPayments-Dashboards (nur über den Einmal-Link).
6) 2FA-Schlüssel: Der Google Authenticator zeigt den Schlüssel nachträglich nicht mehr an. Bitte unter Settings > Account > 2FA die 2FA einmal ausschalten und wieder einschalten. Beim Einrichten steht neben dem QR-Code ein Text-Schlüssel (Setup-Key). Den brauche ich (auch nur über den Einmal-Link), und den neuen QR-Code musst du in deinem Authenticator neu hinzufügen.
Die Werte kommen nur in die Server-Konfiguration, nirgendwo sonst hin. Schreib mir, was du lieber so oder anders machen möchtest.
```
Before sending: the user needs a test Litecoin wallet address of their own to give Harun (point 2).

### Rules unchanged
Never push to `main` without asking right before; deploys are the user's; no prices, passwords, keys, addresses or other people's e-mails in this file; the untracked zips / mp4 / `withdrawals_*.csv` in the repo root are never committed; Harun drafts: German, informal "du", no greeting, copy-paste block, only what was agreed, offers and prices are the user's alone. The 7 backend test files that never exit on this PC (phase8, 13, 16, 18, 20, 22, 27) are an old problem: run backend tests per file with a time limit.

### ROMAN URDU (user ke liye, "read handoff" par Claude ye bataye)
- **Kal subah pehla kaam:** Harun ko upar wala German message bhejna (aap khud bhejte hain). Bhejne se pehle apna ek test Litecoin address tayyar rakhein (point 2 ke liye).
- Jab tak Harun jawab de, staging par Phase 3 ka basic check karein (deploy `27b8d6d`, request pending, TXID ke bina approve nahi, TXID ke saath approve ho, reject par refund).
- Harun ki values (API key, e-mail, password, 2FA key) sirf Einmal-Link se aayen aur sirf staging ki `.env` mein jayen. Phir `pm2 restart taskmint-staging-backend` aur mujhe "values daal di" bata dein.
- Phir main Phase 4 shuru karta hoon: $1 ke aas paas ka pehla asli test, export aur admin check, har coin ka chhota test, go-live list.
- Aap ka apna NOWPayments test account asli test ke liye istemal nahi hoga (2FA ke liye Sumsub chahiye).

## 28 Dec 2026 (late) - Harun's new message about fees (NEW, NOT agreed, NOT built, no price given)
- Harun (Discord, German), meaning: for Tremendous (PayPal, bank) and for crypto all fees should go directly through the providers; he does not take a fee, the RECIPIENT pays it. For Tremendous this should not be set in the admin panel but come automatically from Tremendous; same for crypto.
- Facts from the code (checked): today the fee is our own percent set in Admin > Settings (defaults PayPal 5, bank 5, Visa 0, gift cards 0, Litecoin / crypto 5 per coin) and is taken out of the user's coins before the order (`services/payouts/withdrawal.js` `quote`, `cryptoCoins.js` `quoteCrypto`). `tremendousClient.js` and `catalog.js` contain no fee logic at all: nothing reads a fee from Tremendous. The export (24 Dec) lists a fee only for crypto, because PayPal / bank / gift card fees were treated as paid by the user through Tremendous (see the section of 24 Dec evening).
- NOT verified: whether Tremendous can deduct its fee from the recipient's reward and whether its API names the fee before the order; this needs the Tremendous docs or a sandbox order. For crypto the NOWPayments docs list a fee call (`GET /v1/payout/fee`, summary only), so a real network fee could be read, but it changes over time and would need a rule (estimate shown to the user, taken out of the amount).
- This is a change of the money rules (admin fee % replaced by provider fees). It is extra work, not part of Phase 4. Decision belongs to the user (check the original scope wording on Discord first). Draft to Harun: clarifying questions only, no yes, no price. Old open point stays: Harun said users may pay the Tremendous fee twice (our percent plus the recipient fee); not proven.

---

## TO DO AT THE OFFICE - ADDITION (written 2026-12-28, late night): read together with the section "TO DO AT THE OFFICE (written 2026-12-28, night)" above

One more thing for tomorrow, AFTER the NOWPayments message to Harun, the staging check and Phase 4 have been started: **Harun's fee message** (details and code facts in the section "Harun's new message about fees" just above).

### What the user has to decide (Claude agrees to nothing)
1. Read the original scope wording on Discord: was "fees through the providers, paid by the recipient" part of the agreed scope, or is it extra work? Price and yes/no are the user's alone.
2. If it is extra or unclear: send Harun the questions below first. Do not start any code before his answers and the user's OK.
3. Facts to keep in mind: today the fee is OUR percent from the admin (PayPal 5, bank 5, Visa 0, gift cards 0, crypto 5), taken from the user's coins; nothing reads a fee from Tremendous. Not verified: whether Tremendous can deduct its fee from the recipient and tell the fee before the order (needs Tremendous docs or a sandbox order); for crypto the NOWPayments fee call exists in the docs (summary only) but the fee changes over time.
4. Simple first step that needs no code: setting all fees to 0 in the admin already exists, but it only removes our percent; it does NOT make the recipient pay the provider fee.

### German questions for Harun (NOT sent; only questions, no yes, no price)
```
Written for: Harun (German, informal "du").
Ich will sichergehen, dass ich dich richtig verstanden habe:
1) Heißt das, dass wir selbst gar keine Gebühr mehr behalten (0 %), und alles, was Tremendous bzw. der Krypto-Anbieter an Gebühr abzieht, dem Empfänger abgezogen wird? Der Empfänger bekommt dann also etwas weniger als der Coin-Betrag.
2) Soll der Nutzer die Gebühr vor der Auszahlung sehen (bei Krypto nur als Schätzung, weil die Netzwerkgebühr schwankt)?
3) Gilt das für alles (PayPal, Bank, Gutscheine, Visa und alle Krypto-Coins), oder nur für PayPal, Bank und Krypto?
Das ist eine Änderung am bisherigen Ablauf (bisher feste Prozent im Admin). Wie und wann wir das machen, besprechen wir danach separat.
```

### ROMAN URDU
- Harun ka naya message: provider ki fee receiver bhare, wo khud kuch nahi leta, aur Tremendous ki fee admin panel se nahi balki khud Tremendous se aaye. Crypto mein bhi yehi.
- Ye **naya kaam** hai (abhi fee hamari apni % hai jo admin mein set hoti hai). Main ne kuch agree nahi kiya, koi price nahi.
- Kal: pehle Discord mein purane agreement ke alfaaz dekhein. Agar ye pehle se scope mein nahi, to upar wale 3 sawal Harun ko bhejein. Jawab aane aur aap ke OK ke baghair code shuru nahi hoga.
- Ye kaam NOWPayments test aur Phase 4 ke baad aata hai, unse pehle nahi.

---

## 28 Dec 2026 (night) - Harun: first payouts manual for new users + Solana + more coins (NEW, NOT agreed, NOT built, no price given)
- Harun (Discord, German), meaning: (1) every new user's first 10 payouts are always manual, automatic rules apply only from the 11th; OR instead of a count, a value: only after the user has been paid $100 successfully through manual review are later payouts automatic (if they match the automatic rules). Reason: fraudsters doing quick tasks with many accounts and cashing out at once. (2) Currently only 6 of 8 coins exist and only 4 can be picked at once; Solana has a tag/memo option but it is not needed, Solana only WITHOUT tag/memo.
- Facts from the handoff (code not re-checked tonight): automatic crypto send today needs all four `NOWPAYMENTS_*` values, user clean and not flagged, USD <= admin limit (0 = all manual), daily cap per user not exceeded (`cryptoCoins.js`). There is NO "first N payouts / first $X manual" rule. Known coins: Litecoin, Bitcoin, Ethereum, USDT (TRC20), Dogecoin, TRON (6); max 4 ticked is already enforced. Solana is not in the list; adding it without memo fits the existing "no coin that needs memo/tag" rule (address format check + NOWPayments coin code, not verified). The second missing coin is unknown.
- Open questions (draft below, NOT sent): count (10) or value ($100) or whichever comes first; do Tremendous payouts count or only crypto; does "$100" count only payouts completed after manual review; which are the two missing coins.
- This is new work (a new rule + coins). Claude agreed to nothing, no price. Decision, scope check on Discord and price are the user's alone. It probably belongs BEFORE the real automatic payouts go live, so before Phase 4 live use / go-live; Phase 4 test itself can run with auto limit 0 (all manual).

### German questions for Harun (NOT sent; only questions, no yes, no price)
```
Written for: Harun (German, informal "du").
Zu den neuen Punkten, damit ich es richtig verstehe:
1) Neue User: Soll es die ersten 10 Auszahlungen sein, oder 100 $ erfolgreich ausgezahlt, oder das, was zuerst erreicht wird?
2) Zählen dabei alle Auszahlungen (PayPal, Bank, Gutscheine, Krypto) oder nur Krypto?
3) Bei den 100 $: zählen nur Auszahlungen, die nach manueller Prüfung abgeschlossen wurden?
4) Solana ohne Tag/Memo ist klar. Welche zwei Coins fehlen noch außer Solana? Maximal 4 gleichzeitig auswählbar bleibt so.
Das sind neue Regeln und Coins, die nicht zu den bisherigen Phasen gehören. Wann und wie wir das machen, besprechen wir danach separat.
```

### ROMAN URDU
- Harun ne naya message bheja: naye user ki pehli 10 payouts manual (ya $100 successfully paid hone tak), phir automatic rules. Aur Solana bina memo ke, aur 8 mein se 6 coins hain.
- Ye naya kaam hai. Main ne kuch agree nahi kiya, koi price nahi. Upar ke 4 sawal Harun ko bhejein; jawab aur aap ke OK ke baghair code shuru nahi hoga.

---

## 28 Dec 2026 (night, later) - BUILT: new users' first payouts manual, Solana, up to 8 coins (commit `598add3` on merge-main-test, pushed; NOT on staging, NOT on main)
- **New-user rule** (`backend/services/payouts/newUserRule.js`): a user's payout may be automatic only after N completed withdrawals (default 10) OR $X paid out (default 0 = off), whichever is reached first; 0 and 0 = no rule. Counts completed withdrawals of every method. Used by BOTH automatic paths (`createCryptoWithdrawal`, `createTremendousWithdrawal`), checked before the request is saved; otherwise the request stays `pending` for the admin. Admin: new card "New users: first payouts manual" in Admin > Settings (saved as `newUserManual`). The questions to Harun about count vs. dollars / which methods count were NOT answered yet: the defaults above are my choice, changeable in the admin.
- **Solana** (`sol`, no memo/tag, address format check only; NOWPayments validates again when configured). **Max coins at once 4 -> 8** (`MAX_ENABLED_COINS`). The catalog has 7 coins now; the 8th coin Harun means is unknown (asked).
- Tests: new `phase69-new-user-manual.test.js` (8); phase64/67/68 and `crypto-payouts` updated; payout files all pass; the other failing test files are identical to the baseline (known, e.g. phase8/13/16/18/20/22, locale-support, logo-pixel-paths, offer-editor-smoke). Frontend build ok.
- **Existing users:** with the default rule (10) every existing user is "new" until 10 completed payouts. Set both fields to 0 in the admin to switch the rule off.
- **TXID into the export:** with NOWPayments configured the TXID comes from the provider (`metadata.txid`) and goes into the export by itself; to be proven in Phase 4 (never seen a real payout yet). The old "TXID required" wording applies only to the manual path (send from own wallet first, then type the TXID).
- **Fees paid by the recipient (NOT built, research only):** NOWPayments' mass-payouts integration guide (Notion) lists an optional "Fee paid by user" feature; the guide says the service fee then rises to 1%; whether it is an API field is NOT confirmed (needs the official API docs / support). Tremendous: no source found that takes a reward fee from the recipient's amount; its fees are on the funding side (card 3%, bank / PayPal 4-6%, per the pricing page). Needs answers from NOWPayments and Tremendous support before any code; the admin fee % stays as it is until then.

---

## STATE end of 28 Dec 2026 (night): what is DONE and what is LEFT (read this first, "read handoff")

### DONE (code on `merge-main-test`, latest `598add3`, pushed; NOT on main)
- NOWPayments crypto payout Phases 1, 2, 3 (client, coin list + request, sending with state machine and job). Latest before tonight: `27b8d6d`.
- NEW tonight (`598add3`): new users' first payouts manual (number OR dollars, admin card, both Tremendous and crypto), Solana (no memo/tag), max 8 coins at once. Tests pass, build ok.
- Docs / answers: Harun fee research written (see the section above).

### LEFT (in this order)
1. **Deploy `598add3` to staging** (user): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd backend && npm install && pm2 restart taskmint-staging-backend; cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`. Check: Admin > Settings has the card "New users: first payouts manual"; Solana tile appears when ticked; 5+ coins can be ticked; with the rule on a small request from a user with fewer than 10 completed payouts stays `pending`. Existing users count as "new" until 10 completed payouts (set both fields 0 to switch off).
2. **Send Harun the German message** with the NOWPayments setup list (IP whitelist, test wallet, balance, API key, login, 2FA text key). The user needs a test Litecoin wallet address first.
3. **Send Harun the questions** (not answered yet): 10 payouts or $100 or whichever first; do Tremendous payouts count or only crypto; do only manually reviewed payouts count; which are the 8 coins (Solana + one more unknown); fee questions (see below). Defaults used meanwhile: 10 payouts, dollars off, all methods count.
4. **Phase 3 staging check without NOWPayments values** (still not reported): small Litecoin request stays `pending`, approve without TXID refused, approve with a TXID completes, a rejected request refunds the coins.
5. **When Harun's four `NOWPAYMENTS_*` values arrive** (one-time link only, staging `.env` only, never chat / repo / this file): `pm2 restart taskmint-staging-backend`, tell Claude "values are in".
6. **Phase 4 (NOT started):** first real payout about $1 (admin automatic limit very low, or 0 = all manual), check the state line in Admin > Withdrawals, TXID from the provider, the export row (TXID must arrive by itself), one tiny payout per coin, then the go-live list. Staging cron is off: a payout left at `sent` is refreshed by clicking approve again.
7. **Fees paid by the recipient (Harun, NOT built):** needs answers first. NOWPayments: is "Fee paid by user" an API field / dashboard setting, and does the service fee rise to 1%? Tremendous: can the fee be taken from the recipient's reward, and is the fee known before the order? Then decide with the user (scope on Discord, price is the user's alone). Show the fee to the user in TaskMint; for crypto only as an estimate (`GET /v1/payout/fee`, summary only). The admin fee % stays until this is decided.
8. **After the tests:** Harun changes his password and API key; the live server IP goes into his NOWPayments whitelist only at go-live; main merge only after asking right before.

### Rules unchanged
Never push to `main` without asking right before; deploys are the user's; no passwords / keys / addresses / other people's e-mails in this file; the untracked zips / csv in the repo root are never committed; Harun drafts: German, informal "du", no greeting, copy-paste block, only what was agreed, no prices; run backend tests per file with a time limit (7 files never exit on this PC: phase8, 13, 16, 18, 20, 22, 27).

### ROMAN URDU
- **Ho gaya:** NOWPayments Phase 1-3; aaj raat naya: naye user ki pehli payouts manual (10 payouts ya $ amount), Solana, 8 coins tak. Sab `merge-main-test` par (`598add3`), staging par abhi nahi.
- **Baqi:** (1) staging par deploy aur check, (2) Harun ko setup wala message, (3) Harun ko sawal (10 ya $100, kaun si payouts ginti mein, aathwa coin kaun sa, fee), (4) Phase 3 ka staging check, (5) Harun ki values aane par Phase 4 ka asli test, (6) fee recipient se katne wala kaam, jo pehle NOWPayments/Tremendous ke jawab par depend karta hai, (7) test ke baad Harun password aur API key badle.

---

## Staging state checked by the user (2026-12-28, night)
- `git log --oneline -1` on the staging server (`/var/www/taskmint-staging`) showed `27b8d6d` (branch `merge-main-test`). So staging has NOWPayments Phase 1-3 AND the admin card layout fix. It does NOT yet have `598add3` (new-user manual rule, Solana, 8 coins). This corrects the older lines that say staging is at `e90486c`.
- Live (taskmint.me) has none of the NOWPayments work (never merged to `main`).
- Next deploy command (user): see "LEFT" point 1 in the section "STATE end of 28 Dec 2026 (night)" above. After it, `git log --oneline -1` must show `598add3` or newer.

---

## 28 Dec 2026 (night): `598add3` deployed to staging by the user and seen working; Solana logo fix `d25ba48`
- The user deployed `598add3` on staging and sent screenshots. Seen: Admin > Settings has the card "New users: first payouts manual" (values 10 and 0); the Crypto card shows "4 of 8 coins on"; the wallet shows Solana as a coin tile.
- Bug found in the screenshot: the Solana tile had NO logo. Fixed in `d25ba48` (merge-main-test, pushed, frontend only: `SiSolana` + colour in `PayoutOptions.jsx`). Tests: `crypto-payouts` 6/6, build ok. **Staging still needs this frontend deploy:** `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test; cd frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`. Then `git log --oneline -1` shows `d25ba48`.
- On the staging wallet 7 coins were ticked at that moment (Litecoin, Bitcoin, Ethereum, USDT, Dogecoin, TRON, Solana) although the admin card said "4 of 8". Untick the ones not wanted. Not yet checked which are on after the save.
- The new-user rule on staging is only visible in the admin so far. Its real test (a small request from a user with fewer than 10 completed payouts stays `pending`) needs NOWPayments values (crypto) or an automatic Tremendous request: done in Phase 4 or with Tremendous sandbox.
- Everything else in "LEFT" of the section "STATE end of 28 Dec 2026 (night)" is unchanged (message to Harun, questions, Phase 3 check, Phase 4, fees).

---

## 28 Dec 2026 (end of day, user goes home): Harun asked for the status; message drafted; WHERE WE STOP
- **Harun (Discord, German):** "wie schauts aus? ich würde gerne fertig werden, du wolltest eigentlich vor 2 Tagen fertig werden". The user said: they do not delay on purpose, want to finish fast because of other work; real delays are genuine. Claude wrote a German status message (copy-paste, no date, no price, no promise). NOT confirmed whether the user sent it.
- **Correction to keep in mind:** the user first said "fees rule changed". It was NOT: the recipient-pays-fee work is NOT built; the admin fee % is unchanged. The draft says so honestly. Do not tell Harun the fee rule is done.
- **What the draft told Harun is done (all true):** NOWPayments Phase 1-3 (send, status, TXID automatic, export), automatic under the limit / manual above, new-user first-payouts-manual rule (admin card, default 10 payouts, dollars off, all methods count, Tremendous + crypto), Solana without memo, up to 8 coins.
- **What the draft told Harun is open:** (1) fees paid by the recipient (needs NOWPayments "Fee paid by user" and the Tremendous answer first), (2) the real NOWPayments test needs his setup (IP whitelist, test wallet, balance, API key, login, 2FA text key; list sent separately), (3) which is the 8th coin (catalog has 7), (4) do all payouts count for the new-user rule or only crypto.
- **Code state:** `merge-main-test` at `d25ba48` (pushed). Staging has `598add3`; the Solana logo fix `d25ba48` still needs the frontend deploy (command in the section above). Live has none of this. `delivery-postback-clean` carries this file.
- **Tomorrow, in this order:** (1) deploy `d25ba48` to staging, untick coins not wanted (7 were on); (2) send Harun the NOWPayments setup message (the user needs a test Litecoin address first) and the questions; (3) Phase 3 check on staging; (4) when Harun's four `NOWPAYMENTS_*` values are in the staging `.env` and the backend is restarted, tell Claude "values are in" -> Phase 4 (about $1 real payout, export TXID check, tiny test per coin, go-live list); (5) fees only after the provider answers and the user's decision. Details: "STATE end of 28 Dec 2026 (night)" above.

### ROMAN URDU
- Harun ne status poocha ("2 din pehle khatam karna tha"). Aap ne kaha jaan kar delay nahi karte. German status message likha gaya (koi date, price ya waada nahi). Maloom nahi aap ne bheja ya nahi.
- **Yaad rakhein:** fee rule badla NAHI hai. Recipient se fee katne wala kaam abhi baqi hai. Harun ko ye na kahein ke ho gaya.
- Code: `merge-main-test` par `d25ba48` (push). Staging par `598add3`; Solana logo wala fix ka frontend deploy baqi.
- Kal: (1) staging par `d25ba48` deploy aur 7 mein se faltu coins untick, (2) Harun ko NOWPayments setup message + sawal (pehle apna test Litecoin address), (3) Phase 3 check, (4) values aane par mujhe "values daal di" batayein -> Phase 4, (5) fees baad mein.

---

## 29 Dec 2026 (night): Harun's messages, fee docs research, CORRECTION "test account" was Harun's real account

### 1. What Harun wrote (Discord 28/29 Dec) and what was answered
- Harun's questions: why only 4 coins (he named 8); why the TXID does not reach the export by itself; why first payouts of new users are not manual for all providers; fees paid directly by the providers (recipient pays, Tremendous and crypto, user sees it in TaskMint); and why he must give API key / whitelist / login ("you do all that").
- The user sent a point-by-point German answer (screenshot seen): 1) account items only the account owner can do, 2) with NOWPayments set up, Approve sends and the TXID comes from the provider, 3) up to 8 coins, catalog has 7, which 8?, 4) new-user rule covers all providers, 5) fees: docs read, Tremendous "fee charged to recipient" is a campaign setting, NOWPayments dashboard "Withdrawal Fee Paid By", real effect tested first, 6) closing line "the fees are a change to the previous process (until now fixed percent per method in the admin)". No price, no promise.
- Then Harun (01:26-01:30): "you have full access to the account, you can do all that yourself, the only thing I can do is fund the balance; this is the ONLY account that exists, nobody ever said it is a test account; I confirmed by e-mail several times that you can log in". The user had answered "No, I have no access to your NOWPayments account, I only work with my own test account" (01:28, WRONG) and then asked which login e-mail it is; Harun: "that is the only account that exists".

### 2. CORRECTION (important, supersedes every older "test account" line)
- The NOWPayments account the user logs into (the dashboard e-mail Harun gave) is **Harun's only, REAL account**. It was never a test account. Everything done there is in his real account: the server IP (81.17.100.61) is already whitelisted; 2FA is OFF there; balance was $0.
- Older lines in this file saying "the user's own test account" / "not Harun's" are wrong. Do not use the old "own test account, no sandbox" thinking: the first payout moves REAL money.
- Rules for the test: first payout about $1, Litecoin only, only to the user's own whitelisted wallet; staging and live share ONE MongoDB, so on staging approve ONLY the own test request, never a real user's pending request; the four `NOWPAYMENTS_*` values on ONE server only (staging keeps `DISABLE_CRON_JOBS=true`).
- Who can do what: the user can do API key, wallet whitelist, IP (done), `.env`. Only Harun can: fund the balance and turn 2FA on (turning it on triggers an identity check, Sumsub, of the account owner); the 2FA text key then goes into the server `.env` only. Payout verify needs 2FA, so Phase 4 is blocked until Harun does this.
- Point 1 of the answer already sent asked Harun for e-mail/password/API key; that now contradicts his statement that the user has the login. Correct this in the next message.

### 3. Fee history search (HANDOFF, not the Discord text)
- 18 Dec: gift cards no fee, PayPal/bank have a payout fee, Visa unsure. 19 Dec: "the user pays the fee". 21 Dec 04:35: user must see why they get less; "the number must follow the admin setting"; the user told him the fee per method is typed in Admin > Settings > Tremendous Payouts (no objection recorded). 23 Dec: export asks for collected fees. 25 Dec: "users may pay the Tremendous fee twice".
- "The provider takes the fee from the recipient, not set in the admin" first appears 28 Dec. So it IS a change; whether he said it earlier can only be checked by the user on Discord (search: Gebühr, Gebühren, Empfänger, fee). The sentence "a change to the previous process" is fine to keep but do not add "you wanted this on 21 Dec" unless the Discord text shows it.

### 4. Fee docs research (not built; summary of docs, partly from summaries)
- **Tremendous:** campaign field `fee_charged_to` = `SENDER` / `RECIPIENT` (per campaign, via `reward.campaign_id`; RECIPIENT = fee deducted from the recipient's reward; the campaign needs at least one fee-free product). PayPal / Venmo / Cash App / instant debit / ACH about 4-6 %, gift cards / prepaid / donations free; no fee field on products; order answer `payment.subtotal/total/fees` only after EXECUTED, so the real fee is known after the order. Unproven: whether the campaign setting applies when `products` is also sent, and whether the denomination is gross or net (needs one sandbox order). Help-center pages returned 403 (not read).
- **NOWPayments:** dashboard setting "Withdrawal Fee Paid By: Receiver / Sender" (account level, no payout API field); fee estimate `GET /v1/payout/fee?currency&amount` (estimate, can differ); service fee when the receiver pays unclear (0.5 / 1 / 0 % sources conflict); payouts sandbox not documented. Payout verify with 2FA mandatory, unverified payouts rejected after 1 hour.
- Design (only after the Tremendous sandbox test and NOWPayments dashboard check, and the user's scope/price decision): per-method "fee mode" (own % vs provider fee), estimate shown in the withdraw modal, real fee saved from the provider answer, extra export column. Plan file: `C:\Users\farru\.claude\plans\curried-singing-acorn-of-514270cd-3123-44df-931d-9ed5af5e7cc8.md` (local only).

### 5. Decisions today
- Fee work: verify first, then build; nothing built, nothing agreed, no price.
- The real NOWPayments test is done with Harun's account (see correction); nothing sent to Harun after the 01:30 message.
- The user does NOT reply to Harun tonight; continues at the office.

---

## TO DO AT THE OFFICE (30 Dec 2026) - start here

1. `git pull --ff-only` in `GPT-merge-test` (2 commits behind). Deploy `d25ba48` (frontend) on staging; untick coins not wanted (7 were on).
2. **Check the e-mail inbox** for what Harun says he confirmed several times (login / invite). Check on NOWPayments which items already exist in the account (API key? wallet whitelist?).
3. **Send Harun the corrected message** (draft, German, informal "du", no greeting): "Missverständnis von mir: das Konto (E-Mail-Login) ist dein einziges, ich habe den Zugang, die Server-IP ist schon eingetragen; API-Key und Whitelist meiner Test-Wallet mache ich selbst. Von dir brauche ich nur, was nur du kannst: 2FA aktivieren (Identitätsprüfung durch dich) und mir den Text-Schlüssel sicher schicken, und ein kleines Guthaben (Litecoin zuerst). Erste Auszahlung ca. 1 Dollar." No price, no promise. Also still open for him: which is the 8th coin; do all payouts count for the new-user rule (10 payouts / $100).
4. Make API key + whitelist the user's test Litecoin wallet in the account (the user needs a Litecoin address), put the four `NOWPAYMENTS_*` values only into the ONE server `.env`, `pm2 restart taskmint-staging-backend`, tell Claude "values are in" -> Phase 4 (about $1, TXID in export, tiny test per coin, go-live list). Blocked until Harun has turned on 2FA.
5. Phase 3 staging check without values (request pending, approve without TXID refused, with TXID completes, reject refunds).
6. Tremendous sandbox test of `fee_charged_to: RECIPIENT` (campaign, one $10 PayPal order, read `payment`), then decide fee scope/price with Harun. Do not say the fee rule is done.
7. After the tests: Harun changes his password and API key (he pasted a password in Discord once; it was never stored or used).

### ROMAN URDU
- **Sab se zaroori galti sahih:** NOWPayments ka account jis mein aap login karte hain wo Harun ka ikloota **asli** account hai, test account nahi. IP wahan whitelist ho chuki hai, 2FA band hai, balance $0. Is liye pehli payout $1 ke aas-paas, sirf apne wallet par. Staging aur live ka database ek hai: sirf apni hi test request approve karein.
- Aap Harun ko "mere paas access nahi" keh chuke hain, wo galat tha. Kal corrected message bhejein (upar draft). 2FA aur balance sirf Harun kar sakta hai (2FA par uski identity check aata hai); jab tak 2FA nahi, Phase 4 ruka hua hai.
- Fee wala kaam: abhi kuch nahi banaya. Harun ne pehle (18-21 Dec) admin wali fee maani thi; "recipient se provider kaate" wali baat 28 Dec ko pehli baar aayi. Discord mein search karke dekhein.
- Kal: (1) pull aur `d25ba48` deploy, (2) email inbox check, (3) corrected message Harun ko, (4) API key + wallet whitelist, `.env` mein values, (5) Phase 3 check, (6) Tremendous sandbox fee test.

---

## 31 Dec 2026 (night): Harun impatient; he turned 2FA on; text key confusion; USDT is on BSC; official NOWPayments docs read; "must be automatic"

### 1. Discord (30-31 Dec), meaning
- Harun (30 Dec 00:23 - 31 Dec 01:18): wants to finish; "you wanted everything done this morning"; "others who use NOWPayments did the whole setup in one day"; asks several times for the real status ("wie weit bist du?", "arbeitest du dran? ich seh keinerlei Fortschritt"). The user answered 30 Dec 12:35 "very ill the last two days, will test everything today". He also asks (30 Dec 23:42) to **undo the header logo change** ("bigger and just as bad"): NEW request, not decided; the user decides (the logo change was the earlier `TaskMint_Header_Logo_Sharp` work).
- Harun said (first, before the above, still open): new-user rule must need at least 10 payouts AND at least $100 total, not either one. Defaults in admin are 10 payouts / $0 and "either" logic: to be checked and changed after the user's OK.
- Harun: "NOWPayments will hold only ONE coin; I will not deposit Litecoin, only a stable coin; NOWPayments sends from that balance in all coins we offer", later: "I do not have to hold Solana, Litecoin, BTC, ETH, one stable coin is enough?", and after the docs answer: **"no, this must work automatically; I asked 2 different people several times, both said exactly the same"**.
- Harun turned **2FA on** in the account. He asked "what do you mean with text key? nowhere was a text key; do you mean the backup code? or the code from the authenticator I typed in? NOWPayments gave me nothing". The setup screen apparently showed only the QR code. Backup codes and the 6-digit code are NOT what we need (the 6-digit code changes every 30 s).
- His balance screenshot: the only asset is **USDT on BSC** (primary), $0. Our catalog has only `usdttrc20`. 
- NOWPayments dialog (his words): turning 2FA off restricts payouts for 24 hours. Whether turning it on again lifts that is not documented. Decision (user): not decided; the advice was to turn it off/on once to see the key, accept the 24 h wait (balance is $0 anyway).
- Which drafts were really sent was not confirmed by the user; Harun's answers show that the text-key explanation was sent. The corrected "account is yours, I have access" message of 29 Dec: see the section of 29 Dec.

### 2. Official NOWPayments docs, read 31 Dec by two web-fetch agents (Postman collection JSON, nowpayments.io blog; the end of the collection and the Notion integration guide were NOT read)
- Payout verify with a 2FA code is **mandatory by default**; no skip / flag documented. Verify accepts the authenticator code OR an e-mail code (e-mail if no 2FA app). Docs: "Using the API you can automate 2fa by implementing the OTP generation library in your code": our approach (secret on the server) is the documented one. 10 attempts; unverified payouts rejected after 1 hour (another line says they stay "creating": not reconciled).
- Setup screen / "text key" name / the 24 h restriction: **not in any official page**.
- Balance: nothing says a payout in coin X can be taken from a balance in another coin. API has **POST /v1/conversion** (`from_currency`, `to_currency`, `amount`; statuses WAITING, PROCESSING, FINISHED, REJECTED; GET /v1/conversion/:id). **Auto-conversion at payout time exists only in the dashboard (Mass Payouts), "not supported via API"** (NOWPayments blog "Simplify Mass Payouts with Auto-Conversion"); it also needs "Withdrawal fee paid by = Receiver", minimum $1. So with API payouts: either balance per coin, or our code converts first (NEW work, not agreed, no price).
- **Whitelists:** IP and wallet addresses are required by default for payouts ("Payouts can be requested only using a whitelisted IP address, and to whitelisted wallet addresses"). Disabling is by request to NOWPayments (partners@nowpayments.io): wallet whitelist up to 48 hours, IP one business day. Real users' payouts (any address) need the wallet whitelist off: Harun's security decision as the account owner. For the first test only the user's own wallet must be whitelisted.
- Currency codes: `usdttrc20`, `usdterc20`, `usdt` appear; `usdtbsc` only in sub-partner examples (not in the currency list); to confirm with `GET /v1/currencies` on the real account.
- Fees: no fee-payer field in create payout (`fee_paid_by: null` in responses, unexplained); estimate `GET /v1/payout/fee` ("can differ"); blog mentions the dashboard "Withdrawal fee paid by" setting.

### 3. Answer prepared for Harun (German; sent or not not confirmed)
- Points: (1) 2FA mandatory, we need the text key (setup key next to the QR code, not the 6-digit code, not backup codes), via a one-time link, never in chat; (2) stable coin for everything: auto-conversion only in the dashboard, not via API; API has a conversion endpoint, so it would be an extension to talk about separately; (3) USDT BSC vs TRC20: ask which for the first test; (4) wallet whitelist on by default, for real users must be requested off (his decision); (5) 2FA off/on and the 24 h wait.
- Final reply to "must work automatically": quote the blog sentence ("At the moment, this functionality is available only in the dashboard. It is not supported via API.") + the Postman "Conversions" folder; say the API way needs a conversion step before each payout (extension, separate talk), the test with one coin is not affected. No price, no promise, no new work accepted. The user should open the blog link himself before sending (the quote came from an agent).

### 4. What is true now / what is open
- Code: nothing changed today. `merge-main-test` at `d25ba48` (staging has `598add3`; `d25ba48` frontend deploy still pending).
- Account: Harun's only real NOWPayments account; IP 81.17.100.61 already whitelisted; 2FA now ON (his authenticator), **text key not available to us**; balance $0 (USDT BSC). Phase 4 is blocked until the text key (or the QR screenshot, which holds the same key) arrives over a one-time link, a balance is in, and a coin decision is made (USDT TRC20 vs BSC added to the catalog = NEW small work, not agreed).
- **A one-time link tool is NOT ready yet** (the user must choose a way before sending any "I send you a link" message). Never ask for the key / QR in chat.
- Open decisions of the user (not mine): header logo undo (new request), BSC in the catalog, conversion step, fee mode, price/scope for any of it, answer on the new-user rule (10 payouts AND $100).

---

## TO DO AT THE OFFICE (next working day after 31 Dec 2026) - start here

1. `git pull --ff-only` in `GPT-merge-test`; deploy `d25ba48` (frontend) on staging; untick the extra coins.
2. Decide how the text key will reach us (one-time link); then send Harun the reply for 2FA text key (or QR screenshot as the fallback) + the docs references answer + the coin question (TRC20 vs BSC). Check the e-mail inbox for his earlier "login confirmed" mails.
3. When the key and a balance are there: put the four `NOWPAYMENTS_*` values only into ONE server `.env`, restart the backend, create the API key if not yet, whitelist the user's own wallet, tell Claude "values are in" -> Phase 4 (about $1 in the coin that has balance). Check `GET /v1/currencies` for the real USDT code.
4. Phase 3 staging check; Tremendous sandbox fee test; new-user rule change to 10 AND $100 (needs OK); logo question.

### ROMAN URDU
- Harun ne 2FA on kar di, lekin text key nahi mili (shayad sirf QR dikha). 6-digit code aur backup codes nahi chahiye. Key ya to QR ke saath wala text hai, ya QR ki screenshot (wahi key). Einmal-Link ka tareeqa abhi tayyar nahi, chat mein kuch nahi.
- Uska balance USDT **BSC** hai, hamare catalog mein sirf TRC20 hai. 2FA off karne par NOWPayments 24 ghante payout restrict karta hai (docs mein nahi, sirf us ke dialog mein).
- Docs ne tay kiya: 2FA verify zaroori, secret server par chahiye. Ek stable coin se sab coins: auto-conversion sirf dashboard mein, API se nahi; API mein conversion endpoint hai, yani hum bana sakte hain lekin naya kaam (pehle tay nahi). Wallet whitelist default on, asli users ke liye NOWPayments se band karwana padega (Harun ka faisla).
- Harun naraz hai, logo wapas karne ki nayi request bhi hai (aap ka faisla). Kuch code nahi badla.

---

## 1 Jan 2027 (night): conversion built, first REAL test on Harun's account, support answers, bug fixed

### 1. What Harun said (30 Dec - 1 Jan, Discord)
- He is impatient ("others did it in one day", "I want to finish"). He deposited about $9.75 as **USDC on Solana** (not USDT BSC any more) and asked for ONE stable-coin balance that pays out every coin automatically. He pasted an AI text with the flow (conversion via API, wait FINISHED, then payout with `to_amount`), and pasted the 2FA key in Discord (NOT written here; it must be replaced: ask Harun to set 2FA up again after the tests).
- New requests (NOT decided, the user's alone): TRX logo, header logo undo, **export as PDF (not editable)**.
- Harun asked why the key is needed; answered: payouts need a 2FA code, the server builds it from the same key (NOWPayments docs: "automate 2fa by implementing the OTP generation library").

### 2. NOWPayments support (written answers, user asked in the support chat)
- Round 1: converting inside custody and then paying by API is supported; conversion fee 0.5 % on the custody balance; **no 2FA for conversion**; available within minutes; wallet whitelist off = request in the dashboard (Whitelist > "send request"), up to 48 h; "Withdrawal fee paid by" is account level.
- Disable 2FA for payouts: only after a written consent mail from the REGISTRATION e-mail to whitelist@nowpayments.io with the text "I'd like to confirm to disable 2fa for payouts and take all the risks related to it" (up to 2 business days). Harun's decision.
- Round 2: no API for the minimum conversion amount (dashboard only); for withdrawals only the network fee applies (the sentence about a service fee was unclear, probably "no"); errors "like general HTTP responses", no list; "List of payouts" and "Get payout status" endpoints exist (could later resolve `unknown` by searching); **sandbox no longer exists**: test on production with near-minimum amounts in low-fee coins (minimums on https://nowpayments.io/status-page).
- The 12-section interactive guide (netlify) was read: no answers to the open questions; it confirms the payout flow, that payouts need Custody + IP/wallet whitelist + payout verification, payout webhooks exist (`ipn_callback_url`, `x-nowpayments-sig`).

### 3. Code (branch `merge-main-test`, pushed, NOT on main)
- `7bca4b4` **conversion before the payout.** `NOWPAYMENTS_FUNDING_COIN` (server `.env`, optional; here `usdcsol`) names the coin the balance is held in. `cryptoPayout.js` `convertFirst`: converts `usd + 3 %` (buffer, env `NOWPAYMENTS_CONVERSION_BUFFER_PERCENT`, rounded up to cents; covers 0.5 % fee, rate move, network fee) via `POST /v1/conversion` (JWT only), polls up to about 24 s for FINISHED, then creates the payout (`fiat_amount` USD) and verifies it with the 2FA code. A conversion still waiting leaves the row `converting`; Approve again or the job resumes it; it never converts twice (conversion id is stored in `metadata.cryptoPayout.conversion`); REJECTED conversion = `refused`, no payout. Without the env var nothing changes. Client: `createConversion`, `getConversion`. Admin Withdrawals shows "converting the balance first". Tests `backend/tests/phase70-crypto-conversion.test.js`.
- `3c1e8c0` **any 4xx answer from NOWPayments = refusal** (nothing created, `refused`); only no answer / 408 / 5xx stay `unknown`. Reason: the real refusal below had a status outside the old list and the row got stuck in `unknown`.
- Tests: phase 63, 66, 67, 68, 69, 70 and frontend `crypto-payouts` pass (run per file; the 7 files that never exit on this PC are unchanged).

### 4. Server (staging) and account state
- Staging was at `7bca4b4`; **`3c1e8c0` still to deploy**. `.env` has the four `NOWPAYMENTS_*` values plus `NOWPAYMENTS_FUNDING_COIN=usdcsol` (no values here). Staging cron stays off (`DISABLE_CRON_JOBS=true`), so a waiting payout is advanced by clicking Approve again.
- **IPv6 problem:** the server called NOWPayments over IPv6 (`2a02:c207:2284:7054::1`), only the IPv4 was whitelisted: balance / payout calls gave 403 "Invalid IP" (login does not check the IP). Fixed with `NODE_OPTIONS=--dns-result-order=ipv4first` given to pm2 (`NODE_OPTIONS="--dns-result-order=ipv4first" pm2 restart taskmint-staging-backend --update-env && pm2 save`; checked in `/proc/<pid>/environ`). Adding the IPv6 address to the NOWPayments IP whitelist is the backup.
- Account facts: the real currency code for USDC on Solana is `usdcsol` (seen in `GET /v1/currencies`, together with `ltc`, `trx`, `doge`); Litecoin payout minimum 0.0006 LTC. The own test Litecoin address is whitelisted ("Whitelisted"). A request to disable address whitelisting is already sent (banner in the dashboard, up to 48 h).
- **Admin setting changed for the test:** Crypto "Automatic up to" is now **0** (every request waits for the admin), it was 5 (daily cap 10). Decide before go-live. Minimum $1, fee 5 % per coin unchanged. The settings are shared with live (one MongoDB).
- The test user got +1000 coins through Admin > Users > Adjust balance (shows as "Bonus" in the live feed, counts for VIP).

### 5. First REAL test (1 Jan 2027, about 01:35-01:42)
- Test user withdrew 1,500 coins in Litecoin (fee 75, value $1.43) to the whitelisted address. Approve (TXID empty): the conversion ran on the real account: **USDC 9.757162 -> 8.287162 (1.47 USDC), LTC +0.03659**. The first Approve ended in "converting" (24 s window), the second Approve created the payout, which **NOWPayments refused**: "Payouts cannot be initiated because two-step authentication was disabled. Please try again in 2 hours." (Harun toggled 2FA to read the key; this is NOWPayments' security block.) **Nothing was sent** (balances unchanged afterwards, payout history empty).
- The row became `unknown` ("no answer") because of the old status list: fixed by `3c1e8c0`. For this one row, after the waiting time and after checking the dashboard (no payout), it must be marked `refused` once (one-line update of `metadata.cryptoPayout.state` in MongoDB on the server for the one pending crypto row of the test user, state `unknown`), then Approve again: the stored FINISHED conversion is reused, no second conversion.
- Not yet seen at all with a real payout: verify with the 2FA code (key not yet tried: the login test with the key code only checked the HTTP login 200 and the 6-digit code `totp`), FINISHED, TXID, the export row.

### 6. Drafts for Harun (German; the user decides what to send, not confirmed which were sent)
- Status: the conversion worked on his account, the payout is blocked 2 hours by NOWPayments after his 2FA change (nothing sent, balance only converted), I try again after the time. How to turn off the wallet whitelist (request already sent, up to 48 h) and, if he wants, payouts-2FA (mail text above, up to 2 business days), with the risk sentence (no 2FA + no wallet whitelist = anyone with the API key can send to any address). Delay is on NOWPayments' side. Do not say "everything is done": payout + TXID + export are not proven yet; fee mode, TRX logo, header logo, PDF export are open.

### 7. Open items / decisions (the user's alone)
- Fee mode (recipient pays) NOT built; new-user rule: Harun said 10 payouts AND $100 total (default is 10 payouts, dollars off, "either"); logo and PDF requests; per-coin minimum withdrawal in the admin (conversion minimum is unknown, a $1.43 net payout worked, $1 request would not: fee 5 % + 3 % buffer under the likely $1 conversion minimum); buffer too small for tiny BTC / ETH payouts (network fee); NOWPayments balance is only about $8.3 USDC + 0.0366 LTC: Harun must refill before real use (an admin alert for a low balance would be good); if Harun disables payout 2FA the code needs a small change (skip verify when the payout is not waiting for it, make `NOWPAYMENTS_2FA_SECRET` optional); a one-time link tool for secrets is still not ready; ask Harun to replace the 2FA key (it was in Discord).

---

## TO DO AT THE OFFICE (next session, from 1 Jan 2027, after about 03:40 server time) - start here

1. Deploy `3c1e8c0` on staging (`git pull --ff-only origin merge-main-test`, `npm install`, restart backend WITH `NODE_OPTIONS="--dns-result-order=ipv4first" pm2 restart taskmint-staging-backend --update-env && pm2 save`, frontend build is not needed for this commit). Check the Litecoin row in Admin > Withdrawals.
2. Check NOWPayments > Balance > History: no crypto payout exists for the test. Then mark the one `unknown` row `refused` (see 5.), Approve (TXID empty), Approve again after 1-2 minutes until Completed; check the TXID, the row in the export, and that no second conversion appeared.
3. If NOWPayments refuses again, read the message in the row, send it to Claude; do not approve other rows (staging shares the database with live).
4. Then tiny tests per cheap coin (TRX, DOGE; USDC Solana has $8 left), look at conversion minimum errors (raise the minimum withdrawal or the amount), and write down the result.
5. Send Harun the status (section 6) and, when he turns off wallet whitelist / payout 2FA, adjust the code; decide fee mode, new-user rule, logo / TRX / PDF requests with Harun (price is the user's).
6. Phase 4 go-live list: live server env values on ONE server only, `NOWPAYMENTS_FUNDING_COIN`, whitelist the live server IP (IPv4 and IPv6) and switch off the test server, "Automatic up to" decision, balance, replace the 2FA key, merge to `main` only after asking right before.

### ROMAN URDU
- **Ho gaya:** conversion ka code (`7bca4b4`) aur 4xx wala fix (`3c1e8c0`), dono `merge-main-test` par push. Asli account par pehla test: conversion kamyab (1.47 USDC se LTC 0.03659), payout NOWPayments ne 2FA badalne ki wajah se 2 ghante ke liye mana kar di. Paisa nahi gaya.
- **Row "unknown" hui** (bug): fix `3c1e8c0` mein. Us ek row ko server par ek baar "refused" karna hai, phir Approve.
- **Server:** staging par `7bca4b4`; `3c1e8c0` deploy baqi. IPv6 ki wajah se 403 aaya tha; IPv4 flag pm2 ko diya.
- **Admin:** "Automatic up to" abhi 0 hai (pehle 5). Go-live se pehle tay karein.
- **Baqi:** payout ka TXID aur export asli payout se abhi nahi dekha. Harun ko status bhejna, 2FA/whitelist ki email, fee mode, naye user ka rule (10 aur $100), logo/TRX/PDF ke faisle, aur Harun ki 2FA chaabi badalna (wo Discord mein aa gayi thi).

---

## 1 Jan 2027: the questions sent to NOWPayments support (text as drafted; the user pasted it into the support chat, wording there may differ slightly)

**Round 1 (7 questions):**
Subject: Payout API: paying out different coins from a single USDC balance (conversion via API). We integrate the Mass Payouts API (POST /v1/payout with 2FA verify). The custody balance will hold only USDC on Solana; users request payouts in several coins (LTC, BTC, ETH, SOL, TRX, DOGE, USDT TRC20). The blog says auto-conversion for payouts works only in the dashboard, not via API. Questions: 1) Is the flow "POST /v1/conversion (USDC Solana -> payout coin), wait for FINISHED, then POST /v1/payout" officially supported? 2) Exact currency codes for USDC on Solana and USDT on BSC (conversion and payout); which conversion pairs exist? 3) Minimum amounts for a conversion and for a payout per coin, conversion fee and who pays it. 4) Does POST /v1/conversion need only the JWT from /v1/auth or also 2FA; which error codes for too small amount or insufficient balance? 5) How long after FINISHED until the converted balance can be paid out? 6) Payouts need whitelisted wallet addresses but users enter their own: can the wallet whitelist be disabled and how long does it take? 7) Is "Withdrawal Fee Paid By" (Receiver/Sender) account level only or settable per payout via API?
Answers: see section "NOWPayments support" above (round 1).

**Round 2 (5 questions):**
1) Minimum amount for POST /v1/conversion per pair and is there an API call to read it (payout minimum exists via API, conversion minimum only in the dashboard). 2) What exactly is deducted from the balance when we pay out (for example 20 USD in LTC, Withdrawal Fee Paid By Sender vs Receiver); is there a payout service fee on top of the network fee. 3) Which HTTP status and message for (a) payout with insufficient balance in the payout coin, (b) payout below the minimum, (c) conversion below the minimum or insufficient balance. 4) After a network timeout on POST /v1/payout we cannot tell whether it was created: is there a call to find a payout by our unique_external_id (or a list of payouts), and is unique_external_id enforced as unique. 5) Is there a sandbox / test mode for payouts and conversions.
Answers: see round 2 above (no conversion-minimum API; only network fee, service-fee sentence unclear; errors "like general HTTP responses"; List of payouts + Get payout status exist; sandbox gone).

**Also asked and answered (2FA):** disabling 2FA for payouts needs a written consent mail from the registration e-mail to whitelist@nowpayments.io (see above).
**Still not answered by support:** the exact conversion minimum per pair, the exact error text for insufficient balance / below minimum (the real refusal we got on 1 Jan was "Payouts cannot be initiated because two-step authentication was disabled. Please try again in 2 hours."), whether the "service fee" sentence means no service fee.

---

## 1 Jan 2027 (evening): header logo undone, TRX logo, 8th coin USDC (Solana) built; what to check at home

### What Harun asked (Discord, 1 Jan 02:03 and 18:02-18:18)
- "On the website the 8th coin is still missing; the Tron logo is wrong; export as PDF; undo the header logo (it is big and bad now, the change brought nothing)". He later clarified the header logo is still the last one (the designer's "improvement" only made it bigger), and that the Tron logo on the tile is "some random logo, not Tron's". He had already named 8 coins: **bitcoin, litecoin, solana, tron, usdt, usdc, ethereum, dogecoin**.
- The user told him the 2FA / conversion status (German text, the 0.5 % conversion fee, about 0.007 USD on the 1.47 USDC test conversion; the real number is in his NOWPayments conversion history) and asked him for the OTP by e-mail and for the logo file.

### What was done (all on `merge-main-test`, pushed, NOT on main, NOT yet deployed at the time of writing)
- `280e2d2` **Header logo undone:** `git revert` of `a83cd67`, `a7290b4`, `2d87228` (designer's sharper file). Main header is the inline SVG again (old wordmark colour), offerwall header back to the old size, `logo final dark.svg` removed. Landing logo and other logo work untouched. `logo-pixel-paths` test fails, as it already did before (baseline).
- `3f2ef69` then `2ff5e1a` **TRON tile logo:** first my own drawing (wrong), now the real Tron mark (red circle, white facets; path from the CC0 cryptocurrency-icons set) as `TronIcon` in `frontend/src/components/wallet/PayoutOptions.jsx`.
- `4980adb` **8th coin = USDC on Solana** (`usdcsol`, address like Solana, no memo / tag): `COIN_CATALOG` in `backend/services/payouts/cryptoCoins.js`, `CRYPTO_COINS` in `AdminSettings.jsx` (same order; a test keeps both lists equal), own `UsdcIcon` in `PayoutOptions.jsx`. The catalog now has 8 coins: LTC, BTC, ETH, USDT (TRC20), DOGE, TRX, SOL, USDC (Solana); up to 8 can be on. For `usdcsol` payouts the conversion step is skipped when `NOWPAYMENTS_FUNDING_COIN=usdcsol` (same coin; `fundingCoin()` returns null). Tests: phase67 (12), 68, 69, 70, frontend `crypto-payouts` pass; builds ok.
- Not done: **export as PDF** (no PDF library in the project, new work, the user decides; plan in the plan notes: `pdfkit`, PDF next to the CSV), fee mode, new-user rule "10 AND $100", per-coin minimum vs conversion minimum.
- Open question for Harun: is USDT meant as TRC20 (what we have) or another network.

### To check at home (the user does it)
1. Deploy on staging (backend and frontend changed): `cd /var/www/taskmint-staging && git pull --ff-only origin merge-main-test && cd backend && npm install && NODE_OPTIONS="--dns-result-order=ipv4first" pm2 restart taskmint-staging-backend --update-env && pm2 save && cd ../frontend && npm install && npm run build && pm2 restart taskmint-ssl-frontend`. `git log --oneline -1` must show `2ff5e1a` or newer.
2. Wallet: 8 tiles (USDC Solana, TRON with the real logo). Admin > Settings > Crypto: 8 coins, tick USDC. Header in light and dark mode back to the old look.
3. Payout test (still open): deploy includes `3c1e8c0`; check NOWPayments payout history is empty, mark the ONE `unknown` test row `refused` (after looking at it with `find` first), Approve (TXID empty), Approve again after 1-2 minutes. The 2FA key must be the CURRENT one; never write it into a file. Harun was asked to confirm 2FA is on.
4. Harun: send him the updated state (logo undone, TRON logo, USDC as 8th coin) only when the staging check looks right; the PDF export is not built, no date, no price.

### ROMAN URDU
- Header logo wapas kiya (`280e2d2`), TRON ka asli logo laga (`2ff5e1a`), 8th coin USDC (Solana) add hua (`4980adb`). Sab `merge-main-test` par push, staging par deploy ghar se aap karenge.
- PDF export abhi nahi bana (naya library, aap ka faisla). Fee mode, naye user ki "10 aur $100" rule aur payout ka asli test abhi baqi hain.
- Ghar par: deploy command upar, phir wallet (8 tiles), header (light/dark), phir payout test (pehle dashboard mein payout history khali dekhein, "unknown" row ko "refused" karein, phir Approve). 2FA key chat mein ya file mein nahi.

---

## 2 Jan 2027 (00:45-00:55 server time): second real payout try, refused again because of Harun's 2FA switch

### What happened (staging, Harun's real NOWPayments account)
- Staging is on `2ff5e1a` (contains the 4xx fix `3c1e8c0`, checked with `git merge-base --is-ancestor`); backend restarted with `NODE_OPTIONS=--dns-result-order=ipv4first` (`--update-env`, `pm2 save`).
- NOWPayments dashboard Balance > History > Crypto payout: "No transactions yet" (nothing was ever sent). Balances unchanged: USDC Solana about 8.287, LTC 0.03659, total about $9.77.
- The old test row (user `iamitskode`, 1,425 coins, fee 75, Litecoin) was still `unknown`. Set once to `refused` with a one-time server one-liner (`updateOne` on that user's pending withdrawal with state `unknown`, printed `updated 1`). Admin then showed "NOWPayments: refused, nothing was sent (approve to try again)".
- Approve (TXID empty) -> NOWPayments answered: "Payouts cannot be initiated because two-step authentication was disabled. Please try again in **24 hours**." The new code handled it right: message "NOWPayments did not send it", row stays `refused` and pending, no second conversion (the FINISHED conversion stays stored).
- Lesson: the NOWPayments restriction starts again every time the 2FA switch on Harun's account changes (earlier text said 2 hours, now 24 hours). Harun turned 2FA off again on 2 Jan (his login did not work), so the timer most likely restarted. **Nobody should touch the 2FA setting until the payout test is finished.**

### Still proven / not proven
- Proven on the real account: auth, balance over IPv4, conversion (USDC -> LTC), 4xx refusal shown clearly, retry path.
- NOT yet proven: the payout itself, 2FA verify with the text key, FINISHED + TXID, export row, retry without a second conversion.

### Next
1. Harun: leave 2FA exactly as it is (on or off, but no more toggling). If payout 2FA should stay off, the written consent mail from the registration e-mail to NOWPayments is the official way (his decision); then our code needs a small change (skip the verify step, make `NOWPAYMENTS_2FA_SECRET` optional).
2. Retry: about 24 hours after the last switch (ask Harun the exact time), plain Approve on the same row, TXID empty, again after 1-2 minutes until Completed. No server command needed any more.
3. If it still refuses: copy the exact message; do not mark anything by hand unless the dashboard shows no payout.

### ROMAN URDU
- Doosri koshish bhi NOWPayments ne refuse ki (2FA ki wajah se, ab "24 hours"). Paisa nahi gaya, dashboard khali hai. Naya code theek chala: saaf message, row "refused" rahi, conversion dobara nahi hui.
- Harun ne aaj phir 2FA badla, is liye timer shayad dobara shuru hua. Jab tak test khatam na ho 2FA ko na chhere. Kam az kam 24 ghante baad wohi row dobara Approve.
