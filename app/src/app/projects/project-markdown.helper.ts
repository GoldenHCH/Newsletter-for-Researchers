import type { IProjectMarkdownPaper } from './project-markdown.interfaces';

const listedAuthorLimit = 3;

export function projectToMarkdown(
  projectName: string,
  papers: IProjectMarkdownPaper[],
  projectUrl: string,
): string {
  const blocks = [
    `# ${escapeMarkdownText(projectName)}`,
    `Shared on Afterword: ${encodeMarkdownUrl(projectUrl)}`,
    ...bodyBlocks(papers, projectUrl),
  ];

  return `${blocks.join('\n\n')}\n`;
}

function bodyBlocks(papers: IProjectMarkdownPaper[], projectUrl: string): string[] {
  if (papers.length === 0) {
    return ['No papers yet.'];
  }

  return papers.flatMap((paper) => paperBlocks(paper, projectUrl));
}

function paperBlocks(paper: IProjectMarkdownPaper, projectUrl: string): string[] {
  const blocks = [paperHeading(paper), addedByLine(paper)];
  const quote = noteQuote(paper.note);

  if (quote) {
    blocks.push(quote);
  }

  const comments = commentsLine(paper.commentCount, projectUrl);

  if (comments) {
    blocks.push(comments);
  }

  return blocks;
}

function paperHeading(paper: IProjectMarkdownPaper): string {
  const title = escapeMarkdownText(paper.title);

  if (paper.url === '') {
    return `## ${title}`;
  }

  return `## [${title}](${encodeMarkdownUrl(paper.url)})`;
}

function addedByLine(paper: IProjectMarkdownPaper): string {
  const addedBy = `Added by ${escapeMarkdownText(paper.addedByName)}`;

  if (paper.authors.length === 0) {
    return addedBy;
  }

  const listed = paper.authors
    .slice(0, listedAuthorLimit)
    .map((author) => escapeMarkdownText(author))
    .join(', ');
  const authors = paper.authors.length > listedAuthorLimit ? `${listed} et al.` : listed;

  return `${authors} · ${addedBy}`;
}

function noteQuote(note: string): string | null {
  const trimmed = note.trim();

  if (trimmed === '') {
    return null;
  }

  return trimmed
    .split(/\r\n|\n|\r/)
    .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
    .join('\n');
}

function commentsLine(commentCount: number, projectUrl: string): string | null {
  if (commentCount === 0) {
    return null;
  }

  const noun = commentCount === 1 ? 'comment' : 'comments';

  return `[${commentCount} ${noun} on Afterword](${encodeMarkdownUrl(projectUrl)})`;
}

function escapeMarkdownText(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[\\\[\]]/g, '\\$&');
}

function encodeMarkdownUrl(url: string): string {
  return url.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
}
