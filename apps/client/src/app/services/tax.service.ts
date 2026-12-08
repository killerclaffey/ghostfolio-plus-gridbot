import {
  CreateTaxIncomeEventDto,
  CreateTaxOpeningLotDto,
  RecomputeTaxDto,
  UpdateTaxAccountFlagsDto
} from '@ghostfolio/common/dtos';
import {
  TaxDispositionsResponse,
  TaxForm8949ReportResponse,
  TaxIncomeReportResponse,
  TaxLotsResponse,
  TaxRecomputeResponse,
  TaxSummaryResponse,
  TaxWashSalesResponse
} from '@ghostfolio/common/interfaces';

import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';

@Service()
export class TaxService {
  private readonly http = inject(HttpClient);

  public createIncomeEvent(data: CreateTaxIncomeEventDto) {
    return this.http.post('/api/v1/tax/income-events', data);
  }

  public createOpeningLot(data: CreateTaxOpeningLotDto) {
    return this.http.post('/api/v1/tax/opening-lots', data);
  }

  public fetchDispositions(year: number): Observable<TaxDispositionsResponse> {
    return this.http.get<TaxDispositionsResponse>(
      `/api/v1/tax/dispositions?year=${year}`
    );
  }

  public downloadForm8949Csv(year: number): Observable<Blob> {
    return this.http.get(`/api/v1/tax/report/8949?year=${year}&format=csv`, {
      responseType: 'blob'
    });
  }

  public downloadIncomeCsv(year: number): Observable<Blob> {
    return this.http.get(
      `/api/v1/tax/report/income?year=${year}&format=csv`,
      { responseType: 'blob' }
    );
  }

  public fetchForm8949Report(
    year: number
  ): Observable<TaxForm8949ReportResponse> {
    return this.http.get<TaxForm8949ReportResponse>(
      `/api/v1/tax/report/8949?year=${year}`
    );
  }

  public fetchIncomeReport(year: number): Observable<TaxIncomeReportResponse> {
    return this.http.get<TaxIncomeReportResponse>(
      `/api/v1/tax/report/income?year=${year}`
    );
  }

  public fetchLots(): Observable<TaxLotsResponse> {
    return this.http.get<TaxLotsResponse>('/api/v1/tax/lots');
  }

  public fetchSummary(year: number): Observable<TaxSummaryResponse> {
    return this.http.get<TaxSummaryResponse>(
      `/api/v1/tax/summary?year=${year}`
    );
  }

  public fetchWashSales(year: number): Observable<TaxWashSalesResponse> {
    return this.http.get<TaxWashSalesResponse>(
      `/api/v1/tax/wash-sales?year=${year}&mode=projected`
    );
  }

  public importStaking({
    accountId,
    files
  }: {
    accountId?: string;
    files: File[];
  }) {
    const formData = new FormData();

    for (const file of files) {
      formData.append('files', file);
    }

    const query = accountId ? `?accountId=${accountId}` : '';

    return this.http.post(`/api/v1/tax/import/staking${query}`, formData);
  }

  public recompute(data: RecomputeTaxDto): Observable<TaxRecomputeResponse> {
    return this.http.post<TaxRecomputeResponse>(
      '/api/v1/tax/recompute',
      data
    );
  }

  public updateAccountFlags({
    accountId,
    data
  }: {
    accountId: string;
    data: UpdateTaxAccountFlagsDto;
  }) {
    return this.http.put(`/api/v1/tax/accounts/${accountId}/flags`, data);
  }
}
