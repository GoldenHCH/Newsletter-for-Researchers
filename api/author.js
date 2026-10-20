import { authorStatus, renderGonePage, renderNotFoundPage } from "../src/site.js";

// /a/<slug> requests that match no built page land here (vercel.json rewrite,
// which Vercel applies only after the static files). A taken-down author gets
// the 410 page; anything else is a 404.

export function createHandler({ status = authorStatus } = {}) {
  return function handler(req, res) {
    const slug = String(req.query?.slug ?? "");
    const gone = status(slug).status === "gone";
    res.statusCode = gone ? 410 : 404;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex");
    res.end(gone ? renderGonePage() : renderNotFoundPage());
  };
}

export default createHandler();
