# Claude Connectors Directory submission: Afterword

Drafted 2026-11-05. Submit at https://claude.ai/directory/manage → **Submit new** → **MCP connector**. You need any paid Claude plan to submit.
Sources: [Submit a connector](https://claude.com/docs/connectors/building/submission), [review checklist](https://claude.com/docs/connectors/building/review-criteria.md), [Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy).

After you submit, an automated policy scan runs. If it passes, Afterword is listed as a **Community** connector by default. A human review is only for some submissions. Escalations go to mcp-review@anthropic.com.

---

## Fix before submitting

Already fine: Streamable HTTP at `https://afterword.fyi/account/mcp` (the address that asks for sign-in when the connector is added; decided 2026-12-01), OAuth 2.0 with PKCE S256, dynamic registration plus client ID metadata documents, `/.well-known/oauth-protected-resource/account/mcp` and `/.well-known/oauth-authorization-server` both published, all seven tools with a `title` and a read/write hint, tool names under 64 characters, specific error messages (rate limit, unavailable, sign-in needed), and a privacy page at /privacy that covers collection, retention, sharing and contact.

1. **Reviewers can't sign in: fixed and switched on, 2026-12-01.** The three variables are set in production and the account is seeded. Still to do: walk the flow once as the reviewer. Sign-in sends a code to an email address, so a reviewer couldn't get into a test account without reading its inbox, and the portal requires "credentials for a fully populated account". The fix is a reviewer account (Firebase uid `directory-reviewer`) that signs in on the connector's email-code form with a fixed code. While `REVIEWER_EMAIL`, `REVIEWER_CODE` and `FIREBASE_WEB_API_KEY` are set on Vercel, that one address gets no email and takes the fixed code instead (`src/reviewer.js`). The account is seeded with 4 open notes (stuck, working on, two questions) and 4 saved Library papers, so `get_work_context`, `search_library` and `find_papers` with `item_id` all return real data. To switch it on, follow "Directory reviewer account" in `docs/build/go-live.md`. Unset the variables after the review and the shortcut is gone, along with every connection the account made.
2. **`record_work` saves notes without asking: fixed and live.** The tool description on the live server now has Claude offer once and call `record_work` only if the user agrees or asks (policies 1E and 1G).
3. **The privacy page's processors: fixed in the build, 2026-12-01.** The page is built from the deployment's own settings (`scripts/build-site.js`, `renderPrivacyPage` in `src/accountPages.js`). With production's settings it now names Google (Firebase and Google Cloud), Paperclip and PostHog next to Neon, OpenAI, OpenAlex, Resend and Vercel, and says an assistant's search phrase goes to Paperclip first and to OpenAlex only if Paperclip fails. Before submitting, open https://afterword.fyi/privacy and check that all three are listed: they appear only once this change is deployed.
4. **Icon: done.** `https://afterword.fyi/favicon.svg` is served; upload the same mark to the portal.
5. **Nice to have:** add `openWorldHint: true` to `find_papers` (`api/mcp.js:134`), because its search phrase goes to Paperclip or OpenAlex, outside services. It isn't required, but it's accurate.

Your validation gate says no new building before Nov 16. Items 1, 2 and 5 are code changes, so whether they count is your call. Items 3 and 4 aren't features.

---

## Portal answers, step by step

### 1. Connection
- Server URL: `https://afterword.fyi/account/mcp`. Every request to it needs sign-in, so Claude starts Afterword's sign-in as soon as the connector is added. (`https://afterword.fyi/mcp` is the same server with paper search open to signed-out callers; it is what the MCP Registry lists. Don't give the directory both.)
- Users connect to different URLs: **No** (single URL)

### 2. Tools
These sync from the server, which lists them only to a signed-in caller at this address. What reviewers will see:

| Tool | Title | Annotation | Needs sign-in |
|---|---|---|---|
| find_papers | Find papers | readOnlyHint | Yes |
| vet_paper | Vet an arXiv paper | destructiveHint: false, idempotentHint, openWorldHint | Yes. arXiv papers only (an arXiv id or link). Reads the paper's full text from arXiv with the user's saved notes and returns a card: the main claim, the experiment behind it, 2 to 4 quotes checked word for word against the paper, what the text doesn't report, a reading path and one line on the user's work. Not read-only: it stores the card (with a private link to its page) on the user's account, and the paper part once per arXiv version. 10 new papers a day per account |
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

**Description (≤2,000), about 1,600 characters:**
> Afterword finds research papers for the problem you're working on, from inside Claude.
>
> Describe what you're working on, a problem you're stuck on, a method question or a topic, and Claude searches Afterword's paper search, which uses the Paperclip index of research papers with OpenAlex as its backup, for papers published in the last three years. Each result comes back with its title, authors, year, DOI link and the start of its abstract, and Claude explains how each paper bears on your problem. Because the papers come from a real index, every citation is a real paper you can open.
>
> You sign in to Afterword when you add the connector. With your account connected:
> • When you say so, Claude saves short notes about what you're working on, where you're stuck and your open questions, so it can search on them later.
> • See your open notes, mark one resolved when you've solved it, or delete them.
> • Search your Afterword Library: the papers you saved from your weekly briefings.
> • Vet an arXiv paper: Claude gets a short card with the paper's main claim, the experiment behind it, quotes checked word for word against the paper, and one line on how it bears on your notes. The card is saved to your account with a private link to its page.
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

**What users need first:** an Afterword account. Adding the connector opens Afterword's sign-in, where you sign in with Google or enter your email and the code it receives. A new account is made on the spot.
**Reads or writes:** both. It reads papers, notes and the Library. It writes notes (create, resolve, delete) and stores paper cards (`vet_paper`).

**Example prompts** (at least 3 required, covering different tools):
1. "I'm stuck on measuring intercoder reliability for qualitative interview coding. Find recent papers that could help." (`find_papers`)
2. "What am I working on in Afterword? Find papers for the item I'm stuck on." (`get_work_context`, then `find_papers` with `item_id`)
3. "What did I save about intercoder reliability?" (`search_library`)
4. "Save a note: I'm working on a grant aim about low-resource speech recognition." (`record_work`)
5. "I solved the sampling-bias question; mark it resolved." (`resolve_work`)
6. "Vet arXiv 2410.05229 for me." (`vet_paper`)

### 5. Company
- Company name: Afterword
- Website: https://afterword.fyi
- Primary contact: Golden Huang, hello@afterword.fyi, or your own address if you'd rather get review mail there

### 6. Authentication
- Authentication requirement: **Required**. Every request to `https://afterword.fyi/account/mcp` needs a signed-in user, including listing the tools, so sign-in happens when the connector is added.
- Method: OAuth 2.0 with dynamic client registration and client ID metadata documents, PKCE S256 required. Leave the Anthropic-held client ID/secret empty, because Claude registers itself.
- Redirects: the server accepts any client's registered redirect, including `https://claude.ai/api/mcp/auth_callback` and Claude Code's loopback ports.

### 7. Data handling
- API: **your own** (afterword.fyi), plus Paperclip and OpenAlex, third-party paper indexes you don't control, for paper search and metadata; arXiv for the paper text `vet_paper` reads; and Anthropic's API, which writes the card.
- Personal health data: **No**
- Sponsored content: **No**

### 8. Test and launch

**Reviewer access instructions** (paste with the real address and code in place of the placeholders; they are the `REVIEWER_EMAIL` and `REVIEWER_CODE` values on Vercel and appear nowhere in the repo):
> 1. In Claude, add the connector `https://afterword.fyi/account/mcp` (Customize → Connectors → Add custom connector) and choose Connect. Afterword's sign-in page opens.
> 2. Choose **Use an email code instead** (not Google). Enter `<reviewer email>` and choose **Email me a code**. No email is sent to this address. In the 6-digit code box, enter `<code>` and choose **Sign in**. On the next page choose **Continue as r•••@…** to approve the connection.
> 3. Try prompt 1 above (`find_papers`).
> 4. The account has 4 open notes (one stuck, one working on, two questions) and 4 papers saved to its Library. Try "What am I working on in Afterword? Find papers for the item I'm stuck on." (`get_work_context`, then `find_papers` with `item_id`), "What did I save about intercoder reliability?" or "…about Mamba?" (`search_library`), then prompts 4 and 5 (`record_work`, `resolve_work`), prompt 6 (`vet_paper`; a paper's first vet can take up to a minute, and if Claude says it is still being read, ask again) and "Delete the note about Mamba" (`forget_work`).
> 5. Rate limits: 10 paper searches an hour and 10 new paper vets a day per account. If you hit them, the tool says so and when to retry. Ten wrong codes in a day lock the sign-in for that day.

Confirm you've run every tool as a custom connector in Claude. Run all seven from one chat with the reviewer account before submitting, then re-run the seed (`yarn reviewer:seed`, see the runbook) so the reviewer starts from the same 4 notes and 4 Library papers.

### 9. Compliance
All seven acknowledgments: directory guidelines, first-party API use, financial transactions (none), AI media generation (none), prompt injection, conversation data collection (notes are saved only when the user asks or agrees; see fix 2), public documentation.

### 10. Review and submit
Read the portal's quality warnings before you send. Short answers get flagged and passed to reviewers.
