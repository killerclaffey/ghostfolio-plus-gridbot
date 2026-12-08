import {
  CreateGridBotDto,
  CreateGridBotSnapshotDto,
  UpdateGridBotDto,
  UpdateGridBotSnapshotDto
} from '@ghostfolio/common/dtos';
import {
  GridBotCandlesResponse,
  GridBotFillsResponse,
  GridBotJsonImportResponse,
  GridBotLegacyState,
  GridBotsResponse,
  GridBotSnapshotsResponse,
  GridBotsSummaryResponse,
  GridBotsTrendsResponse,
  PionexImportResponse
} from '@ghostfolio/common/interfaces';
import type { GridBot, GridBotSnapshot } from '@ghostfolio/prisma/browser';

import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';

@Service()
export class GridBotService {
  private readonly http = inject(HttpClient);

  public createGridBot(data: CreateGridBotDto): Observable<GridBot> {
    return this.http.post<GridBot>('/api/v1/grid-bots', data);
  }

  public createSnapshot({
    data,
    gridBotId
  }: {
    data: CreateGridBotSnapshotDto;
    gridBotId: string;
  }): Observable<GridBotSnapshot> {
    return this.http.post<GridBotSnapshot>(
      `/api/v1/grid-bots/${gridBotId}/snapshots`,
      data
    );
  }

  public deleteGridBot(id: string): Observable<GridBot> {
    return this.http.delete<GridBot>(`/api/v1/grid-bots/${id}`);
  }

  public deleteSnapshot(snapshotId: string): Observable<GridBotSnapshot> {
    return this.http.delete<GridBotSnapshot>(
      `/api/v1/grid-bots/snapshots/${snapshotId}`
    );
  }

  public exportJson(): Observable<GridBotLegacyState> {
    return this.http.get<GridBotLegacyState>('/api/v1/grid-bots/export/json');
  }

  public fetchCandles(id: string): Observable<GridBotCandlesResponse> {
    return this.http.get<GridBotCandlesResponse>(
      `/api/v1/grid-bots/${id}/candles`
    );
  }

  public fetchFills({
    id,
    skip = 0,
    take = 50
  }: {
    id: string;
    skip?: number;
    take?: number;
  }): Observable<GridBotFillsResponse> {
    return this.http.get<GridBotFillsResponse>(
      `/api/v1/grid-bots/${id}/fills?skip=${skip}&take=${take}`
    );
  }

  public fetchGridBots(): Observable<GridBotsResponse> {
    return this.http.get<GridBotsResponse>('/api/v1/grid-bots');
  }

  public fetchSnapshots(id: string): Observable<GridBotSnapshotsResponse> {
    return this.http.get<GridBotSnapshotsResponse>(
      `/api/v1/grid-bots/${id}/snapshots`
    );
  }

  public fetchTrends(): Observable<GridBotsTrendsResponse> {
    return this.http.get<GridBotsTrendsResponse>('/api/v1/grid-bots/trends');
  }

  public fetchSummary(): Observable<GridBotsSummaryResponse> {
    return this.http.get<GridBotsSummaryResponse>('/api/v1/grid-bots/summary');
  }

  public importJson(
    data: GridBotLegacyState
  ): Observable<GridBotJsonImportResponse> {
    return this.http.post<GridBotJsonImportResponse>(
      '/api/v1/grid-bots/import/json',
      data
    );
  }

  public importPionex(files: File[]): Observable<PionexImportResponse> {
    const formData = new FormData();

    for (const file of files) {
      formData.append('files', file);
    }

    return this.http.post<PionexImportResponse>(
      '/api/v1/grid-bots/import/pionex',
      formData
    );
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

  public updateSnapshot({
    data,
    snapshotId
  }: {
    data: UpdateGridBotSnapshotDto;
    snapshotId: string;
  }): Observable<GridBotSnapshot> {
    return this.http.put<GridBotSnapshot>(
      `/api/v1/grid-bots/snapshots/${snapshotId}`,
      data
    );
  }
}
