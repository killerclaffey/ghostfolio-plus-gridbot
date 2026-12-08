import 'reflect-metadata';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { TaxController } from './tax.controller';
import { TaxLotEngineService } from './tax-lot-engine.service';
import { TaxService } from './tax.service';

describe('TaxController', () => {
  let controller: TaxController;
  let engineService: { recompute: jest.Mock };
  let taxService: {
    createIncomeEvent: jest.Mock;
    createOpeningLot: jest.Mock;
    getDispositions: jest.Mock;
    getForm8949Csv: jest.Mock;
    getForm8949Report: jest.Mock;
    getIncomeCsv: jest.Mock;
    getIncomeReport: jest.Mock;
    getLots: jest.Mock;
    getSummary: jest.Mock;
    getWashSales: jest.Mock;
    importStakingCsv: jest.Mock;
    updateAccountFlags: jest.Mock;
  };

  beforeEach(() => {
    engineService = { recompute: jest.fn() };
    taxService = {
      createIncomeEvent: jest.fn(),
      createOpeningLot: jest.fn(),
      getDispositions: jest.fn(),
      getForm8949Csv: jest.fn(),
      getForm8949Report: jest.fn(),
      getIncomeCsv: jest.fn(),
      getIncomeReport: jest.fn(),
      getLots: jest.fn(),
      getSummary: jest.fn(),
      getWashSales: jest.fn(),
      importStakingCsv: jest.fn(),
      updateAccountFlags: jest.fn()
    };

    controller = new TaxController(
      engineService as unknown as TaxLotEngineService,
      taxService as unknown as TaxService,
      {
        user: {
          id: 'user-1',
          settings: {
            settings: {
              taxProfile: {
                filingStatus: 'SINGLE',
                includeStateEstimate: true
              }
            }
          }
        }
      } as unknown as RequestWithUser
    );
  });

  it('passes the user id, year and stored tax profile to the summary', async () => {
    taxService.getSummary.mockResolvedValue({ year: 2026 });

    await controller.getSummary({ year: 2026 });

    expect(taxService.getSummary).toHaveBeenCalledWith({
      profile: { filingStatus: 'SINGLE', includeStateEstimate: true },
      userId: 'user-1',
      year: 2026
    });
  });

  it('converts recompute elections into the engine election map', async () => {
    engineService.recompute.mockResolvedValue({
      engineResult: {
        dispositions: [
          { disposedAt: new Date('2026-05-01T00:00:00.000Z') }
        ],
        lots: [{}, {}],
        washSaleAdjustments: [],
        wouldBeWashSales: [{}]
      },
      run: { id: 'run-1' }
    });

    const result = await controller.recompute({
      elections: [
        { dispositionRefId: 'order-9', lotIds: ['ORDER_BUY:order-1'] }
      ],
      year: 2026
    });

    expect(engineService.recompute).toHaveBeenCalledWith(
      expect.objectContaining({
        elections: { 'order-9': ['ORDER_BUY:order-1'] },
        userId: 'user-1',
        year: 2026
      })
    );
    expect(result).toEqual({
      dispositionCount: 1,
      lotCount: 2,
      runId: 'run-1',
      washSaleCount: 0,
      wouldBeWashSaleCount: 1,
      year: 2026
    });
  });

  it('aggregates staking imports across files', async () => {
    taxService.importStakingCsv.mockResolvedValue({
      added: 3,
      duplicates: 1,
      transfers: 2,
      unknownTags: ['mystery']
    });

    const result = await controller.importStaking(
      [
        { buffer: Buffer.from('a'), originalname: 'staking.csv' },
        { buffer: Buffer.from('b'), originalname: 'staking2.csv' }
      ],
      'account-1'
    );

    expect(result).toEqual({
      added: 6,
      duplicates: 2,
      transfers: 4,
      unknownTags: ['mystery']
    });
  });

  it('returns the 8949 report as JSON by default', async () => {
    taxService.getForm8949Report.mockResolvedValue({ year: 2026 });
    const response = { setHeader: jest.fn() };

    const result = await controller.getForm8949Report(
      { year: 2026 },
      response as never
    );

    expect(result).toEqual({ year: 2026 });
    expect(taxService.getForm8949Report).toHaveBeenCalledWith({
      profile: { filingStatus: 'SINGLE', includeStateEstimate: true },
      userId: 'user-1',
      year: 2026
    });
    expect(response.setHeader).not.toHaveBeenCalled();
  });

  it('serves the 8949 report as a CSV download when format=csv', async () => {
    taxService.getForm8949Csv.mockResolvedValue('Category,Description\n');
    const response = { setHeader: jest.fn() };

    const result = await controller.getForm8949Report(
      { format: 'csv', year: 2026 },
      response as never
    );

    expect(result).toBe('Category,Description\n');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/csv; charset=utf-8'
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="form-8949-2026.csv"'
    );
  });

  it('serves the income report as JSON and CSV', async () => {
    taxService.getIncomeReport.mockResolvedValue({ year: 2026 });
    taxService.getIncomeCsv.mockResolvedValue('Date,Kind\n');
    const response = { setHeader: jest.fn() };

    await expect(
      controller.getIncomeReport({ year: 2026 }, response as never)
    ).resolves.toEqual({ year: 2026 });

    await expect(
      controller.getIncomeReport(
        { format: 'csv', year: 2026 },
        response as never
      )
    ).resolves.toBe('Date,Kind\n');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="tax-income-2026.csv"'
    );
  });
});
