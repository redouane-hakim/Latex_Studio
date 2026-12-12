import { invoke as native, isTauri } from '@tauri-apps/api/core';
const fragment =
  typeof location === 'undefined' ? null : location.hash.match(/^#studio=([a-f0-9]{64})$/);
if (fragment?.[1]) {
  sessionStorage.setItem('studio.session', fragment[1]);
  history.replaceState(null, '', location.pathname);
}
const token =
  typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('studio.session');
export const localStudio = Boolean(token) && !isTauri();
export let projectId =
  typeof sessionStorage === 'undefined' ? '' : (sessionStorage.getItem('studio.project') ?? '');
export function setProject(id: string) {
  projectId = id;
  if (localStudio) sessionStorage.setItem('studio.project', id);
}
export async function fileBase64(file: File) {
  if (file.size > 64 * 1024 * 1024) throw Error('Fichier trop volumineux (64 Mio maximum).');
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(Error('Lecture impossible.'));
    r.readAsDataURL(file);
  });
}
export async function invoke<T>(
  name: string,
  args: Record<string, unknown> = {},
  scope = projectId,
): Promise<T> {
  if (!localStudio) return native<T>(name, args);
  const response = await fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-LaTeXed-Session': token ?? '' },
    body: JSON.stringify({ ...args, projectId: scope }),
  });
  if (!response.ok) {
    const err = await response.json();
    throw Error(err.message ?? response.statusText);
  }
  if (response.headers.get('Content-Type') === 'application/octet-stream')
    return (await response.arrayBuffer()) as T;
  return response.json() as Promise<T>;
}
export function download(bytes: ArrayBuffer, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
