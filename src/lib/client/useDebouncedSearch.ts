import * as React from 'react';
import { useDebouncer } from '@tanstack/react-pacer';

// Pencarian live dengan TanStack Pacer: ketikan hanya mengubah input lokal,
// URL (dan query API yang mengikuti URL) baru berubah setelah berhenti
// mengetik 350ms. Submit bisa flush, reset bisa cancel supaya pencarian
// pending tidak hidup lagi setelah URL dibersihkan.
export function useDebouncedSearch(urlValue: string, apply: (value: string) => void) {
  const [input, setInput] = React.useState(urlValue);
  const expectedUrlValue = React.useRef(urlValue);

  const debouncer = useDebouncer(
    (value: string) => {
      expectedUrlValue.current = value;
      apply(value);
    },
    { wait: 350 },
  );

  React.useEffect(() => {
    if (urlValue !== expectedUrlValue.current) {
      debouncer.cancel();
      expectedUrlValue.current = urlValue;
      setInput(urlValue);
    }
  }, [urlValue, debouncer]);

  const onChange = React.useCallback(
    (value: string) => {
      setInput(value);
      debouncer.maybeExecute(value.trim());
      if (!value.trim()) debouncer.flush();
    },
    [debouncer],
  );

  const flush = React.useCallback(() => {
    debouncer.maybeExecute(input.trim());
    debouncer.flush();
  }, [debouncer, input]);

  const cancel = React.useCallback(() => debouncer.cancel(), [debouncer]);

  return { input, setInput, onChange, flush, cancel };
}
