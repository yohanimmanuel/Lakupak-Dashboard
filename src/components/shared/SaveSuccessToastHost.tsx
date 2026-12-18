'use client';

import { useEffect, useState } from 'react';
import SaveSuccessToast from './SaveSuccessToast';

const EVENT = 'lakupak:save-success';
export function notifySaveSuccess(title = 'Changes saved successfully') {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: title }));
  }
}

export default function SaveSuccessToastHost() {
  const [notice, setNotice] = useState<{ id: number; title: string } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener = (event: Event) => {
      const title = (event as CustomEvent<string>).detail || 'Changes saved successfully';
      setNotice({ id: Date.now(), title });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 4500);
    };
    window.addEventListener(EVENT, listener);
    return () => {
      window.removeEventListener(EVENT, listener);
      if (timer) clearTimeout(timer);
    };
  }, []);
  return notice ? <SaveSuccessToast key={notice.id} title={notice.title} /> : null;
}
