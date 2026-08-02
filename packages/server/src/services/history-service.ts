import type { CommandHistoryRepository } from '../database/repositories/command-history.js';

export class HistoryService {
  constructor(private historyRepo: CommandHistoryRepository) {}

  async getHistory(limit = 50, offset = 0) {
    return this.historyRepo.findAll(limit, offset);
  }

  async getHistoryItem(id: string) {
    return this.historyRepo.findById(id);
  }
}
