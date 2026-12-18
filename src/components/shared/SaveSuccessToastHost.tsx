'use client';

import { useEffect, useState } from 'react';
import SaveSuccessToast from './SaveSuccessToast';

const EVENT = 'lakupak:save-success';
export function notifySaveSuccess(description = 'Your changes have been saved successfully.', title = 'Changes Saved Successfully!') {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { title, description } }));
  }
}

export default function SaveSuccessToastHost() {
  const [notice, setNotice] = useState<{ id: number; title: string; description: string } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ title: string; description: string }>).detail;
      setNotice({ id: Date.now(), title: detail?.title || 'Changes Saved Successfully!', description: detail?.description || 'Your changes have been saved successfully.' });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 7000);
    };
    window.addEventListener(EVENT, listener);
    return () => {
      window.removeEventListener(EVENT, listener);
      if (timer) clearTimeout(timer);
    };
  }, []);
  return notice ? <SaveSuccessToast key={notice.id} title={notice.title} description={notice.description} /> : null;
}
