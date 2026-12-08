import { AuthGuard } from '@ghostfolio/client/core/auth.guard';
import { internalRoutes } from '@ghostfolio/common/routes/routes';

import { Routes } from '@angular/router';

import { GfGridBotsPageComponent } from './grid-bots-page.component';

export const routes: Routes = [
  {
    canActivate: [AuthGuard],
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./grid-bots-page.component').then(
            (m) => m.GfGridBotsPageComponent
          )
      }
    ],
    component: GfGridBotsPageComponent,
    path: '',
    title: internalRoutes.gridBots.title
  }
];
