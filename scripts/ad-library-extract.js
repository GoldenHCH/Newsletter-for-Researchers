// Meta Ad Library extractor. Paste into the DevTools console on a
// facebook.com/ads/library search page (scroll first to load more cards).
// Reads only what is rendered on the page; copies a TSV to the clipboard
// for the research log in docs/marketing/meta-ad-library.md.
(() => {
  const text = document.body.innerText;
  const captured = new Date().toLocaleDateString('en-CA');
  const query = new URLSearchParams(location.search).get('q') || '';
  const total = (text.match(/~?[\d,]+ results?/) || [''])[0];

  const rows = text.split(/Library ID: /).slice(1).map((card) => {
    const id = card.match(/^\d+/)?.[0];
    const dates = (card.match(/Started running on ([^\n]+)/) ||
      card.match(/\n([A-Z][a-z]{2} \d{1,2}, \d{4} - [A-Z][a-z]{2} \d{1,2}, \d{4})/) || [])[1] || '';
    const variants = +(card.match(/(\d+) ads use this creative/) || [0, 1])[1];
    const after = card.split('See ad details')[1] || card.split('See summary details')[1] || '';
    const lines = after.split('\n').map((s) => s.trim()).filter(Boolean);
    const advertiser = lines[0] || '';
    const body = lines.slice(2).join(' ').replace(/\s+/g, ' ').slice(0, 500);
    const domain = (body.match(/\b[A-Z0-9.-]+\.(?:COM|AI|IO|ORG|APP|CO)\b/) || [''])[0].toLowerCase();
    return { captured, query, id, advertiser, dates, variants, domain, body,
      url: `https://www.facebook.com/ads/library/?id=${id}` };
  });

  const cols = ['captured', 'query', 'id', 'advertiser', 'dates', 'variants', 'domain', 'body', 'url'];
  const tsv = rows.map((r) => cols.map((c) => String(r[c]).replace(/\t/g, ' ')).join('\t')).join('\n');
  copy(tsv);

  const byAdvertiser = {};
  rows.forEach((r) => { byAdvertiser[r.advertiser] = (byAdvertiser[r.advertiser] || 0) + r.variants; });
  console.log(`${total} total, ${rows.length} cards on page; TSV copied.`);
  console.table(Object.entries(byAdvertiser).sort((a, b) => b[1] - a[1]));
})();
