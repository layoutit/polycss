export type PolySceneSnapshotErrorCode =
  | "INVALID_TARGET"
  | "SCENE_NOT_FOUND"
  | "ASSET_INLINE_FAILED";

export class PolySceneSnapshotError extends Error {
  readonly code: PolySceneSnapshotErrorCode;
  readonly url?: string;

  constructor(code: PolySceneSnapshotErrorCode, message: string, url?: string) {
    super(message);
    this.name = "PolySceneSnapshotError";
    this.code = code;
    this.url = url;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
