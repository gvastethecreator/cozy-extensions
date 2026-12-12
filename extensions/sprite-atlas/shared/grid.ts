/** Piece identities follow source positions, regardless of their new order. */
export interface GridPiece {
  id: string;
  label: string;
}
export interface GridInfo {
  sourceHash: string;
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}
export function gridPieceId(index: number) {
  return 'piece-' + String(index).padStart(4, '0');
}
