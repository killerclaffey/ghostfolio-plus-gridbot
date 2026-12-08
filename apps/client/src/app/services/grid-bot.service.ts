import { CreateGridBotDto, UpdateGridBotDto } from '@ghostfolio/common/dtos';
import {
  GridBotCandlesResponse,
  GridBotsResponse,
  GridBotsSummaryResponse
} from '@ghostfolio/common/interfaces';
import type { GridBot } from '@ghostfolio/prisma/browser';

import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';

@Service()
export class GridBotService {
  private readonly http = inject(HttpClient);

  public createGridBot(data: CreateGridBotDto): Observable<GridBot> {
    return this.http.post<GridBot>('/api/v1/grid-bots', data);
  }

  public deleteGridBot(id: string): Observable<GridBot> {
    return this.http.delete<GridBot>(`/api/v1/grid-bots/${id}`);
  }

  public fetchCandles(id: string): Observable<GridBotCandlesResponse> {
    return this.http.get<GridBotCandlesResponse>(
      `/api/v1/grid-bots/${id}/candles`
    );
  }

  public fetchGridBots(): Observable<GridBotsResponse> {
    return this.http.get<GridBotsResponse>('/api/v1/grid-bots');
  }

  public fetchSummary(): Observable<GridBotsSummaryResponse> {
    return this.http.get<GridBotsSummaryResponse>('/api/v1/grid-bots/summary');
  }

  public updateGridBot({
    data,
    id
  }: {
    data: UpdateGridBotDto;
    id: string;
  }): Observable<GridBot> {
    return this.http.put<GridBot>(`/api/v1/grid-bots/${id}`, data);
  }
}
