/**
 * The workspace Studio shows, from the `workspace` parameter of its Library links. Null when the
 * address names none or shows all of them.
 */
export function addressWorkspace(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get('scope') === 'all' ? null : params.get('workspace');
}

/** Calls `listener` when Studio's address changes, where the browser reports it. */
export function onAddressChange(listener: () => void): () => void {
  const navigation = (window as { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('currententrychange', listener);
  return () => navigation?.removeEventListener('currententrychange', listener);
}
