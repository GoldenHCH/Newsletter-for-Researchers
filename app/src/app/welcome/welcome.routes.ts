import { Routes } from '@angular/router';

export const welcomeRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./welcome-page/welcome-page.component').then((module) => module.WelcomePageComponent),
  },
];
