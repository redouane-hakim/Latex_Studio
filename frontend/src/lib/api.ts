import { isTauri } from '@tauri-apps/api/core';
import { invoke, localStudio } from './transport';
import type { Direction, Language } from './i18n-core';

/*
 * Types des réponses du moteur Rust. Ils reflètent `src-tauri/src/commands.rs`
 * et `src-tauri/src/service.rs` ; une génération automatique viendra plus tard.
 */

export interface LanguageInfo {
  code: Language;
  dir: Direction;
}

export interface AppInfo {
  name: string;
  version: string;
  languages: LanguageInfo[];
}

export type Severity = 'info' | 'warning' | 'error';

export interface SourceLocation {
  file: string;
  /** Numéro de ligne, à partir de 1. */
  line: number;
  column: number | null;
}

export interface Diagnostic {
  severity: Severity;
  message: string;
  location: SourceLocation | null;
}

export interface CompileResult {
  job: number;
  success: boolean;
  hasPdf: boolean;
  durationMs: number;
  diagnostics: Diagnostic[];
  log: string;
}

export interface EngineStatus {
  available: boolean;
  version: string | null;
  message: string | null;
}

export interface SourceFile {
  name: string;
}

/** Erreur renvoyée par une commande Rust : un code stable et un message de secours. */
export interface CommandError {
  code: string;
  message: string;
}

export function isCommandError(value: unknown): value is CommandError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)['code'] === 'string' &&
    typeof (value as Record<string, unknown>)['message'] === 'string'
  );
}

/** Vrai dans l'application de bureau, faux dans un simple navigateur (développement du frontend). */
export function isDesktop(): boolean {
  return localStudio || isTauri();
}

/**
 * Interroge le moteur Rust. Renvoie `null` quand l'interface tourne dans un
 * simple navigateur, où le moteur n'existe pas.
 */
export async function getAppInfo(): Promise<AppInfo | null> {
  if (localStudio) return { name: 'LaTeXed Studio', version: '1.0.1', languages: [] };
  if (!isTauri()) {
    return null;
  }
  return invoke<AppInfo>('app_info');
}

export function engineStatus(): Promise<EngineStatus> {
  return invoke<EngineStatus>('engine_status');
}

/** Ouvre le sélecteur natif ; `null` si l'utilisateur annule. */
export function chooseSourceFile(): Promise<SourceFile | null> {
  return invoke<SourceFile | null>('choose_source_file');
}

/** `job` est choisi ici pour pouvoir annuler avant d'avoir reçu la réponse. */
export function compileProject(job: number, download = false): Promise<CompileResult> {
  return invoke<CompileResult>('compile_project', { job, download });
}

export async function cancelCompilation(job: number): Promise<void> {
  await invoke('cancel_compilation', { job });
}

/** Octets du PDF, transmis en binaire (pas en JSON). */
export function readPdf(job: number): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_pdf', { job });
}
