export function normalizeRoomCode(value: string | null | undefined): string {
  const code = value?.trim().toUpperCase() ?? "";
  return /^[A-Z0-9]{4}$/.test(code) ? code : "";
}
