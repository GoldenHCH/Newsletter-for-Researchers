export interface IProjectMarkdownPaper {
  title: string;
  url: string;
  authors: string[];
  kind: 'paper' | 'post';
  note: string;
  addedByName: string;
  commentCount: number;
}
