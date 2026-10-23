import { describe, it, expect, vi } from "vitest";
import slugs from "../slugs.json" with { type: "json" };
import papers from "../papers.json" with { type: "json" };
import { PUBLIC_AUTHORS, publicPapers, publicSlugEntries } from "../src/publicAuthors.js";
import { DATA, authorStatus, buildAuthorPages, openTarget } from "../src/site.js";
import { isProceedingsDoi, paperLabel, pickDois } from "../src/accounts.js";
import { renderAccountPage } from "../src/accountPages.js";
import { createHandler as openHandler } from "../api/open.js";
import { createHandler as scanHandler } from "../api/scan.js";
import { labels } from "../scripts/review.js";
import { publicRequest } from "../scripts/request.js";
import { slug as slugOf } from "../src/authors.js";

// Public /a/<slug> pages for authors outside SIGDOC 2026 (public-authors.json).

const NATHAN = "nathan-frischknecht";
const nathan = PUBLIC_AUTHORS.find((a) => a.slug === NATHAN);
const page = (data = DATA) => buildAuthorPages(data, { openSignup: false }).pages.find((p) => p.slug === NATHAN)?.html;

describe("public-authors.json", () => {
  it("never reuses a frozen slug or a proceedings DOI", () => {
    const frozen = new Set(slugs.map((e) => e.slug));
    const proceedings = new Set(papers.map((p) => p.doi));
    for (const a of PUBLIC_AUTHORS) {
      expect(frozen.has(a.slug), a.slug).toBe(false);
      expect(proceedings.has(a.paper.doi), a.paper.doi).toBe(false);
    }
    expect(new Set(PUBLIC_AUTHORS.map((a) => a.slug)).size).toBe(PUBLIC_AUTHORS.length);
  });

  it("has a slug from the name, an OpenAlex author ID, a label and a whole paper per author", () => {
    for (const a of PUBLIC_AUTHORS) {
      expect(a.slug).toBe(slugOf(a.name));
      expect(a.openalexAuthorId).toMatch(/^A[0-9]{4,12}$/);
      expect(a.label).toBeTruthy();
      expect(a.paper.doi).toMatch(/^10\.[0-9]{4,9}\/\S+$/);
      expect(a.paper.title).toBeTruthy();
      expect(a.paper.authors).toContain(a.name);
    }
  });

  it("maps to slug entries and papers that carry the label", () => {
    expect(publicSlugEntries([nathan])).toEqual([{ name: "Nathan Frischknecht", slug: NATHAN, dois: [nathan.paper.doi], label: "SIGDOC 2025" }]);
    expect(publicPapers([nathan])[0]).toMatchObject({ doi: nathan.paper.doi, label: "SIGDOC 2025" });
  });
});

describe("a public author's page", () => {
  it("is live and built at /a/<slug>", () => {
    expect(authorStatus(NATHAN).status).toBe("live");
    expect(page()).toBeTruthy();
  });

  it("names the paper's own venue, not SIGDOC 2026", () => {
    const html = page();
    expect(html).toContain("Nathan Frischknecht · SIGDOC 2025</p>");
    expect(html).not.toContain("SIGDOC 2026");
  });

  it("links its ideas through /o/ and keeps the sign-up block", () => {
    const html = page();
    expect(html).toContain(`href="/o/${NATHAN}/idea/1"`);
    expect(html).toContain('id="weekly"');
    expect(html).toContain(`value="${nathan.paper.doi}"`);
  });

  it("says the ideas come from the paper's OpenAlex record", () => {
    expect(page()).toContain("Your paper: its OpenAlex record.");
  });

  it("is taken down like any other page", () => {
    const removed = { authors: [NATHAN], papers: [] };
    expect(authorStatus(NATHAN, { ...DATA, removed }).status).toBe("gone");
    expect(page({ ...DATA, removed })).toBeUndefined();
  });

  it("is not built when the list is left out", () => {
    expect(page({ ...DATA, publicAuthors: undefined })).toBeUndefined();
  });

  it("is listed for hand review", () => {
    expect(labels().map((l) => l.slug)).toContain(NATHAN);
  });
});

describe("following a public author's paper", () => {
  it("is allowed, with the paper's label on the account page", () => {
    expect(isProceedingsDoi(nathan.paper.doi)).toBe(true);
    expect(pickDois(nathan.paper.doi)).toEqual([nathan.paper.doi]);
    expect(paperLabel(nathan.paper.doi)).toBe("SIGDOC 2025");
    expect(paperLabel(papers[0].doi)).toBe("SIGDOC 2026");
    const html = renderAccountPage({ email: "a@b.edu", account: null, follows: [{ doi: nathan.paper.doi, is_author: true }], next: "Monday" });
    expect(html).toContain("You’re an author · SIGDOC 2025");
  });
});

describe("/o/ on a public author's page", () => {
  it("logs the open and goes to the idea's paper", async () => {
    const url = openTarget(NATHAN, "idea", 1);
    expect(url).toMatch(/^https:\/\//);
    const log = vi.fn().mockResolvedValue();
    const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end() {} };
    await openHandler({ log })({ method: "GET", query: { slug: NATHAN, kind: "idea", n: "1" } }, res);
    expect(res.headers.location).toBe(url);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe("/c/ (a QR code) for a public author", () => {
  it("logs the scan and goes to their page", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end() {} };
    await scanHandler({ log })({ method: "GET", query: { slug: NATHAN } }, res);
    expect(res.headers.location).toBe(`/a/${NATHAN}`);
    expect(log).toHaveBeenCalledWith(NATHAN);
  });
});

describe("npm run request -- --public <slug>", () => {
  it("turns the entry into a request for its paper and author ID", () => {
    expect(publicRequest(NATHAN).request).toEqual({ id: NATHAN, doi: nathan.paper.doi, openalex_author_id: "A5120117366", page_id: null, status: "queued" });
  });

  it("refuses a slug that isn't in the list", () => {
    expect(() => publicRequest("nobody-here")).toThrow(/no slug "nobody-here"/);
  });
});
