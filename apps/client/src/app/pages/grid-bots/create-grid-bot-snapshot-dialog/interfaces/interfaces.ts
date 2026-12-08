import {
  GridBotItem,
  GridBotSnapshotWithDeltas
} from '@ghostfolio/common/interfaces';

export interface CreateGridBotSnapshotDialogParams {
  // Create mode: one check-in covering any subset of the user's bots
  gridBots?: GridBotItem[];
  // Edit mode: correct a single existing snapshot
  gridBot?: GridBotItem;
  snapshot?: GridBotSnapshotWithDeltas;
}
