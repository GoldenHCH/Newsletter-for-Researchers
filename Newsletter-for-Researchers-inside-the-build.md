# Newsletter-for-Researchers: inside the build

### 1. Summary

- The extract holds 17 session sections for Afterword, a weekly reading briefing for SIGDOC 2026 authors that runs as static pages plus `/api` functions on Vercel, with most of the work split across parallel Claude Code sessions for the author pages, the sign-up flow and the card scan route ([1], ea3b52e2; [1], 4ec2c315).
- The sign-up session spent most of its time finding out where Neon Auth sends sign-in codes, and the candidate challenged the agent's request method before the sender was identified as Neon's shared address ([150], 4ec2c315; [168], 4ec2c315).
- The candidate changed direction several times: they reversed the agent's "leave Neon Auth off" advice ([110], 37e225ac; [114], 37e225ac), cut paper pages, search and the weekly email from the launch ([26], 3fec1d9e), and chose to keep the sign-up form and rewrite its copy ([79], fe8dbea0; [80], fe8dbea0).
- The candidate directed production work, including migrations and pushes to `main`, and the agent carried them out, including inserting and then deleting test rows in the production `scans` table ([98], a90a800e; [108], a90a800e; [185], 37e225ac).
- The agent corrected itself in places: it said sign-up was not yet proven on a real phone ([208], 4ec2c315), and it re-checked a claim that had been based on a stale snapshot of `main` after the candidate pointed it out ([13], 3fec1d9e; [20], 3fec1d9e).

### 2. Follow-up Questions

1. The Neon console test email arrived through Resend, but real sign-in codes did not. What did you check before deciding the webhook route was needed, and how did you confirm that Neon was using the shared sender? ([135], 4ec2c315; [143], 4ec2c315; [169], 4ec2c315)
2. The sign-up PR was described as "Not tested yet" on a real phone. What happened when you tried the sign-up flow on a phone with a real university address? ([208], 4ec2c315; [124], a90a800e)
3. You cut paper pages, search and the weekly email, but kept the sign-up form after the agent asked whether to keep it. How did you weigh the copy "Three new papers matched to your work, every Monday" against the fact that the weekly send was not yet built? ([26], 3fec1d9e; [28], 3fec1d9e; [80], fe8dbea0)
4. Several steps ran against the production Neon database, including migrations, a test scan and a commit pushed to `main`. The agent noted that development and production use different endpoints. What was the reasoning for testing against production directly? ([102], a90a800e; [117], a90a800e; [185], 37e225ac)
5. You asked the agent to switch the picks pipeline to OpenAI, citing credits, and the agent described the output as checked against the abstracts. How do you plan to confirm that each "why" line is supported by its abstract before the other authors see it? ([98], fe8dbea0; [93], fe8dbea0; [106], fe8dbea0)

### 3. Timeline

The first session (ea3b52e2) was given a brief to build the `/a/<slug>` author pages for the 98 authors in `slugs.json` and to open a PR without merging it ([1], ea3b52e2). The agent flagged that Google served a different font file size from the one the plan listed ([20], ea3b52e2), ran checks on a Vercel preview ([56], ea3b52e2), and reported that the tests and PR checks passed ([77], ea3b52e2). When an accounts session announced that "Get next week's" should start an email-code sign-up, the agent kept the mailto stand-in and explained the conflict instead of changing the page ([79], ea3b52e2).

A second session (4ec2c315) was briefed to verify that Neon Auth could send 6-digit codes through Resend before any UI work, and to stop and report if it could not ([1], 4ec2c315). The agent first found that afterword.fyi was not yet in Resend ([14], 4ec2c315), and later reported that the domain was verified ([81], 4ec2c315). The candidate asked whether to create a second Resend account, and the agent said to reuse the existing one with a key restricted to the new domain ([116], 4ec2c315; [119], 4ec2c315). The SMTP debugging went through several rounds. The agent said Neon's config still read `shared` ([143], 4ec2c315). The candidate challenged the request method ([150], 4ec2c315), and the agent answered that a 200 response does not prove an email was sent, then confirmed that Neon did create codes ([151], 4ec2c315; [153], 4ec2c315). A curl test ran with the placeholder address still in it, and the agent noted that ([157], 4ec2c315). The candidate then reported that codes were arriving, and said the codes triggered from the Neon console came from codes@afterword.fyi ([168], 4ec2c315). The agent concluded that Neon uses the SMTP settings only for its test button and proposed a webhook route instead ([169], 4ec2c315). The candidate asked which Vercel environment-variable type to use, and the agent said Secret ([177], 4ec2c315; [178], 4ec2c315). The PR was opened with the sign-up flow, and the agent wrote that a real-phone sign-up had not been tested. It also listed that the `scans` table did not exist in the Neon database ([208], 4ec2c315).

In a third session (041ba00e), after context compaction, the agent restated the eng-review decision to use Vercel, Supabase and Resend ([9], 041ba00e). The candidate said they would buy the domain and create the Vercel project in the dashboard themselves ([15], 041ba00e), and the agent gave the setup steps, including setting the output directory to `public` so the repo root is not served ([16], 041ba00e). The agent then wrote a fix for the repo-root exposure ([34], 041ba00e). The same content appears again in 21f642ad and 37e225ac, so the extract repeats it under three session IDs.

In 21f642ad, the agent reviewed PR #1 and reported that it "is close, but it isn't ready to merge" because the card script crashed on a real author name ([66], 21f642ad). The candidate asked for a fix on the PR branch, and the agent completed it ([68], 21f642ad). The candidate then asked for a new Supabase project for the scan route ([87], 21f642ad), and the agent created it after a $0 quote ([95], 21f642ad). When the candidate asked whether to use a different database provider, the agent recommended Neon through the Vercel Marketplace ([108], 21f642ad; [109], 21f642ad). The candidate then asked whether the Vadens project could be moved instead, and the agent said that was the most work and put a working product at risk ([110], 21f642ad; [111], 21f642ad). The same content continues in 37e225ac. There, the candidate asked whether to enable Neon Auth, the agent said no, and the candidate then said auth should stay so there is a way to collect money ([110], 37e225ac; [111], 37e225ac; [114], 37e225ac). The agent ran the scan route against production, reported that it logged one row and deleted it ([137], 37e225ac), and later deleted two test rows it had created ([185], 37e225ac). A follow-up PR made the scan route count only GET requests, and the agent checked the merged result on production ([195], 37e225ac).

A long planning session (27c31bff) began with a status brief on the Research Digest v0, which the agent said it could not confirm had ever produced a digest ([13], 27c31bff). The candidate then pointed at AlphaSignal ([14], 27c31bff) and proposed an AI-only focus with live personalization ([34], 27c31bff). Codex challenged that premise, and the candidate revised it to mixed sources ([56], 27c31bff; [58], 27c31bff). The design doc went through an automated spec review that ended at the round cap ([112], 27c31bff). During the eng review, Codex flagged that a "Fail the whole batch" design does not roll back state ([188], 27c31bff). The candidate's SIGDOC direction was recorded in the design review as a page for each author ([242], 27c31bff). The agent later recorded its own date error, saying it had told the user that Nov 3 was a Monday when Codex caught that it was a Tuesday ([729], 27c31bff). The candidate then asked the agent to commit the docs to `main` and push them so a cloud session could read them ([479], 27c31bff; [484], 27c31bff).

Another session (3fec1d9e) started with "what is left to be built?" ([1], 3fec1d9e). When the candidate said sign-up and login were already built ([13], 3fec1d9e), the agent first answered from a snapshot of `main` taken before PRs #2 to #4 merged, then re-checked and corrected itself ([20], 3fec1d9e). The candidate then narrowed the launch goal to a scan that leads to a page with three papers and short summaries, and said paper pages and search were not needed ([26], 3fec1d9e). The agent asked for a decision on the sign-up form ([28], 3fec1d9e). The candidate then asked to work on one author's page by hand first ([29], 3fec1d9e), and the agent wrote three picks to `recs.json` ([39], 3fec1d9e). The candidate moved the discussion to a new session ([54], 3fec1d9e). The session with the same name in fe8dbea0 has duplicated content from 3fec1d9e up to that point.

A status session (a0c33fb9) checked all worktrees and reported that 47 of the 48 papers still had no reading picks ([26], a0c33fb9). It also noted that the on-page text promised five papers while the section showed three ([26], a0c33fb9). When asked for a card to test, the agent made a test card and wrote that it had not scanned it ([39], a0c33fb9), and warned that each scan adds a row to the production `scans` table ([39], a0c33fb9). A short session (a62b351a) was asked to "run inside the build". The agent ran `npm run build` and said it had not started `npm start`, because that would run the full pipeline and call paid APIs ([8], a62b351a).

A decision session (a90a800e) was briefed to talk through whether accounts should ship that week, with no feature code and no commit or push without asking ([1], a90a800e). The agent recommended not building login that week ([12], a90a800e). The extract records that the agent asked the candidate questions, but not the answers ([11], a90a800e). The agent then restated the outcome as email-code accounts with no paid tier and a hosted-form fallback ([16], a90a800e). The candidate asked it to commit the working tree ([44], a90a800e). The agent committed the docs unpushed and explained that it had not made a branch because sessions share the checkout ([48], a90a800e). Later, the candidate asked for a rebase and push to `main`, and the agent pushed `60368ed` ([87], a90a800e; [92], a90a800e). The agent recommended raising the webhook timeout from 5 to 10 seconds ([76], a90a800e). The candidate then asked for migrations to run against production, and the agent noted that the dev and prod endpoints differ ([98], a90a800e; [102], a90a800e). The agent ran the migration and listed the account tables ([117], a90a800e). Asked whether auth was done, the agent said it was built and deployed but not proven end to end ([124], a90a800e).

A workflow session (cf8e2428) asked how to find relevant papers for each researcher ([1], cf8e2428). The agent explained that papers are not found per researcher on demand and that a briefing is pre-generated for each proceedings paper ([9], cf8e2428). The candidate asked how to find other papers by the same author ([10], cf8e2428), and the agent said name matching is not enough and proposed using OpenAlex author IDs ([13], cf8e2428).

The last substantial session (fe8dbea0) picked up the single-author prototype. The agent had made no changes at that point ([59], fe8dbea0). The candidate asked how to sign up and asked for a reason for each suggested paper ([65], fe8dbea0). The agent explained that the "For your next steps" lines are suggestions, not claims from the papers ([74], fe8dbea0). The candidate asked for the same information on all pages and then said "Let's not code yet, just talk how to do it first" ([75], fe8dbea0). They then decided to skip visuals ([77], fe8dbea0) and to keep the sign-up form ([79], fe8dbea0). The agent proposed new copy, and the candidate approved it ([80], fe8dbea0; [81], fe8dbea0). The candidate planned to add both OpenAI and Anthropic keys to `.env`, and the agent said it would not read or print the key values ([92], fe8dbea0; [93], fe8dbea0). The candidate asked why two providers were needed ([94], fe8dbea0). The agent said only Anthropic was needed ([95], fe8dbea0). The candidate then asked to use OpenAI and asked which agent SDK the agent used ([96], fe8dbea0). The agent answered that the repo does not use an agent SDK ([97], fe8dbea0). The candidate said the reason was that their Claude credits were gone ([98], fe8dbea0). The agent then wrote an OpenAI version of the script, which "saves nothing unless every checked paper passes" ([106], fe8dbea0). The extract ends at a wrap-up call with no test results shown ([114], fe8dbea0).

The five Codex sections (01a15534 through 01a155f1) contain only tool-call events and no readable content ([1], 01a15534).

### 4. Receipts

- **[1]** (claude-code, ea3b52e2): "Build the static author pages at afterword.fyi/a/<slug> for the 98 SIGDOC 2026 authors in slugs.json, and open a PR against main. Don't merge it."
- **[20]** (claude-code, ea3b52e2): "Font is in (note: Google serves a 21,488-byte latin 600 file today, not 26,188 — I'll flag it)."
- **[56]** (claude-code, ea3b52e2): "Preview deploy verified (200 pages, 404 unknown, 410 removed, repo root not served)."
- **[77]** (claude-code, ea3b52e2): "`npm test` passes (62 tests, plus 1 live-OpenAlex test that was already skipped), and both PR checks are green."
- **[79]** (claude-code, ea3b52e2): "That conflicts with the mailto stand-in you picked for this PR, so I haven't changed the page."
- **[1]** (claude-code, 4ec2c315): "If that can't be made to work, stop and report: cut 4 (hosted form) applies early."
- **[1]** (claude-code, 4ec2c315): "Don't commit or push without asking Golden."
- **[14]** (claude-code, 4ec2c315): "afterword.fyi isn't in Resend yet; only rideveylo.com is."
- **[81]** (claude-code, 4ec2c315): "afterword.fyi is verified in Resend: DKIM, SPF and the return path all pass."
- **[116]** (claude-code, 4ec2c315): "I already have resend for veylo, should I create a new resend account or what?"
- **[119]** (claude-code, 4ec2c315): "Use the Resend account you already have."
- **[85]** (claude-code, 4ec2c315): "Now a smoke test of `/api/signup` against the real Neon Auth and the real database."
- **[125]** (claude-code, 4ec2c315): "the database this site uses still has Neon Auth's email provider set to `shared`."
- **[135]** (claude-code, 4ec2c315): "Yeah, I received the test email. Are you looking at the right place?"
- **[143]** (claude-code, 4ec2c315): "Neon Auth's own config, which the sign-in service reads, still says `shared` with no SMTP host."
- **[150]** (claude-code, 4ec2c315): "then you're probably not requesting that correctly"
- **[151]** (claude-code, 4ec2c315): "so a 200 doesn't prove an email went out."
- **[153]** (claude-code, 4ec2c315): "My requests are going through correctly. Each one created a sign-in code in Neon:"
- **[157]** (claude-code, 4ec2c315): "That ran with the placeholder still in it"
- **[162]** (claude-code, 4ec2c315): "It isn't in Resend's log, so it didn't go out through Resend."
- **[168]** (claude-code, 4ec2c315): "auth@mail.myneon.app, but the ones I triggered from neon is from codes@afterword.fyi"
- **[169]** (claude-code, 4ec2c315): "That settles it. Neon uses your SMTP settings only for its test button."
- **[177]** (claude-code, 4ec2c315): "do I choose secret or config?"
- **[178]** (claude-code, 4ec2c315): "Choose **Secret**."
- **[208]** (claude-code, 4ec2c315): "a full sign-up on a real phone, which is what "done" means for this task."
- **[208]** (claude-code, 4ec2c315): "The `scans` table doesn't exist in the Neon database."
- **[9]** (claude-code, 041ba00e): "Yes. In the eng review (D6 = A) you chose **Vercel + Supabase + Resend**"
- **[15]** (claude-code, 041ba00e): "I'll buy the domain and create the Vercel project myself in the dashboard."
- **[16]** (claude-code, 041ba00e): "This setting keeps the repo root from being served."
- **[34]** (claude-code, 041ba00e): "The fix is written, two files, nothing committed yet."
- **[66]** (claude-code, 21f642ad): "is close, but it isn't ready to merge."
- **[66]** (claude-code, 21f642ad): "With the real author list, `npm run cards` crashes."
- **[68]** (claude-code, 21f642ad): "Yes. On the PR branch: allow a 10pt name and shrink the headline to match on that card"
- **[87]** (claude-code, 21f642ad): "Then start on the /c/ scan route: a new Supabase project for Afterword"
- **[95]** (claude-code, 21f642ad): "The quote for the new Supabase project is $0/month, so it adds nothing to your bill."
- **[108]** (claude-code, 21f642ad): "can we use another database provider?"
- **[109]** (claude-code, 21f642ad): "Yes. I'd use **Neon Postgres, added through the Vercel Marketplace**."
- **[110]** (claude-code, 21f642ad): "or can we change the database for vadens?"
- **[111]** (claude-code, 21f642ad): "Yes, but it's the most work of the three options and puts a working product at risk."
- **[110]** (claude-code, 37e225ac): "Should I also enable neon auth?"
- **[111]** (claude-code, 37e225ac): "No, leave Neon Auth off."
- **[114]** (claude-code, 37e225ac): "Let's still have auth, so there's a way to collect money from people."
- **[137]** (claude-code, 37e225ac): "The route works end to end against production:"
- **[185]** (claude-code, 37e225ac): "Deleting them so they don't count as real scans:"
- **[195]** (claude-code, 37e225ac): "merged as PR #5"
- **[13]** (claude-code, 27c31bff): "**Research Digest is a working v0 that runs locally, but I couldn't confirm it has ever produced a digest.**"
- **[1]** (claude-code, 27c31bff): "give me a brief of where the product stand right now"
- **[14]** (claude-code, 27c31bff): "take a look at this https://alphasignal.ai/. Very similar to what we are thinking"
- **[34]** (claude-code, 27c31bff): "I think we should also focus on AI only, But its also personalized when it comes to the exact topic within AI."
- **[56]** (claude-code, 27c31bff): "I think we might be able to find all of their abstracts and present what our shit does on their abstract to them at the conference."
- **[58]** (claude-code, 27c31bff): "Premise #2 is revised to **mixed sources**"
- **[112]** (claude-code, 27c31bff): "Quality score went 6 → 8 → 8."
- **[188]** (claude-code, 27c31bff): ""Fail the whole batch" does not provide rollback."
- **[242]** (claude-code, 27c31bff): "I want a personalized qr code/landing page for every people that published at SIGDOC 2026"
- **[729]** (claude-code, 27c31bff): "I told the user Nov 3 was a Monday and Oct 30 a Thursday; Codex caught it."
- **[437]** (claude-code, 27c31bff): "November 3 and 10, 2026 (plan:1674) are Tuesdays."
- **[479]** (claude-code, 27c31bff): "Commit the plan doc, DESIGN.md, CLAUDE.md and TODOS.md changes on main with a clear message."
- **[484]** (claude-code, 27c31bff): "Push main to origin so the cloud card session can read the plan and DESIGN.md."
- **[490]** (claude-code, 27c31bff): "main is now on GitHub (`b85d464..fdc1680`)"
- **[1]** (claude-code, 3fec1d9e): "what is left to be built?"
- **[13]** (claude-code, 3fec1d9e): "signup/login and auth has been built"
- **[20]** (claude-code, 3fec1d9e): "You're right, sorry. My first look used a snapshot of `main` taken before PRs #2–#4 merged."
- **[26]** (claude-code, 3fec1d9e): "I don't need the paper pages or searching for papers."
- **[28]** (claude-code, 3fec1d9e): "One decision is yours: the sign-up form on the author page."
- **[29]** (claude-code, 3fec1d9e): "let's work on one author's page somewhat manually so we have a better idea of how to build the rest"
- **[39]** (claude-code, 3fec1d9e): "Now I'll write the three picks to `recs.json`, keyed by DOI so the other authors can slot in the same way."
- **[54]** (claude-code, 3fec1d9e): "let's talk about it in a new session"
- **[26]** (claude-code, a0c33fb9): "The larger problem is that 47 of the 48 papers still have no reading picks."
- **[26]** (claude-code, a0c33fb9): "The "on its way" text promises five papers, but the section shows three."
- **[39]** (claude-code, a0c33fb9): "I haven't scanned it myself."
- **[39]** (claude-code, a0c33fb9): "each scan adds a row to the production `scans` table."
- **[8]** (claude-code, a62b351a): "I ran the project build with `npm run build`."
- **[8]** (claude-code, a62b351a): "I did not start the main app with `npm start`."
- **[1]** (claude-code, a90a800e): "Don't write feature code here, and don't commit or push without asking."
- **[11]** (claude-code, a90a800e): "tool_use: AskUserQuestion"
- **[12]** (claude-code, a90a800e): "accounts don't give you this, and might weaken it."
- **[16]** (claude-code, a90a800e): "Decided: email-code accounts, no paid tier, sign-up replaces the subscribe flow, and a hosted form is the fallback at the checkpoint."
- **[44]** (claude-code, a90a800e): "Commit the working tree changes with a sensible message."
- **[48]** (claude-code, a90a800e): "I didn't make a separate branch because other sessions share this checkout"
- **[76]** (claude-code, a90a800e): "raise **Timeout** from 5 to **10** seconds, the maximum."
- **[87]** (claude-code, a90a800e): "Rebase local commit 4270f05 onto origin/main and push it to main."
- **[92]** (claude-code, a90a800e): "I pushed the plan-doc commit to `main` as `60368ed`."
- **[98]** (claude-code, a90a800e): "Run migration 001_scans.sql against the production Neon database and verify a /c/ scan logs a row."
- **[102]** (claude-code, a90a800e): "so my earlier check only covered the development branch."
- **[108]** (claude-code, a90a800e): "Run 002_accounts.sql against the production Neon database and confirm the tables exist."
- **[117]** (claude-code, a90a800e): "**Tables:** `accounts`, `follows`, `send_log` and `scans`."
- **[124]** (claude-code, a90a800e): "It's built and deployed, but not yet proven to work end to end."
- **[1]** (claude-code, cf8e2428): "what's the process or workflow to find relevant papers for a researcher for the SIGDOC launch?"
- **[9]** (claude-code, cf8e2428): "Papers aren't found per researcher on demand."
- **[10]** (claude-code, cf8e2428): "Can we also figure out a way to find out other papers the author has published?"
- **[13]** (claude-code, cf8e2428): "Searching OpenAlex by name would pull in other people's papers, so the author's ID has to come first."
- **[59]** (claude-code, fe8dbea0): "I've changed nothing here."
- **[65]** (claude-code, fe8dbea0): "yeah, it looks good, and it seems really related to what I did in the abstract but how do I sign up?"
- **[65]** (claude-code, fe8dbea0): "Also, can you also add why you suggest those papers?"
- **[74]** (claude-code, fe8dbea0): "The form posts to `/api/signup`, so I can't try it from this local preview."
- **[74]** (claude-code, fe8dbea0): "the "For your next steps" lines are my suggestions, not claims from the papers."
- **[75]** (claude-code, fe8dbea0): "I think it would be helpful to add that info to all the pages."
- **[75]** (claude-code, fe8dbea0): "Let's not code yet, just talk how to do it first"
- **[77]** (claude-code, fe8dbea0): "let's skip visuals in this sprint"
- **[77]** (claude-code, fe8dbea0): "I want it to be obvious to the user on why they should go read a paper."
- **[79]** (claude-code, fe8dbea0): "let's keep it"
- **[80]** (claude-code, fe8dbea0): "Three new papers matched to your work, every Monday at 8am Central, starting Nov 2."
- **[92]** (claude-code, fe8dbea0): "Continue once I say they're there."
- **[93]** (claude-code, fe8dbea0): "I won't read or print the key values."
- **[94]** (claude-code, fe8dbea0): "why do we need two AI providers?"
- **[95]** (claude-code, fe8dbea0): "So you only need `ANTHROPIC_API_KEY` in `.env`. Want me to go that way?"
- **[96]** (claude-code, fe8dbea0): "can we skip anthropic and use openai? and what agent sdk are you using?"
- **[97]** (claude-code, fe8dbea0): "the repo doesn't use an agent SDK."
- **[98]** (claude-code, fe8dbea0): "yeah, let's use openai, for some reasons, my claude credits are all gone"
- **[106]** (claude-code, fe8dbea0): "It saves nothing unless every checked paper passes."
- **[114]** (claude-code, fe8dbea0): "[114] tool_use: mcp__ccd_turn__wrap_up"
- **[1]** (codex, 01a15534): "[1] tool_use: exec"

---

*Generated by Inside the Build 0.1.0-beta.1 on 2026-10-21T03:47:16.781Z.*
*Sessions: 17 read, 2 skipped (2 with no extractable signal). Produced by claude-code 2.1.299, 2.1.304; codex 0.163.0.*
*Extract: 344.9 KB from 49.5 MB raw (0.7%). Last session activity: 2026-10-21T03:37:04.320Z.*
