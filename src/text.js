// Word helpers with no imports, so the connector (api/mcp.js) can use them
// without pulling the site's JSON in through src/send.js and src/site.js.

// Quote checks ignore case, punctuation and spacing differences only.
export const squash = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const STOP = new Set(
  "a an the and or of in on for to with by from at as is are be been being was were it its i im i'm my me we our us you your they their this that these those into about using use how what who which when where why not but so if then than also just now currently working work am do does doing study studies research project paper papers".split(" "),
);

// The words of a text worth searching for: no stop words, nothing under three letters.
export const contentWords = (s) => [...new Set(squash(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)))];
