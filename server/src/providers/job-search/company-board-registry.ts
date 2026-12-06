import { z } from "zod";
import { companyBoardSchema, type CompanyBoard } from "./company-board-provider.js";

export function loadCompanyBoards(configuration: string): { boards: CompanyBoard[]; valid: boolean } {
  try {
    const parsed: unknown = JSON.parse(configuration);
    const result = z.array(companyBoardSchema).max(50).safeParse(parsed);
    if (!result.success) return { boards: [], valid: false };
    const identities = result.data.map((board) => `${board.provider}:${board.boardId}`);
    if (new Set(identities).size !== identities.length) return { boards: [], valid: false };
    return { boards: result.data, valid: true };
  } catch {
    return { boards: [], valid: false };
  }
}
