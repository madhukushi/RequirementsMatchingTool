export function oneDriveWorkbookUrl(text: string): string | null {
  try {
    const url = new URL(text.trim());
    const host = url.hostname.toLowerCase();
    const allowedHost =
      host === '1drv.ms' ||
      host === 'onedrive.live.com' ||
      host.endsWith('.sharepoint.com');
    return url.protocol === 'https:' && allowedHost && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export function oneDriveShareIdFrom(text: string): string | null {
  const url = oneDriveWorkbookUrl(text);
  return url ? `u!${Buffer.from(url).toString('base64url')}` : null;
}
