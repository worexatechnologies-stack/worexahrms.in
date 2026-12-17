export function cleanNotificationMessage(message?: string): string {
  if (!message) return '';
  const clean = message.replace(/;decision=[^;]+/, '');
  if (clean.includes('=')) {
    const parts = clean.split(';');
    const textPart = parts.find((p) => !p.includes('='));
    if (textPart) return textPart.trim();
  }
  return clean.replace(/^;+|;+$/g, '').trim();
}
