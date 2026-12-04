export async function copyText(value: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(value);
    return;
  }
  // The Clipboard API is unavailable on HTTP intranet deployments.
  const field = document.createElement('textarea');
  const previousFocus = document.activeElement;
  field.value = value;
  field.style.cssText = 'position:fixed;left:-9999px;';
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
  } finally {
    field.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
  }
}
