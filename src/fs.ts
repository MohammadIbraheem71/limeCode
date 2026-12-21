import { invoke } from "@tauri-apps/api/core";
import type { FileContents, FsEntry, StartupTarget } from "./types";

export const listDir = (path: string) => invoke<FsEntry[]>("list_dir", { path });

export const indexWorkspace = (path: string) =>
  invoke<string[]>("index_workspace", { path });

export const readFile = (path: string) => invoke<FileContents>("read_file", { path });

export const writeFile = (path: string, content: string) =>
  invoke<number>("write_file", { path, content });

export const statPath = (path: string) => invoke<number | null>("stat_path", { path });

export const watchWorkspace = (path: string) => invoke<void>("watch_workspace", { path });

export const startupTarget = () => invoke<StartupTarget | null>("startup_target");
