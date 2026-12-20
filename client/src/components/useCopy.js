import { useState } from 'react';
import { useToast } from './Toast.jsx';

/** const [copied, copy] = useCopy(text): copied is true for two seconds after copy() worked. */
export function useCopy(text) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Your browser didn't allow copying. Select the text and copy it yourself.");
    }
  };
  return [copied, copy];
}
