export interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface FileContents {
  content: string;
  modifiedMs: number;
}

export interface FsChange {
  kind: string;
  paths: string[];
}

export interface StartupTarget {
  path: string;
  isDir: boolean;
}
