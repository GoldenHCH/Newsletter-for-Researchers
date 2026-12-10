import { Routes } from '@angular/router';

export const projectsRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./projects-page/projects-page.component').then((module) => module.ProjectsPageComponent),
  },
  {
    path: 'join/:token',
    loadComponent: () => import('./join-page/join-page.component').then((module) => module.JoinPageComponent),
  },
  {
    path: ':id',
    loadComponent: () => import('./project-page/project-page.component').then((module) => module.ProjectPageComponent),
  },
];
