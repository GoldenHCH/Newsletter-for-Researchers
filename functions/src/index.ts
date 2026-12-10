import { getApps, initializeApp } from 'firebase-admin/app';

if (getApps().length === 0) {
  initializeApp();
}

export { seedDemo } from './seed/functions/seed-demo.function';
export { buildBriefingNow } from './find/functions/build-briefing-now.function';
export { buildFirstBriefing } from './find/functions/build-first-briefing.function';
export { weeklyBriefing } from './brief/functions/weekly-briefing.function';
export { describeWork } from './notes/functions/describe-work.function';
export { saveItem } from './library/functions/save-item.function';
export { unsaveItem } from './library/functions/unsave-item.function';
export { searchPapers } from './mcp/functions/search-papers.function';
export { searchLibrary } from './mcp/functions/search-library.function';
export { createProject } from './projects/functions/create-project.function';
export { joinProject } from './projects/functions/join-project.function';
export { leaveProject } from './projects/functions/leave-project.function';
export { removeProjectMember } from './projects/functions/remove-project-member.function';
export { resetProjectJoinLink } from './projects/functions/reset-project-join-link.function';
export { addProjectPaper } from './projects/functions/add-project-paper.function';
export { removeProjectPaper } from './projects/functions/remove-project-paper.function';
export { setProjectPaperNote } from './projects/functions/set-project-paper-note.function';
export { addProjectComment } from './projects/functions/add-project-comment.function';
export { deleteProjectComment } from './projects/functions/delete-project-comment.function';
