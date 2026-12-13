export type SpecLoadErrorCode =
  | "FILE_NOT_FOUND"
  | "PARSE_ERROR"
  | "UNSUPPORTED_VERSION"
  | "INVALID_SPEC";

export class SpecLoadError extends Error {
  public readonly code: SpecLoadErrorCode;
  public readonly specPath: string;

  constructor(code: SpecLoadErrorCode, specPath: string, message: string) {
    super(message);
    this.name = "SpecLoadError";
    this.code = code;
    this.specPath = specPath;
  }
}
