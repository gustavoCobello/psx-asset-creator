import { useSyncExternalStore } from 'react';

type LocationFields = Partial<Record<'mode'|'category'|'preset'|'effect'|'character'|'animation'|'slide', string | null>>;
const changed = 'studio-navigation';
function subscribe(refresh: () => void) {
  window.addEventListener('popstate', refresh);
  window.addEventListener(changed, refresh);
  return () => {
    window.removeEventListener('popstate', refresh);
    window.removeEventListener(changed, refresh);
  };
}

export function useRoute() {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => location.search));
}

export function navigate(fields: LocationFields, replace = false) {
  const url = new URL(location.href);
  const params = url.searchParams;
  if (fields.mode && fields.mode !== (params.get('mode') || 'spin')) {
    for (const key of ['category','preset','effect','character','animation','slide']) params.delete(key);
  }
  for (const [key,value] of Object.entries(fields)) {
    if (value == null) params.delete(key);
    else params.set(key,value);
  }
  if (url.search === location.search) return;
  if (replace) history.replaceState(history.state,'',url);
  else history.pushState(null,'',url);
  window.dispatchEvent(new Event(changed));
}
