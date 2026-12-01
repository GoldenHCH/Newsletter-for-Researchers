# Claude Connectors Directory submission: Afterword

Drafted 2026-11-05. Submit at https://claude.ai/directory/manage → **Submit new** → **MCP connector**. You need any paid Claude plan to submit.
Sources: [Submit a connector](https://claude.com/docs/connectors/building/submission), [review checklist](https://claude.com/docs/connectors/building/review-criteria.md), [Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy).

After you submit, an automated policy scan runs. If it passes, Afterword is listed as a **Community** connector by default. A human review is only for some submissions. Escalations go to mcp-review@anthropic.com.

---

## Fix before submitting

Already fine: Streamable HTTP at `https://afterword.fyi/mcp`, OAuth 2.0 with PKCE S256, dynamic registration plus client ID metadata documents, `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` both published, all six tools with a `title` and a read/write hint, tool names under 64 characters, specific error messages (rate limit, unavailable, sign-in needed), and a privacy page at /privacy that covers collection, retention, sharing and contact.

1. **Reviewers can't sign in: built, not yet switched on.** Sign-in sends a code to an email address, so a reviewer couldn't get into a test account without reading its inbox, and the portal requires "credentials for a fully populated account". The fix is a reviewer account (Firebase uid `directory-reviewer`) that signs in on the connector's email-code form with a fixed code. While `REVIEWER_EMAIL`, `REVIEWER_CODE` and `FIREBASE_WEB_API_KEY` are set on Vercel, that one address gets no email and takes the fixed code instead (`src/reviewer.js`). The account is seeded with 4 open notes (stuck, working on, two questions) and 4 saved Library papers, so `get_work_context`, `search_library` and `find_papers` with `item_id` all return real data. To switch it on, follow "Directory reviewer account" in `docs/build/go-live.md`. Unset the variables after the review and the shortcut is gone, along with every connection the account made.
2. **`record_work` saves notes without asking: fixed on branch `claude-intern/record-work-ask-first` (2026-11-05), not yet deployed.** The old wording ("without waiting to be asked", "even if they didn't ask you to save anything") ran into policy 1E ("must not collect extraneous conversation data") and 1G ("must not persistently store or use conversation content to build user profiles"). The new wording has Claude offer once and call `record_work` only if the user agrees or asks. Deploy it before submitting, because the portal syncs tool descriptions from the live server.
3. **The privacy page's processors: fixed in the build, 2026-12-01.** The page is built from the deployment's own settings (`scripts/build-site.js`, `renderPrivacyPage` in `src/accountPages.js`). With production's settings it now names Google (Firebase and Google Cloud), Paperclip and PostHog next to Neon, OpenAI, OpenAlex, Resend and Vercel, and says an assistant's search phrase goes to Paperclip first and to OpenAlex only if Paperclip fails. Before submitting, open https://afterword.fyi/privacy and check that all three are listed: they appear only once this change is deployed.
4. **There's no icon.** `public/` has only `connect-qr.svg`. The portal needs an icon. A square SVG or PNG of the Afterword wordmark or monogram works (see DESIGN.md).
5. **Nice to have:** add `openWorldHint: true` to `find_papers` (`api/mcp.js:134`), because its search phrase goes to Paperclip or OpenAlex, outside services. It isn't required, but it's accurate.

Your validation gate says no new building before Nov 16. Items 1, 2 and 5 are code changes, so whether they count is your call. Items 3 and 4 aren't features.

---

## Portal answers, step by step

### 1. Connection
- Server URL: `https://afterword.fyi/mcp`
- Users connect to different URLs: **No** (single URL)

### 2. Tools
These sync from the server. What reviewers will see:

| Tool | Title | Annotation | Needs sign-in |
|---|---|---|---|
| find_papers | Find papers | readOnlyHint | No (an account adds `item_id`) |
| record_work | Save a note about the user's work | destructiveHint: false | Yes |
| get_work_context | What the user is working on | readOnlyHint | Yes |
| resolve_work | Mark a note resolved | destructiveHint: false | Yes |
| forget_work | Delete notes | destructiveHint: true | Yes |
| search_library | Search the user's saved Library | readOnlyHint | Yes |

### 3. Listing

**Server name (≤100):**
> Afterword

**One-liner (≤200), 104 characters:**
> Tell Claude what you're researching and it finds recent papers that bear on it, with why each one helps.

**Description (≤2,000), about 1,310 characters:**
> Afterword finds research papers for the problem you're working on, from inside Claude.
>
> Describe what you're working on, a problem you're stuck on, a method question or a topic, and Claude searches Afterword's paper search, which uses the Paperclip index of research papers with OpenAlex as its backup, for papers published in the last three years. Each result comes back with its title, authors, year, DOI link and the start of its abstract, and Claude explains how each paper bears on your problem. Because the papers come from a real index, every citation is a real paper you can open.
>
> Paper search works without an account. Connect an Afterword account to go further:
> • When you say so, Claude saves short notes about what you're working on, where you're stuck and your open questions, so it can search on them later.
> • See your open notes, mark one resolved when you've solved it, or delete them.
> • Search your Afterword Library: the papers you saved from your weekly briefings.
>
> Claude writes each note itself; no chat text is sent to Afterword. Notes are private to you and kept until you delete them, one by one, on your account page or in the Afterword app. Only the short search phrase Claude writes goes to those indexes, never your email address.
>
> Afterword covers every field OpenAlex indexes, from machine learning to the humanities.

Check before pasting: the last line was written when every search went to OpenAlex. Searches now go to Paperclip first, and its coverage by field hasn't been checked. Keep the line only if Paperclip covers the humanities too; otherwise cut it.

**Categories (1 to 5):** Research; Education; Productivity. Use the portal's closest names.
**Documentation URL:** `https://afterword.fyi/connect`. This covers setup for Claude web, Desktop, mobile and Claude Code, and ChatGPT. A short "How it works and troubleshooting" section would cover policy 3C's "how users can troubleshoot issues".
**Privacy policy URL:** `https://afterword.fyi/privacy`
**Support contact:** `hello@afterword.fyi`
**Icon:** see fix 4.
**Slug:** `afterword`. This is permanent once published.

### 4. Use cases

**Primary use cases:**
1. Find recent papers on a research problem without leaving Claude.
2. Keep a running list of what you're working on and stuck on, so later searches start from it.
3. Look up what you already saved on a topic before reading something new.

**What users need first:** nothing for paper search. Saving notes and searching the Library need an Afterword account, which you create by entering your email and the code it receives during the connect flow.
**Reads or writes:** both. It reads papers, notes and the Library. It writes notes (create, resolve, delete).

**Example prompts** (at least 3 required, covering different tools):
1. "I'm stuck on measuring intercoder reliability for qualitative interview coding. Find recent papers that could help." (`find_papers`)
2. "What am I working on in Afterword? Find papers for the item I'm stuck on." (`get_work_context`, then `find_papers` with `item_id`)
3. "What did I save about intercoder reliability?" (`search_library`)
4. "Save a note: I'm working on a grant aim about low-resource speech recognition." (`record_work`)
5. "I solved the sampling-bias question; mark it resolved." (`resolve_work`)

### 5. Company
- Company name: Afterword
- Website: https://afterword.fyi
- Primary contact: Golden Huang, hello@afterword.fyi, or your own address if you'd rather get review mail there

### 6. Authentication
- Authentication requirement: **Required when the server asks**. `find_papers` works signed out, and the other five tools return a sign-in challenge.
- Method: OAuth 2.0 with dynamic client registration and client ID metadata documents, PKCE S256 required. Leave the Anthropic-held client ID/secret empty, because Claude registers itself.
- Redirects: the server accepts any client's registered redirect, including `https://claude.ai/api/mcp/auth_callback` and Claude Code's loopback ports.

### 7. Data handling
- API: **your own** (afterword.fyi), plus Paperclip and OpenAlex, third-party paper indexes you don't control, for paper search and metadata.
- Personal health data: **No**
- Sponsored content: **No**

### 8. Test and launch

**Reviewer access instructions** (paste with the real address and code in place of the placeholders; they are the `REVIEWER_EMAIL` and `REVIEWER_CODE` values on Vercel and appear nowhere in the repo):
> 1. In Claude, add the connector `https://afterword.fyi/mcp` (Customize → Connectors → Add custom connector).
> 2. Try prompt 1 above before signing in: find_papers works without an account.
> 3. Use a tool that needs an account (e.g. prompt 2), and choose Connect when Claude asks. Afterword's sign-in page opens. Choose **Use an email code instead** (not Google). Enter `<reviewer email>` and choose **Email me a code**. No email is sent to this address. In the 6-digit code box, enter `<code>` and choose **Sign in**. On the next page choose **Continue as r•••@…** to approve the connection.
> 4. The account has 4 open notes (one stuck, one working on, two questions) and 4 papers saved to its Library. Try "What am I working on in Afterword? Find papers for the item I'm stuck on." (`get_work_context`, then `find_papers` with `item_id`), "What did I save about intercoder reliability?" or "…about Mamba?" (`search_library`), then prompts 4 and 5 (`record_work`, `resolve_work`) and "Delete the note about Mamba" (`forget_work`).
> 5. Rate limits: 10 paper searches an hour per account. If you hit them, the tool says so and when to retry. Ten wrong codes in a day lock the sign-in for that day.

Confirm you've run every tool as a custom connector in Claude. Run all six from one chat with the reviewer account before submitting, then re-run the seed (`yarn reviewer:seed`, see the runbook) so the reviewer starts from the same 4 notes and 4 Library papers.

### 9. Compliance
All seven acknowledgments: directory guidelines, first-party API use, financial transactions (none), AI media generation (none), prompt injection, conversation data collection (notes are saved only when the user asks or agrees; see fix 2), public documentation.

### 10. Review and submit
Read the portal's quality warnings before you send. Short answers get flagged and passed to reviewers.
